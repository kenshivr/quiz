import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { serializeWrite } from "../db/write-queue.js";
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
  input: { sourceUrl: string; sourceHash: string; questions: NewQuestion[] },
): Promise<QuizWithQuestions> {
  const quiz: Quiz = {
    id: randomUUID(),
    sourceUrl: input.sourceUrl,
    sourceHash: input.sourceHash,
    createdAt: new Date(),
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
  if (!quiz) return undefined;

  const rows = await db
    .select()
    .from(questions)
    .where(eq(questions.quizId, quizId))
    .orderBy(asc(questions.position));

  return { ...quiz, questions: rows };
}
