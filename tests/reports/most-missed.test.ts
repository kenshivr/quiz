import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAttempt, submitAttempt } from "../../src/attempts/repository.js";
import { createQuiz } from "../../src/quizzes/repository.js";
import { getMostMissed } from "../../src/reports/most-missed.js";
import { createTestDb } from "../helpers/test-db.js";

const url = "https://rules.test/rules.md";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});
afterEach(() => cleanup());

/** Three single-answer questions; "a" is always the correct option. */
async function seedQuiz(sourceHash = "h1") {
  const quiz = await createQuiz(db, {
    sourceUrl: url,
    sourceHash,
    rules: [],
    questions: ["Q1", "Q2", "Q3"].map((prompt) => ({
      prompt,
      options: [
        { id: "a", text: "right" },
        { id: "b", text: "wrong" },
      ],
      correctOptionIds: ["a"],
      ruleQuote: `Rule for ${prompt}.`,
    })),
  });
  return { quiz, ids: quiz.questions.map((q) => q.id) };
}

/** Submits one attempt; `picks` holds the chosen option per question, in order. */
async function submit(quizId: string, ids: string[], guestId: string, picks: string[]) {
  const attempt = await createAttempt(db, { quizId, guestId });
  await submitAttempt(
    db,
    attempt.id,
    ids.map((questionId, index) => ({ questionId, selectedOptionIds: [picks[index]!] })),
    3,
  );
}

const options = { houseRulesUrl: url, minAnswers: 3 };

describe("getMostMissed", () => {
  it("returns an empty report when no quiz exists yet", async () => {
    const report = await getMostMissed(db, options);

    expect(report).toEqual({ quizId: null, sourceUrl: url, guestsCounted: 0, minAnswers: 3, questions: [] });
  });

  it("computes the miss rate per question and sorts by it, highest first", async () => {
    const { quiz, ids } = await seedQuiz();
    // Q1 missed by 1 of 3, Q2 missed by 3 of 3, Q3 missed by 2 of 3.
    await submit(quiz.id, ids, "g1", ["a", "b", "b"]);
    await submit(quiz.id, ids, "g2", ["b", "b", "b"]);
    await submit(quiz.id, ids, "g3", ["a", "b", "a"]);

    const report = await getMostMissed(db, options);

    expect(report.quizId).toBe(quiz.id);
    expect(report.guestsCounted).toBe(3);
    expect(report.questions.map((q) => [q.prompt, q.answers, q.missed, q.missRate])).toEqual([
      ["Q2", 3, 3, 1],
      ["Q3", 3, 2, 2 / 3],
      ["Q1", 3, 1, 1 / 3],
    ]);
    expect(report.questions[0]?.ruleQuote).toBe("Rule for Q2.");
  });

  it("counts only each guest's first submitted attempt", async () => {
    const { quiz, ids } = await seedQuiz();
    await submit(quiz.id, ids, "g1", ["b", "b", "b"]);
    await submit(quiz.id, ids, "g2", ["b", "b", "b"]);
    await submit(quiz.id, ids, "g3", ["b", "b", "b"]);
    // Perfect retakes must not lower the rate; g1 retakes twice.
    await submit(quiz.id, ids, "g1", ["a", "a", "a"]);
    await submit(quiz.id, ids, "g1", ["a", "a", "a"]);

    const report = await getMostMissed(db, options);

    expect(report.guestsCounted).toBe(3);
    expect(report.questions.every((q) => q.answers === 3 && q.missRate === 1)).toBe(true);
  });

  it("ignores attempts that were never submitted", async () => {
    const { quiz, ids } = await seedQuiz();
    await submit(quiz.id, ids, "g1", ["b", "b", "b"]);
    await createAttempt(db, { quizId: quiz.id, guestId: "g2" });

    const report = await getMostMissed(db, { houseRulesUrl: url, minAnswers: 1 });

    expect(report.guestsCounted).toBe(1);
  });

  it("leaves out questions with fewer answers than the minimum", async () => {
    const { quiz, ids } = await seedQuiz();
    await submit(quiz.id, ids, "g1", ["b", "b", "b"]);
    await submit(quiz.id, ids, "g2", ["b", "b", "b"]);

    expect((await getMostMissed(db, options)).questions).toEqual([]);
    expect((await getMostMissed(db, { houseRulesUrl: url, minAnswers: 2 })).questions).toHaveLength(3);
  });

  it("keeps quiz order when the miss rate and the answers are equal", async () => {
    const { quiz, ids } = await seedQuiz();
    await submit(quiz.id, ids, "g1", ["b", "b", "b"]);
    await submit(quiz.id, ids, "g2", ["b", "b", "b"]);
    await submit(quiz.id, ids, "g3", ["b", "b", "b"]);

    const report = await getMostMissed(db, options);

    expect(report.questions.map((q) => q.prompt)).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("reports only the most recent quiz for the URL", async () => {
    const old = await seedQuiz("h1");
    await submit(old.quiz.id, old.ids, "g1", ["b", "b", "b"]);
    const current = await seedQuiz("h2");
    await submit(current.quiz.id, current.ids, "g1", ["a", "a", "a"]);

    const report = await getMostMissed(db, { houseRulesUrl: url, minAnswers: 1 });

    expect(report.quizId).toBe(current.quiz.id);
    expect(report.questions.every((q) => q.missed === 0)).toBe(true);
  });
});
