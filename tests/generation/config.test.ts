import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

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

  it("rejects an invalid number", () => {
    expect(() => loadConfig({ QUIZ_QUESTION_COUNT: "many" })).toThrow();
  });
});
