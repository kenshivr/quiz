import type { Db } from "../db/client.js";
import type { GeneratedQuiz } from "../generation/generate-quiz.js";
import { HouseRulesUnavailableError, type HouseRules } from "../generation/house-rules.js";
import { parseRules } from "../rules/parse-rules.js";
import { createQuiz, findLatestQuizByUrl, findQuizBySource, type QuizWithQuestions } from "./repository.js";

export type CurrentQuizDeps = {
  houseRulesUrl: string;
  /** Downloads the rules; this is what gives us the URL and the content hash. */
  fetchRules: () => Promise<HouseRules>;
  /** Asks the LLM providers for a quiz about rules that are already downloaded. */
  generate: (rules: HouseRules) => Promise<GeneratedQuiz>;
};

/**
 * Generations that are running right now, keyed by rules URL + hash.
 * This only covers a single process: two server processes would each
 * generate once. That is acceptable here; a database lock would be the fix.
 */
const generationsInFlight = new Map<string, Promise<QuizWithQuestions>>();

/**
 * The quiz every guest answers: one per version of the house rules.
 * It is generated once and reused until the Markdown changes. If the rules
 * cannot be downloaded, the latest stored quiz for that URL is served so a
 * guest can still take it.
 */
export async function getOrCreateCurrentQuiz(db: Db, deps: CurrentQuizDeps): Promise<QuizWithQuestions> {
  let rules: HouseRules;
  try {
    rules = await deps.fetchRules();
  } catch (error) {
    if (!(error instanceof HouseRulesUnavailableError)) throw error;
    const latest = await findLatestQuizByUrl(db, deps.houseRulesUrl);
    if (latest) return latest;
    throw error;
  }

  const existing = await findQuizBySource(db, rules.sourceUrl, rules.sourceHash);
  if (existing) return existing;

  const key = `${rules.sourceUrl}\n${rules.sourceHash}`;
  const running = generationsInFlight.get(key);
  if (running) return running;

  const generation = generateAndStore(db, deps, rules).finally(() => generationsInFlight.delete(key));
  generationsInFlight.set(key, generation);
  return generation;
}

async function generateAndStore(db: Db, deps: CurrentQuizDeps, rules: HouseRules): Promise<QuizWithQuestions> {
  // A request that looked up the quiz just before another generation finished
  // would otherwise generate a second one for the same rules.
  const existing = await findQuizBySource(db, rules.sourceUrl, rules.sourceHash);
  if (existing) return existing;

  const generated = await deps.generate(rules);
  return createQuiz(db, {
    sourceUrl: rules.sourceUrl,
    sourceHash: rules.sourceHash,
    rules: parseRules(rules.markdown),
    questions: generated.questions,
  });
}
