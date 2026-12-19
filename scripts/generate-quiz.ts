import { loadConfig, toGenerationConfig } from "../src/config.js";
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

const result = await generateQuiz(toGenerationConfig(config, houseRulesUrl), { fetch });

console.log(JSON.stringify(result, null, 2));
