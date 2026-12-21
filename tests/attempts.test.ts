import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AttemptAlreadySubmittedError,
  AttemptNotFoundError,
  InvalidAnswerError,
  createAttempt,
  getAttempt,
  getLatestSubmittedAttempt,
  submitAttempt,
} from "../src/attempts/repository.js";
import { createQuiz } from "../src/quizzes/repository.js";
import { createTestDb } from "./helpers/test-db.js";

/** Pass threshold used by tests that do not care about it. */
const PASS = 3;

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});
afterEach(() => cleanup());

/** Q1 has one correct option (a); Q2 has two (a, b). */
async function seedQuiz() {
  const quiz = await createQuiz(db, {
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
  const [q1, q2] = quiz.questions;
  return { quiz, q1: q1!, q2: q2! };
}

describe("createAttempt", () => {
  it("rejects an attempt for a quiz that does not exist", async () => {
    await expect(createAttempt(db, { quizId: "missing", guestId: "guest-1" })).rejects.toThrow();
  });

  it("stores the dates of the stay and reads them back", async () => {
    const { quiz } = await seedQuiz();

    const attempt = await createAttempt(db, {
      quizId: quiz.id,
      guestId: "guest-1",
      checkIn: "2026-03-01",
      checkOut: "2026-03-05",
    });

    expect(attempt.checkIn).toBe("2026-03-01");
    expect(attempt.checkOut).toBe("2026-03-05");
    const stored = await getAttempt(db, attempt.id);
    expect(stored?.checkIn).toBe("2026-03-01");
    expect(stored?.checkOut).toBe("2026-03-05");
  });

  it("stores no dates when none are given", async () => {
    const { quiz } = await seedQuiz();

    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    expect(attempt.checkIn).toBeNull();
    expect(attempt.checkOut).toBeNull();
    const stored = await getAttempt(db, attempt.id);
    expect(stored?.checkIn).toBeNull();
    expect(stored?.checkOut).toBeNull();
  });

  it("creates an open attempt with no score", async () => {
    const { quiz } = await seedQuiz();

    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    expect(attempt.quizId).toBe(quiz.id);
    expect(attempt.guestId).toBe("guest-1");
    expect(attempt.submittedAt).toBeNull();
    expect(attempt.finalScore).toBeNull();
    expect(attempt.passed).toBeNull();
  });

  it("lets the same guest retake the quiz as a separate attempt", async () => {
    const { quiz } = await seedQuiz();

    const first = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });
    const second = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    expect(second.id).not.toBe(first.id);
  });
});

