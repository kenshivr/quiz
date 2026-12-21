import type { RuleSection } from "../rules/parse-rules.js";
import { integer, primaryKey, real, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export type QuestionOption = { id: string; text: string };

/**
 * One generated quiz. Its questions never change after creation: if the
 * house rules change, a new quiz is created, so an old attempt always points
 * at the exact questions the guest saw.
 */
export const quizzes = sqliteTable("quizzes", {
  id: text("id").primaryKey(),
  sourceUrl: text("source_url").notNull(),
  /** Hash of the Markdown the quiz was generated from. */
  sourceHash: text("source_hash").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /**
   * The house rules the quiz was generated from, parsed into sections. Null
   * for a quiz created before rules were stored.
   */
  rules: text("rules", { mode: "json" }).$type<RuleSection[]>(),
});

/** Snapshot rows: inserted once, never updated. */
export const questions = sqliteTable(
  "questions",
  {
    id: text("id").primaryKey(),
    quizId: text("quiz_id")
      .notNull()
      .references(() => quizzes.id),
    /** Zero-based order in the quiz; it also decides the question weight. */
    position: integer("position").notNull(),
    prompt: text("prompt").notNull(),
    options: text("options", { mode: "json" }).$type<QuestionOption[]>().notNull(),
    correctOptionIds: text("correct_option_ids", { mode: "json" }).$type<string[]>().notNull(),
    /** The house-rule text this question is grounded on. */
    ruleQuote: text("rule_quote").notNull(),
  },
  (table) => [unique().on(table.quizId, table.position)],
);

/**
 * One guest taking one quiz. A retake is a new row: there is deliberately no
 * unique constraint on (quiz, guest). `submittedAt` is the lock: once set,
 * the attempt never changes.
 */
export const attempts = sqliteTable("attempts", {
  id: text("id").primaryKey(),
  quizId: text("quiz_id")
    .notNull()
    .references(() => quizzes.id),
  guestId: text("guest_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }),
  /** Computed once at submit time and stored; reads never recompute it. */
  finalScore: real("final_score"),
  /**
   * Whether the final score reached the threshold in force at submit time.
   * Stored so a later change of the threshold never flips an old result.
   */
  passed: integer("passed", { mode: "boolean" }),
  /**
   * First and last day of the stay as YYYY-MM-DD. They are dates on the
   * building's calendar, not instants, so they are text: a timestamp would
   * shift the day with the time zone. Both are set or both are null.
   */
  checkIn: text("check_in"),
  checkOut: text("check_out"),
});

export const answers = sqliteTable(
  "answers",
  {
    attemptId: text("attempt_id")
      .notNull()
      .references(() => attempts.id),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id),
    selectedOptionIds: text("selected_option_ids", { mode: "json" }).$type<string[]>().notNull(),
    /** Computed once at submit time and stored. */
    score: real("score").notNull(),
  },
  (table) => [primaryKey({ columns: [table.attemptId, table.questionId] })],
);

export type Quiz = typeof quizzes.$inferSelect;
export type Question = typeof questions.$inferSelect;
export type Attempt = typeof attempts.$inferSelect;
export type Answer = typeof answers.$inferSelect;
