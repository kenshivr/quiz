import { loadConfig } from "../src/config.js";
import { generateQuiz } from "../src/generation/generate-quiz.js";

/**
 * Manual check: generates a quiz and prints it. Nothing is stored.
 * Usage: npm run generate [-- <house-rules-url>]
 */
const config = loadConfig();
const houseRulesUrl = process.argv[2] ?? config.houseRulesUrl;
if (!houseRulesUrl) {
  console.error("Pass a house-rules URL or set HOUSE_RULES_URL.");
  process.exit(1);
}

const result = await generateQuiz(
  {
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
  },
  { fetch },
);

console.log(JSON.stringify(result, null, 2));
