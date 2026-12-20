import { describe, expect, it } from "vitest";
import { loadConfig, toGenerationConfig } from "../../src/config.js";

describe("loadConfig", () => {
  it("applies defaults", () => {
    const config = loadConfig({});
    expect(config.questionCount).toBe(8);
    expect(config.llmTimeoutMs).toBe(20000);
    expect(config.databaseUrl).toBe("file:./data/quiz.db");
    expect(config.port).toBe(3008);
    expect(config.houseRulesUrl).toBeUndefined();
  });

  it("reads values and treats empty keys as not configured", () => {
    const config = loadConfig({ HOUSE_RULES_URL: "https://x.test/r.md", GROQ_API_KEY: "", PORT: "4000" });
    expect(config.houseRulesUrl).toBe("https://x.test/r.md");
    expect(config.groqApiKey).toBeUndefined();
    expect(config.port).toBe(4000);
  });

  it("falls back to the default when a variable is present but empty", () => {
    const config = loadConfig({ GROQ_MODEL: "", OPENROUTER_MODEL: "", QUIZ_QUESTION_COUNT: "", PORT: "" });
    expect(config.groqModel).toBe("openai/gpt-oss-120b");
    expect(config.openrouterModel).toBe("google/gemma-4-31b-it:free");
    expect(config.questionCount).toBe(8);
    expect(config.port).toBe(3008);
  });

  it("rejects a question count below the minimum a quiz needs", () => {
    expect(() => loadConfig({ QUIZ_QUESTION_COUNT: "3" })).toThrow();
  });

  it("rejects a question count above the maximum the brief allows", () => {
    expect(() => loadConfig({ QUIZ_QUESTION_COUNT: "9" })).toThrow();
  });

  it("accepts both ends of the allowed question count", () => {
    expect(loadConfig({ QUIZ_QUESTION_COUNT: "5" }).questionCount).toBe(5);
    expect(loadConfig({ QUIZ_QUESTION_COUNT: "8" }).questionCount).toBe(8);
  });

  it("defaults the pass threshold to 3 and the most-missed minimum to 3 answers", () => {
    const config = loadConfig({});
    expect(config.passThreshold).toBe(3);
    expect(config.mostMissedMinAnswers).toBe(3);
  });

  it("rejects a pass threshold outside 0 to 4", () => {
    expect(() => loadConfig({ PASS_THRESHOLD: "5" })).toThrow();
    expect(() => loadConfig({ PASS_THRESHOLD: "-1" })).toThrow();
  });

  it("rejects a most-missed minimum below 1", () => {
    expect(() => loadConfig({ MOST_MISSED_MIN_ANSWERS: "0" })).toThrow();
  });

  it("rejects an invalid number", () => {
    expect(() => loadConfig({ QUIZ_QUESTION_COUNT: "many" })).toThrow();
  });
});

describe("toGenerationConfig", () => {
  it("builds both providers when both keys are set", () => {
    const config = loadConfig({ GROQ_API_KEY: "g", OPENROUTER_API_KEY: "o" });
    const generation = toGenerationConfig(config, "https://x.test/r.md");

    expect(generation.houseRulesUrl).toBe("https://x.test/r.md");
    expect(generation.groq).toMatchObject({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: "g" });
    expect(generation.openrouter).toMatchObject({
      name: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "o",
    });
  });

  it("leaves a provider undefined when its key is missing", () => {
    const generation = toGenerationConfig(loadConfig({}), "https://x.test/r.md");

    expect(generation.groq).toBeUndefined();
    expect(generation.openrouter).toBeUndefined();
  });
});