describe("submitAttempt", () => {
  it("stores answers, per-question scores and the weighted final score", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    // Q1 fully correct = 4. Q2: one hit, no miss = 2 of 4.
    // Weights 1.0 and 1.1: (4 * 1 + 2 * 1.1) / 2.1
    const result = await submitAttempt(db, attempt.id, [
      { questionId: q1.id, selectedOptionIds: ["a"] },
      { questionId: q2.id, selectedOptionIds: ["a"] },
    ], PASS);

    expect(result.submittedAt).not.toBeNull();
    expect(result.finalScore).toBeCloseTo(6.2 / 2.1, 10);
    expect(result.answers.map((a) => a.score)).toEqual([4, 2]);
    expect(result.answers[1]?.selectedOptionIds).toEqual(["a"]);
  });

  it("stores passed=true when the final score equals the threshold", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    const result = await submitAttempt(
      db,
      attempt.id,
      [
        { questionId: q1.id, selectedOptionIds: ["a"] },
        { questionId: q2.id, selectedOptionIds: ["a"] },
      ],
      6.2 / 2.1,
    );

    expect(result.passed).toBe(true);
  });

  it("stores passed=false when the final score is below the threshold", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    // The final score is about 2.95, below 3.
    const result = await submitAttempt(
      db,
      attempt.id,
      [
        { questionId: q1.id, selectedOptionIds: ["a"] },
        { questionId: q2.id, selectedOptionIds: ["a"] },
      ],
      3,
    );

    expect(result.passed).toBe(false);
    expect((await getAttempt(db, attempt.id))?.passed).toBe(false);
  });

  it("applies the wrong-cancels-correct rule when scoring", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    // Q1: correct + wrong = 0. Q2: a, b correct + c wrong = 1 net of 2 = 2.
    const result = await submitAttempt(db, attempt.id, [
      { questionId: q1.id, selectedOptionIds: ["a", "b"] },
      { questionId: q2.id, selectedOptionIds: ["a", "b", "c"] },
    ], PASS);

    expect(result.answers.map((a) => a.score)).toEqual([0, 2]);
    expect(result.finalScore).toBeCloseTo(2.2 / 2.1, 10);
  });

  it("scores an unanswered question 0 and stores it with an empty selection", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    const result = await submitAttempt(db, attempt.id, [
      { questionId: q1.id, selectedOptionIds: ["a"] },
    ], PASS);

    expect(result.answers).toHaveLength(2);
    expect(result.answers[1]?.questionId).toBe(q2.id);
    expect(result.answers[1]?.selectedOptionIds).toEqual([]);
    expect(result.answers[1]?.score).toBe(0);
    expect(result.finalScore).toBeCloseTo(4 / 2.1, 10);
  });

  it("rejects a second submit and leaves the stored data unchanged", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });
    await submitAttempt(db, attempt.id, [
      { questionId: q1.id, selectedOptionIds: ["a"] },
      { questionId: q2.id, selectedOptionIds: ["a", "b"] },
    ], PASS);
    const before = await getAttempt(db, attempt.id);

    await expect(
      submitAttempt(db, attempt.id, [
        { questionId: q1.id, selectedOptionIds: ["b"] },
        { questionId: q2.id, selectedOptionIds: [] },
      ], PASS),
    ).rejects.toBeInstanceOf(AttemptAlreadySubmittedError);

    expect(await getAttempt(db, attempt.id)).toEqual(before);
  });

  it("lets only one of two concurrent submits win", async () => {
    const { quiz, q1 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });
    const answers = [{ questionId: q1.id, selectedOptionIds: ["a"] }];

    const outcomes = await Promise.allSettled([
      submitAttempt(db, attempt.id, answers, PASS),
      submitAttempt(db, attempt.id, answers, PASS),
    ]);

    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((o) => o.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(AttemptAlreadySubmittedError);
  });

  it("rejects a question that belongs to another quiz and stores nothing", async () => {
    const { quiz, q1 } = await seedQuiz();
    const other = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    await expect(
      submitAttempt(db, attempt.id, [
        { questionId: q1.id, selectedOptionIds: ["a"] },
        { questionId: other.q2.id, selectedOptionIds: ["a"] },
      ], PASS),
    ).rejects.toBeInstanceOf(InvalidAnswerError);

    const stored = await getAttempt(db, attempt.id);
    expect(stored?.submittedAt).toBeNull();
    expect(stored?.answers).toEqual([]);
  });

  it("rejects an option id that is not one of the question's options and stores nothing", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    await expect(
      submitAttempt(db, attempt.id, [
        { questionId: q1.id, selectedOptionIds: ["a"] },
        { questionId: q2.id, selectedOptionIds: ["zzz"] },
      ], PASS),
    ).rejects.toBeInstanceOf(InvalidAnswerError);

    const stored = await getAttempt(db, attempt.id);
    expect(stored?.submittedAt).toBeNull();
    expect(stored?.finalScore).toBeNull();
    expect(stored?.answers).toEqual([]);
  });

  it("throws not-found for an unknown attempt", async () => {
    await expect(submitAttempt(db, "missing", [], PASS)).rejects.toBeInstanceOf(AttemptNotFoundError);
  });
});

describe("getAttempt", () => {
  it("returns the same stored data on every read", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });
    await submitAttempt(db, attempt.id, [
      { questionId: q1.id, selectedOptionIds: ["a"] },
      { questionId: q2.id, selectedOptionIds: ["b"] },
    ], PASS);

    const first = await getAttempt(db, attempt.id);
    const second = await getAttempt(db, attempt.id);

    expect(second).toEqual(first);
    expect(first?.finalScore).toBeCloseTo(6.2 / 2.1, 10);
  });

  it("returns undefined for an unknown attempt", async () => {
    expect(await getAttempt(db, "missing")).toBeUndefined();
  });
});

describe("getLatestSubmittedAttempt", () => {
  it("returns undefined for a guest with no submitted attempt", async () => {
    const { quiz } = await seedQuiz();
    await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });

    expect(await getLatestSubmittedAttempt(db, "guest-1")).toBeUndefined();
    expect(await getLatestSubmittedAttempt(db, "nobody")).toBeUndefined();
  });

  it("returns the most recent submitted attempt and counts the submitted ones", async () => {
    const { quiz, q1, q2 } = await seedQuiz();
    const first = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });
    const second = await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" });
    await createAttempt(db, { quizId: quiz.id, guestId: "guest-1" }); // open, ignored
    await createAttempt(db, { quizId: quiz.id, guestId: "guest-2" });
    const answers = [
      { questionId: q1.id, selectedOptionIds: ["a"] },
      { questionId: q2.id, selectedOptionIds: ["a", "b"] },
    ];
    await submitAttempt(db, first.id, answers, PASS);
    await submitAttempt(db, second.id, answers, PASS);

    const latest = await getLatestSubmittedAttempt(db, "guest-1");

    expect(latest?.attempt.id).toBe(second.id);
    expect(latest?.attempt.answers).toHaveLength(2);
    expect(latest?.attemptCount).toBe(2);
  });
});
