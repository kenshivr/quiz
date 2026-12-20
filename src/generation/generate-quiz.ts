import { isGrounded } from "./grounding.js";
import { fetchHouseRules, type FetchFn, type HouseRules } from "./house-rules.js";
import { callChatCompletion, type ProviderConfig } from "./llm.js";
import { payloadSchema, questionSchema } from "./quiz-schema.js";
import { shuffleOptions, type RandomFn } from "./shuffle-options.js";
import type { NewQuestion } from "../quizzes/repository.js";

/** A quiz with fewer grounded questions than this is not worth showing. */
export const MIN_QUESTIONS = 5;

/** The brief asks for 5 to 8 questions; more also makes the LLM call slower. */
export const MAX_QUESTIONS = 8;

export class GenerationUnavailableError extends Error {
  constructor(public readonly failures: string[]) {
    super(`Quiz generation failed (${failures.join("; ")})`);
    this.name = "GenerationUnavailableError";
  }
}

export type GenerationConfig = {
  houseRulesUrl: string;
  questionCount: number;
  timeoutMs: number;
  /** A provider is left undefined when it has no API key. */
  groq?: ProviderConfig;
  openrouter?: ProviderConfig;
};

export type GeneratedQuiz = {
  sourceUrl: string;
  sourceHash: string;
  /** Ready to be passed to createQuiz. */
  questions: NewQuestion[];
  /** Name of the provider whose answer was used. */
  provider: string;
  /** Questions the model returned but we discarded (malformed or ungrounded). */
  dropped: number;
};

function buildPrompt(markdown: string, questionCount: number): string {
  return [
    `Write a quiz of ${questionCount} questions for guests about the house rules below.`,
    "Rules for the quiz:",
    "- Most questions have exactly one correct option; two or three questions have two correct options.",
    '- Every question has exactly 4 options with ids "a", "b", "c", "d". Never mark all four as correct.',
    '- "ruleQuote" must be copied word for word from the house rules (at least a full sentence or clause) and must justify the answer.',
    "- Only ask about what the text says. Do not invent rules.",
    "",
    "Reply with JSON only, in this shape:",
    '{"questions":[{"prompt":"...","options":[{"id":"a","text":"..."}],"correctOptionIds":["a"],"ruleQuote":"..."}]}',
    "",
    "HOUSE RULES:",
    markdown,
  ].join("\n");
}

/** What generation needs from outside. `random` defaults to Math.random. */
export type GenerationDeps = { fetch: FetchFn; random?: RandomFn };

/**
 * Parses the model output and keeps only valid, grounded questions, without
 * repeats. `dropped` counts the discarded ones. A model that returns more
 * questions than asked does not get a longer quiz: the extras are cut off.
 * The options of every kept question are shuffled (see shuffleOptions).
 */
function parseAnswer(
  content: string,
  markdown: string,
  questionCount: number,
  random: RandomFn,
): { questions: NewQuestion[]; dropped: number } {
  const payload = payloadSchema.parse(JSON.parse(content));

  const questions: NewQuestion[] = [];
  const seenPrompts = new Set<string>();
  for (const raw of payload.questions) {
    const parsed = questionSchema.safeParse(raw);
    if (!parsed.success || !isGrounded(parsed.data.ruleQuote, markdown)) continue;

    const promptKey = parsed.data.prompt.trim().toLowerCase();
    if (seenPrompts.has(promptKey)) continue;
    seenPrompts.add(promptKey);
    questions.push(shuffleOptions(parsed.data, random));
  }

  const dropped = payload.questions.length - questions.length;
  return { questions: questions.slice(0, questionCount), dropped };
}

/** Downloads the house rules, then generates a quiz from them. */
export async function generateQuiz(config: GenerationConfig, deps: GenerationDeps): Promise<GeneratedQuiz> {
  const rules = await fetchHouseRules(config.houseRulesUrl, { fetch: deps.fetch, timeoutMs: config.timeoutMs });
  return generateQuizFromRules(config, rules, deps);
}

/**
 * Generates a quiz from rules that were already downloaded (the caller needs
 * their hash first, and this avoids downloading them twice). Attempts, in
 * order: Groq, Groq again, OpenRouter. An attempt fails on any error, or when
 * fewer than MIN_QUESTIONS grounded questions survive. Does not touch the
 * database.
 */
export async function generateQuizFromRules(
  config: GenerationConfig,
  rules: HouseRules,
  deps: GenerationDeps,
): Promise<GeneratedQuiz> {
  const prompt = buildPrompt(rules.markdown, config.questionCount);

  const attempts: ProviderConfig[] = [];
  if (config.groq) attempts.push(config.groq, config.groq);
  if (config.openrouter) attempts.push(config.openrouter);

  const failures: string[] = [];
  for (const provider of attempts) {
    try {
      const content = await callChatCompletion(provider, prompt, { fetch: deps.fetch, timeoutMs: config.timeoutMs });
      const { questions, dropped } = parseAnswer(content, rules.markdown, config.questionCount, deps.random ?? Math.random);
      if (questions.length < MIN_QUESTIONS) {
        throw new Error(`only ${questions.length} usable questions`);
      }
      return { sourceUrl: rules.sourceUrl, sourceHash: rules.sourceHash, questions, provider: provider.name, dropped };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown error";
      failures.push(`${provider.name}: ${reason}`);
    }
  }

  throw new GenerationUnavailableError(failures);
}
