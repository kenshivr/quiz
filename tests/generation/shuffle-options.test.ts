import { describe, expect, it } from "vitest";
import { shuffleOptions } from "../../src/generation/shuffle-options.js";

const question = {
  prompt: "When do quiet hours start?",
  options: [
    { id: "a", text: "8:00 PM" },
    { id: "b", text: "10:00 PM" },
    { id: "c", text: "11:00 PM" },
    { id: "d", text: "Midnight" },
  ],
  correctOptionIds: ["b"],
  ruleQuote: "Quiet hours are 10:00 PM to 8:00 AM every day",
};

/** Deterministic random source that replays the given values in a loop. */
function scripted(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length]!;
}

function correctTexts(q: typeof question) {
  return q.options.filter((option) => q.correctOptionIds.includes(option.id)).map((option) => option.text);
}

describe("shuffleOptions", () => {
  it("moves the correct answer to another letter and keeps its text", () => {
    const shuffled = shuffleOptions(question, () => 0);

    expect(shuffled.correctOptionIds).not.toEqual(["b"]);
    expect(correctTexts(shuffled)).toEqual(["10:00 PM"]);
  });

  it("keeps the ids in their original order, so the guest still sees a, b, c, d", () => {
    const shuffled = shuffleOptions(question, () => 0);

    expect(shuffled.options.map((option) => option.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps the same four option texts, prompt and rule quote", () => {
    const shuffled = shuffleOptions(question, scripted([0.1, 0.7, 0.4]));

    expect(shuffled.options.map((option) => option.text).sort()).toEqual(
      question.options.map((option) => option.text).sort(),
    );
    expect(shuffled.prompt).toBe(question.prompt);
    expect(shuffled.ruleQuote).toBe(question.ruleQuote);
  });

  it("keeps every correct text correct on a multi-answer question", () => {
    const multi = { ...question, correctOptionIds: ["a", "c"] };
    const shuffled = shuffleOptions(multi, scripted([0.3, 0.9, 0.2]));

    expect(correctTexts(shuffled).sort()).toEqual(["11:00 PM", "8:00 PM"]);
    expect(shuffled.correctOptionIds).toHaveLength(2);
  });

  it("does not change the question it was given", () => {
    const before = structuredClone(question);
    shuffleOptions(question, () => 0);

    expect(question).toEqual(before);
  });

  it("spreads the correct answer over the letters across many questions", () => {
    const letters = new Set<string>();
    for (let run = 0; run < 200; run++) {
      letters.add(shuffleOptions(question, Math.random).correctOptionIds[0]!);
    }

    expect(letters.size).toBe(4);
  });
});
