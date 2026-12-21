import { z } from "zod";
import { MAX_QUESTIONS, MIN_QUESTIONS, type GenerationConfig } from "./generation/generate-quiz.js";
import { MAX_POINTS } from "./scoring/scoring.js";
import { isTimeZone } from "./updates/building-date.js";

const envSchema = z.object({
  HOUSE_RULES_URL: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),
  OPENROUTER_MODEL: z.string().min(1).default("google/gemma-4-31b-it:free"),
  // Asking for fewer than the minimum could never produce an accepted quiz;
  // the maximum keeps the quiz inside the 5 to 8 questions the brief asks for.
  QUIZ_QUESTION_COUNT: z.coerce.number().int().min(MIN_QUESTIONS).max(MAX_QUESTIONS).default(MAX_QUESTIONS),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1).default(20000),
  // A guest passes with a final score at or above this, on the 0 to 4 scale.
  PASS_THRESHOLD: z.coerce.number().min(0).max(MAX_POINTS).default(3),
  // Questions with fewer answers than this are left out of the most-missed report as noise.
  MOST_MISSED_MIN_ANSWERS: z.coerce.number().int().min(1).default(3),
  // Decides which stays have ended when rule updates are created; stays are dates, not instants.
  BUILDING_TIME_ZONE: z.string().refine(isTimeZone, { message: "must be an IANA time zone, e.g. America/New_York" }).default("UTC"),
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
    passThreshold: parsed.PASS_THRESHOLD,
    mostMissedMinAnswers: parsed.MOST_MISSED_MIN_ANSWERS,
    buildingTimeZone: parsed.BUILDING_TIME_ZONE,
    databaseUrl: parsed.DATABASE_URL,
    port: parsed.PORT,
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;

/**
 * Turns the loaded config into what quiz generation needs. A provider without
 * an API key is left undefined, so the generator skips it. The base URLs live
 * here so the server and the manual script cannot drift apart.
 */
export function toGenerationConfig(config: AppConfig, houseRulesUrl: string): GenerationConfig {
  return {
    houseRulesUrl,
    questionCount: config.questionCount,
    timeoutMs: config.llmTimeoutMs,
    groq: config.groqApiKey
      ? { name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: config.groqApiKey, model: config.groqModel }
      : undefined,
    openrouter: config.openrouterApiKey
      ? {
          name: "openrouter",
          baseUrl: "https://openrouter.ai/api/v1",
          apiKey: config.openrouterApiKey,
          model: config.openrouterModel,
        }
      : undefined,
  };
}
