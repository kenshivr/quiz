import { describe, expect, it } from "vitest";
import { questionSchema } from "../../src/generation/quiz-schema.js";

function question(overrides: Record<string, unknown> = {}) {
  return {
    prompt: "When do quiet hours start?",
    options: [
      { id: "a", text: "8 PM" },
      { id: "b", text: "10 PM" },
      { id: "c", text: "Midnight" },
      { id: "d", text: "There are none" },
    ],
    correctOptionIds: ["b"],
    ruleQuote: "Quiet hours are 10:00 PM to 8:00 AM",
    ...overrides,
  };
}

describe("questionSchema", () => {
  it("accepts a valid single-answer question", () => {
    expect(questionSchema.safeParse(question()).success).toBe(true);
  });

  it("accepts a valid multi-answer question", () => {
    expect(questionSchema.safeParse(question({ correctOptionIds: ["a", "b"] })).success).toBe(true);
  });

  it("rejects a question without correct options", () => {
    expect(questionSchema.safeParse(question({ correctOptionIds: [] })).success).toBe(false);
  });

  it("rejects a correct id that is not an option", () => {
    expect(questionSchema.safeParse(question({ correctOptionIds: ["z"] })).success).toBe(false);
  });

  it("rejects duplicate correct ids", () => {
    expect(questionSchema.safeParse(question({ correctOptionIds: ["b", "b"] })).success).toBe(false);
  });

  it("rejects duplicate option ids", () => {
    const options = [
      { id: "a", text: "1" },
      { id: "a", text: "2" },
      { id: "c", text: "3" },
      { id: "d", text: "4" },
    ];
    expect(questionSchema.safeParse(question({ options })).success).toBe(false);
  });

  it("rejects a question with a number of options other than four", () => {
    const options = [
      { id: "a", text: "1" },
      { id: "b", text: "2" },
    ];
    expect(questionSchema.safeParse(question({ options })).success).toBe(false);
  });

  it("rejects a question where all options are correct", () => {
    expect(questionSchema.safeParse(question({ correctOptionIds: ["a", "b", "c", "d"] })).success).toBe(false);
  });

  it("rejects empty strings", () => {
    expect(questionSchema.safeParse(question({ prompt: "" })).success).toBe(false);
  });
});
