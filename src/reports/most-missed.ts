import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { answers, attempts } from "../db/schema.js";
import { findLatestQuizByUrl } from "../quizzes/repository.js";
import { MAX_POINTS } from "../scoring/scoring.js";

export type MostMissedQuestion = {
  questionId: string;
  prompt: string;
  ruleQuote: string;
  answers: number;
  missed: number;
  /** missed / answers, from 0 to 1. */
  missRate: number;
};

export type MostMissedReport = {
  quizId: string | null;
  sourceUrl: string;
  guestsCounted: number;
  minAnswers: number;
  questions: MostMissedQuestion[];
};

/**
 * Which questions guests miss most, for the most recent quiz of a rules URL.
 *
 * Only each guest's first submitted attempt counts: a retake is helped by
 * having seen the questions, so it would hide what guests really understood.
 * A question is missed when its score is below full marks. Questions with
 * fewer than `minAnswers` answers are left out as noise.
 *
 * The aggregation is done in memory on purpose: a guest-sized table is small
 * and this reads more easily than one large SQL statement.
 */
export async function getMostMissed(
  db: Db,
  options: { houseRulesUrl: string; minAnswers: number },
): Promise<MostMissedReport> {
  const quiz = await findLatestQuizByUrl(db, options.houseRulesUrl);
  if (!quiz) {
    return { quizId: null, sourceUrl: options.houseRulesUrl, guestsCounted: 0, minAnswers: options.minAnswers, questions: [] };
  }

  // Earliest submission first, so the first row seen for a guest is their first attempt.
  const submitted = await db
    .select({ id: attempts.id, guestId: attempts.guestId })
    .from(attempts)
    .where(and(eq(attempts.quizId, quiz.id), isNotNull(attempts.submittedAt)))
    .orderBy(asc(attempts.submittedAt), asc(sql`rowid`));

  const firstAttemptByGuest = new Map<string, string>();
  for (const { id, guestId } of submitted) {
    if (!firstAttemptByGuest.has(guestId)) firstAttemptByGuest.set(guestId, id);
  }
  const attemptIds = [...firstAttemptByGuest.values()];

  const rows =
    attemptIds.length === 0
      ? []
      : await db.select().from(answers).where(inArray(answers.attemptId, attemptIds));

  const report: MostMissedQuestion[] = [];
  for (const question of quiz.questions) {
    const given = rows.filter((row) => row.questionId === question.id);
    if (given.length < options.minAnswers) continue;

    const missed = given.filter((row) => row.score < MAX_POINTS).length;
    report.push({
      questionId: question.id,
      prompt: question.prompt,
      ruleQuote: question.ruleQuote,
      answers: given.length,
      missed,
      missRate: missed / given.length,
    });
  }

  // Array.sort is stable, so equal questions keep quiz order.
  report.sort((a, b) => b.missRate - a.missRate || b.answers - a.answers);

  return {
    quizId: quiz.id,
    sourceUrl: quiz.sourceUrl,
    guestsCounted: attemptIds.length,
    minAnswers: options.minAnswers,
    questions: report,
  };
}
