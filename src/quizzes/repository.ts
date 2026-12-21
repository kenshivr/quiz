import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { serializeWrite } from "../db/write-queue.js";
import type { RuleSection } from "../rules/parse-rules.js";
import { questions, quizzes, type Question, type QuestionOption, type Quiz } from "../db/schema.js";

export type NewQuestion = {
  prompt: string;
  options: QuestionOption[];
  correctOptionIds: string[];
  ruleQuote: string;
};

export type QuizWithQuestions = Quiz & { questions: Question[] };

/**
 * Stores a quiz and its questions together. Questions get their position
 * from their index. There is no update function for questions on purpose:
 * they are a snapshot, and changed rules mean a new quiz.
 */
export function createQuiz(
  db: Db,
  input: { sourceUrl: string; sourceHash: string; rules: RuleSection[]; questions: NewQuestion[] },
): Promise<QuizWithQuestions> {
  const quiz: Quiz = {
    id: randomUUID(),
    sourceUrl: input.sourceUrl,
    sourceHash: input.sourceHash,
    createdAt: new Date(),
    rules: input.rules,
  };
  const questionRows: Question[] = input.questions.map((question, position) => ({
    id: randomUUID(),
    quizId: quiz.id,
    position,
    ...question,
  }));

  return serializeWrite(db, async () => {
    await db.transaction(async (tx) => {
      await tx.insert(quizzes).values(quiz);
      if (questionRows.length > 0) await tx.insert(questions).values(questionRows);
    });
    return { ...quiz, questions: questionRows };
  });
}

/** The quiz with its questions in position order, or undefined. */
export async function getQuiz(db: Db, quizId: string): Promise<QuizWithQuestions | undefined> {
  const quiz = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).get();
  return quiz && withQuestions(db, quiz);
}

/** The quiz generated from exactly this version of the rules, or undefined. */
export async function findQuizBySource(
  db: Db,
  sourceUrl: string,
  sourceHash: string,
): Promise<QuizWithQuestions | undefined> {
  const quiz = await db
    .select()
    .from(quizzes)
    .where(and(eq(quizzes.sourceUrl, sourceUrl), eq(quizzes.sourceHash, sourceHash)))
    .get();
  return quiz && withQuestions(db, quiz);
}

/**
 * The most recent quiz of a rules URL, whatever its hash. rowid breaks ties
 * between quizzes created in the same millisecond.
 */
export async function findLatestQuizByUrl(
  db: Db,
  sourceUrl: string,
): Promise<QuizWithQuestions | undefined> {
  const quiz = await db
    .select()
    .from(quizzes)
    .where(eq(quizzes.sourceUrl, sourceUrl))
    .orderBy(desc(quizzes.createdAt), desc(sql`rowid`))
    .limit(1)
    .get();
  return quiz && withQuestions(db, quiz);
}

async function withQuestions(db: Db, quiz: Quiz): Promise<QuizWithQuestions> {
  const rows = await db
    .select()
    .from(questions)
    .where(eq(questions.quizId, quiz.id))
    .orderBy(asc(questions.position));
  return { ...quiz, questions: rows };
}
