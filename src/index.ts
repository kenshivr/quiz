import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig, toGenerationConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { generateQuizFromRules } from "./generation/generate-quiz.js";
import { fetchHouseRules } from "./generation/house-rules.js";
import { todayIn } from "./updates/building-date.js";

const config = loadConfig();
const houseRulesUrl = config.houseRulesUrl;
if (!houseRulesUrl) {
  console.error("HOUSE_RULES_URL is not set: the quiz is generated from that Markdown document.");
  process.exit(1);
}

const generationConfig = toGenerationConfig(config, houseRulesUrl);
const db = await createDb(config.databaseUrl);

const app = createApp({
  db,
  houseRulesUrl,
  passThreshold: config.passThreshold,
  mostMissedMinAnswers: config.mostMissedMinAnswers,
  today: () => todayIn(config.buildingTimeZone),
  fetchRules: () => fetchHouseRules(houseRulesUrl, { fetch, timeoutMs: config.llmTimeoutMs }),
  generate: (rules) => generateQuizFromRules(generationConfig, rules, { fetch }),
});

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`pentice-quiz listening on http://localhost:${info.port}`);
});
