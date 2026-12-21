import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { attempts, quizzes, ruleUpdates, type RuleUpdate } from "../db/schema.js";
import { serializeWrite } from "../db/write-queue.js";
import type { RuleChange } from "../rules/diff-rules.js";
import type { RuleSection } from "../rules/parse-rules.js";

export type NewRuleUpdate = { guestId: string; quizId: string; fromQuizId: string; changes: RuleChange[] };

/**
 * Guests with an attempt on this rules URL whose stay has not ended. The
 * check-out day itself still counts. Dates are YYYY-MM-DD text, so comparing
 * strings is comparing days; a guest without dates never matches.
 */
export async function findGuestsWithOpenStay(db: Db, sourceUrl: string, today: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ guestId: attempts.guestId })
    .from(attempts)
    .where(and(inArray(attempts.quizId, quizIdsOf(db, sourceUrl)), isNotNull(attempts.checkOut), gte(attempts.checkOut, today)));
  return rows.map((row) => row.guestId);
}

/**
 * For each guest, the quiz of their most recent event on this rules URL: an
 * attempt or an update they were given. It is ordered by when the guest
 * learned a version, not by when the version was created, because the rules
 * can go back to an earlier one.
 *
 * On a tie in time an update wins over an attempt (the refresh that created it
 * ran after the attempt it compares with), and rowid breaks ties inside a table.
 */
export async function findLastKnownQuizIds(db: Db, sourceUrl: string, guestIds: string[]): Promise<Map<string, string>> {
  if (guestIds.length === 0) return new Map();
  const quizIds = quizIdsOf(db, sourceUrl);

  const attemptEvents = await db
    .select({ guestId: attempts.guestId, quizId: attempts.quizId, at: attempts.createdAt, rowid: sql<number>`rowid` })
    .from(attempts)
    .where(and(inArray(attempts.guestId, guestIds), inArray(attempts.quizId, quizIds)));
  const updateEvents = await db
    .select({ guestId: ruleUpdates.guestId, quizId: ruleUpdates.quizId, at: ruleUpdates.createdAt, rowid: sql<number>`rowid` })
    .from(ruleUpdates)
    .where(and(inArray(ruleUpdates.guestId, guestIds), inArray(ruleUpdates.quizId, quizIds)));

  const events = [
    ...attemptEvents.map((event) => ({ ...event, isUpdate: 0 })),
    ...updateEvents.map((event) => ({ ...event, isUpdate: 1 })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.isUpdate - b.isUpdate || a.rowid - b.rowid);

  // Oldest first, so the last event written for a guest is their most recent.
  return new Map(events.map((event) => [event.guestId, event.quizId]));
}

/**
 * Inserts all updates of one refresh in a single transaction and returns how
 * many rows were really created. A guest who already has an update for that
 * version is left alone, so running the refresh again changes nothing.
 */
export function insertRuleUpdates(db: Db, updates: NewRuleUpdate[]): Promise<number> {
  if (updates.length === 0) return Promise.resolve(0);
  const rows: RuleUpdate[] = updates.map((update) => ({ id: randomUUID(), createdAt: new Date(), ...update }));

  return serializeWrite(db, () =>
    db.transaction(async (tx) => {
      const inserted = await tx
        .insert(ruleUpdates)
        .values(rows)
        .onConflictDoNothing({ target: [ruleUpdates.guestId, ruleUpdates.quizId] })
        .returning({ id: ruleUpdates.id });
      return inserted.length;
    }),
  );
}

/** A guest's updates, most recent first. rowid breaks ties inside the same millisecond. */
export function listGuestUpdates(db: Db, guestId: string): Promise<RuleUpdate[]> {
  return db
    .select()
    .from(ruleUpdates)
    .where(eq(ruleUpdates.guestId, guestId))
    .orderBy(desc(ruleUpdates.createdAt), desc(sql`rowid`));
}

function quizIdsOf(db: Db, sourceUrl: string) {
  return db.select({ id: quizzes.id }).from(quizzes).where(eq(quizzes.sourceUrl, sourceUrl));
}

/** The stored rules of some quizzes, by quiz id; null for a quiz created before rules were stored. */
export async function findRulesByQuizId(db: Db, quizIds: string[]): Promise<Map<string, RuleSection[] | null>> {
  if (quizIds.length === 0) return new Map();
  const rows = await db.select({ id: quizzes.id, rules: quizzes.rules }).from(quizzes).where(inArray(quizzes.id, quizIds));
  return new Map(rows.map((row) => [row.id, row.rules]));
}
