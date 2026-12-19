import { z } from "zod";
import { MIN_QUESTIONS } from "./generation/generate-quiz.js";

const envSchema = z.object({
  HOUSE_RULES_URL: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),
  OPENROUTER_MODEL: z.string().min(1).default("google/gemma-4-31b-it:free"),
  // Asking for fewer than the minimum could never produce an accepted quiz.
  QUIZ_QUESTION_COUNT: z.coerce.number().int().min(MIN_QUESTIONS).default(8),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1).default(20000),
  DATABASE_URL: z.string().min(1).default("file:./data/quiz.db"),
  PORT: z.coerce.number().int().min(1).default(3008),
});

/**
 * Reads and validates the environment once. HOUSE_RULES_URL is optional here
 * because only quiz generation needs it; the caller checks it when generating.
 *
 * A variable that is present but empty (KEY=) counts as not set, so a blank
 * line copied from .env.example falls back to the default instead of failing.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const withoutEmpty = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const parsed = envSchema.parse(withoutEmpty);
  return {
    houseRulesUrl: parsed.HOUSE_RULES_URL,
    groqApiKey: parsed.GROQ_API_KEY,
    openrouterApiKey: parsed.OPENROUTER_API_KEY,
    groqModel: parsed.GROQ_MODEL,
    openrouterModel: parsed.OPENROUTER_MODEL,
    questionCount: parsed.QUIZ_QUESTION_COUNT,
    llmTimeoutMs: parsed.LLM_TIMEOUT_MS,
    databaseUrl: parsed.DATABASE_URL,
    port: parsed.PORT,
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
