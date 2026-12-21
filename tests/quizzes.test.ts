import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQuiz, findLatestQuizByUrl, findQuizBySource, getQuiz } from "../src/quizzes/repository.js";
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
      rules: [],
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

  it("stores the parsed rules with the quiz and reads them back", async () => {
    const rules = [
      { heading: "Quiet hours", rules: ["Quiet hours start at 10 pm."] },
      { heading: "Pets", rules: ["Cats and dogs are welcome.", "Snakes are not allowed."] },
    ];

    const created = await createQuiz(db, { sourceUrl: "https://a.test/r.md", sourceHash: "h1", rules, questions: oneQuestion });

    expect(created.rules).toEqual(rules);
    expect((await getQuiz(db, created.id))?.rules).toEqual(rules);
  });

  it("returns undefined for an unknown quiz", async () => {
    expect(await getQuiz(db, "missing")).toBeUndefined();
  });
});

const oneQuestion = [
  {
    prompt: "Quiet hours start at?",
    options: [
      { id: "a", text: "10 pm" },
      { id: "b", text: "midnight" },
    ],
    correctOptionIds: ["a"],
    ruleQuote: "Quiet hours start at 10 pm.",
  },
];

describe("finding quizzes by source", () => {
  it("finds the quiz for an exact URL and hash, with its questions", async () => {
    const created = await createQuiz(db, { sourceUrl: "https://a.test/r.md", sourceHash: "h1", rules: [], questions: oneQuestion });
    await createQuiz(db, { sourceUrl: "https://a.test/r.md", sourceHash: "h2", rules: [], questions: oneQuestion });

    const found = await findQuizBySource(db, "https://a.test/r.md", "h1");

    expect(found?.id).toBe(created.id);
    expect(found?.questions).toHaveLength(1);
  });

  it("returns undefined when the hash or the URL differ", async () => {
    await createQuiz(db, { sourceUrl: "https://a.test/r.md", sourceHash: "h1", rules: [], questions: oneQuestion });

    expect(await findQuizBySource(db, "https://a.test/r.md", "other")).toBeUndefined();
    expect(await findQuizBySource(db, "https://b.test/r.md", "h1")).toBeUndefined();
  });

  it("finds the most recent quiz of a URL, ignoring other URLs", async () => {
    await createQuiz(db, { sourceUrl: "https://a.test/r.md", sourceHash: "h1", rules: [], questions: oneQuestion });
    const newest = await createQuiz(db, { sourceUrl: "https://a.test/r.md", sourceHash: "h2", rules: [], questions: oneQuestion });
    await createQuiz(db, { sourceUrl: "https://b.test/r.md", sourceHash: "h3", rules: [], questions: oneQuestion });

    const found = await findLatestQuizByUrl(db, "https://a.test/r.md");

    expect(found?.id).toBe(newest.id);
    expect(await findLatestQuizByUrl(db, "https://none.test/r.md")).toBeUndefined();
  });
});
