import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { answers, attempts, questions, type Answer, type Attempt } from "../db/schema.js";
import { serializeWrite } from "../db/write-queue.js";
import { finalScore, scoreQuestion } from "../scoring/scoring.js";

export class AttemptNotFoundError extends Error {
  constructor(attemptId: string) {
    super(`Attempt ${attemptId} not found`);
    this.name = "AttemptNotFoundError";
  }
}

/** The API layer maps this to HTTP 409. */
export class AttemptAlreadySubmittedError extends Error {
  constructor(attemptId: string) {
    super(`Attempt ${attemptId} was already submitted`);
    this.name = "AttemptAlreadySubmittedError";
  }
}

/** The answers do not match the quiz; the API layer maps this to HTTP 400. */
export class InvalidAnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAnswerError";
  }
}

export type SubmittedAnswer = { questionId: string; selectedOptionIds: string[] };

export type AttemptWithAnswers = Attempt & { answers: Answer[] };

export type NewAttempt = { quizId: string; guestId: string; checkIn?: string; checkOut?: string };

export function createAttempt(
  db: Db,
  input: NewAttempt,
): Promise<Attempt> {
  return serializeWrite(db, () => insertAttempt(db, input));
}

async function insertAttempt(
  db: Db,
  input: NewAttempt,
): Promise<Attempt> {
  const attempt: Attempt = {
    id: randomUUID(),
    quizId: input.quizId,
    guestId: input.guestId,
    createdAt: new Date(),
    submittedAt: null,
    finalScore: null,
    passed: null,
    checkIn: input.checkIn ?? null,
    checkOut: input.checkOut ?? null,
  };
  await db.insert(attempts).values(attempt);
  return attempt;
}

/** Reads the stored attempt and answers as they are; nothing is recomputed. */
export async function getAttempt(
  db: Db,
  attemptId: string,
): Promise<AttemptWithAnswers | undefined> {
  const attempt = await db.select().from(attempts).where(eq(attempts.id, attemptId)).get();
  if (!attempt) return undefined;

  // Answers come back in quiz order, like the question scores were summed.
  const rows = await db
    .select({ answer: answers })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(eq(answers.attemptId, attemptId))
    .orderBy(asc(questions.position));

  return { ...attempt, answers: rows.map((row) => row.answer) };
}

/**
 * Scores and locks an attempt in one transaction.
 *
 * Writes in this process are queued (see serializeWrite), so a second submit
 * normally finds `submittedAt` already set and is rejected up front.
 * `submitted_at IS NULL` is also part of the UPDATE itself as a second guard:
 * a submit that slipped past the first check changes no row, so an attempt
 * can never be scored twice. Scores and the pass flag are computed here, once,
 * and stored; the threshold is an argument so the caller owns that setting.
 */
export function submitAttempt(
  db: Db,
  attemptId: string,
  submitted: SubmittedAnswer[],
  passThreshold: number,
): Promise<AttemptWithAnswers> {
  return serializeWrite(db, async () => {
    await db.transaction(async (tx) => {
      const attempt = await tx.select().from(attempts).where(eq(attempts.id, attemptId)).get();
      if (!attempt) throw new AttemptNotFoundError(attemptId);
      if (attempt.submittedAt) throw new AttemptAlreadySubmittedError(attemptId);

      const quizQuestions = await tx
        .select()
        .from(questions)
        .where(eq(questions.quizId, attempt.quizId))
        .orderBy(asc(questions.position));

      const selectionByQuestion = new Map<string, string[]>();
      for (const { questionId, selectedOptionIds } of submitted) {
        const question = quizQuestions.find((q) => q.id === questionId);
        if (!question) {
          throw new InvalidAnswerError(`Question ${questionId} is not part of this quiz`);
        }
        const validIds = new Set(question.options.map((option) => option.id));
        if (!selectedOptionIds.every((id) => validIds.has(id))) {
          throw new InvalidAnswerError(`Unknown option for question ${questionId}`);
        }
        selectionByQuestion.set(questionId, selectedOptionIds);
      }

      // Every question gets a row; an unanswered one is an empty selection.
      const answerRows: Answer[] = quizQuestions.map((question) => {
        const selectedOptionIds = selectionByQuestion.get(question.id) ?? [];
        return {
          attemptId,
          questionId: question.id,
          selectedOptionIds,
          score: scoreQuestion(question.correctOptionIds, selectedOptionIds),
        };
      });

      const score = finalScore(answerRows.map((a) => a.score));
      const locked = await tx
        .update(attempts)
        .set({ submittedAt: new Date(), finalScore: score, passed: score >= passThreshold })
        .where(and(eq(attempts.id, attemptId), isNull(attempts.submittedAt)))
        .returning({ id: attempts.id });
      if (locked.length === 0) throw new AttemptAlreadySubmittedError(attemptId);

      await tx.insert(answers).values(answerRows);
    });

    const stored = await getAttempt(db, attemptId);
    return stored!;
  });
}

/**
 * A guest's result is their most recent submitted attempt; earlier attempts
 * stay stored untouched. `attemptCount` is how many attempts they submitted.
 * rowid breaks ties between attempts submitted in the same millisecond.
 */
export async function getLatestSubmittedAttempt(
  db: Db,
  guestId: string,
): Promise<{ attempt: AttemptWithAnswers; attemptCount: number } | undefined> {
  const submitted = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.guestId, guestId), isNotNull(attempts.submittedAt)))
    .orderBy(desc(attempts.submittedAt), desc(sql`rowid`));

  const latest = submitted[0];
  if (!latest) return undefined;

  const attempt = await getAttempt(db, latest.id);
  return { attempt: attempt!, attemptCount: submitted.length };
}
