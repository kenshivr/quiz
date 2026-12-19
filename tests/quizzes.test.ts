import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQuiz, getQuiz } from "../src/quizzes/repository.js";
import { createTestDb } from "./helpers/test-db.js";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});
afterEach(() => cleanup());

describe("quizzes", () => {
  it("stores a quiz and reads its questions back in position order", async () => {
    const created = await createQuiz(db, {
      sourceUrl: "https://example.com/rules.md",
      sourceHash: "abc123",
      questions: [
        {
          prompt: "Quiet hours start at?",
          options: [
            { id: "a", text: "10 pm" },
            { id: "b", text: "midnight" },
          ],
          correctOptionIds: ["a"],
          ruleQuote: "Quiet hours start at 10 pm.",
        },
        {
          prompt: "Which are allowed?",
          options: [
            { id: "a", text: "Cats" },
            { id: "b", text: "Dogs" },
            { id: "c", text: "Snakes" },
          ],
          correctOptionIds: ["a", "b"],
          ruleQuote: "Cats and dogs are welcome.",
        },
      ],
    });

    const quiz = await getQuiz(db, created.id);

    expect(quiz?.sourceUrl).toBe("https://example.com/rules.md");
    expect(quiz?.sourceHash).toBe("abc123");
    expect(quiz?.questions.map((q) => q.position)).toEqual([0, 1]);
    expect(quiz?.questions[0]?.prompt).toBe("Quiet hours start at?");
    expect(quiz?.questions[1]?.correctOptionIds).toEqual(["a", "b"]);
    expect(quiz?.questions[1]?.options[2]).toEqual({ id: "c", text: "Snakes" });
    expect(quiz?.questions[1]?.ruleQuote).toBe("Cats and dogs are welcome.");
  });

  it("returns undefined for an unknown quiz", async () => {
    expect(await getQuiz(db, "missing")).toBeUndefined();
  });
});
