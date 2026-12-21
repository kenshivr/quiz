import type { Db } from "../db/client.js";
import { diffRules } from "../rules/diff-rules.js";
import { getOrCreateCurrentQuiz, type CurrentQuizDeps } from "../quizzes/current-quiz.js";
import {
  findGuestsWithOpenStay,
  findLastKnownQuizIds,
  findRulesByQuizId,
  insertRuleUpdates,
  type NewRuleUpdate,
} from "./repository.js";

export type RefreshDeps = CurrentQuizDeps & {
  /** The building's calendar date as YYYY-MM-DD. */
  today: () => string;
};

/**
 * Brings the rules up to date and records what changed for every guest whose
 * stay has not ended. Meant to run on a schedule.
 *
 * The current quiz is looked up (or generated) first; if that fails nothing is
 * stored. Each guest is compared with the last version they knew, so a guest
 * who skipped a version sees the difference between what they knew and now.
 * A guest whose last version has no stored rules is skipped: there is nothing
 * to compare. Running it again creates no second update.
 */
export async function refreshRules(db: Db, deps: RefreshDeps): Promise<{ quizId: string; updatesCreated: number }> {
  const current = await getOrCreateCurrentQuiz(db, deps);
  if (!current.rules) return { quizId: current.id, updatesCreated: 0 };

  const guestIds = await findGuestsWithOpenStay(db, current.sourceUrl, deps.today());
  const lastKnown = await findLastKnownQuizIds(db, current.sourceUrl, guestIds);
  const rulesByQuiz = await findRulesByQuizId(db, [...new Set(lastKnown.values())]);

  const updates: NewRuleUpdate[] = [];
  for (const [guestId, knownQuizId] of lastKnown) {
    const knownRules = rulesByQuiz.get(knownQuizId);
    if (knownQuizId === current.id || !knownRules) continue;

    const changes = diffRules(knownRules, current.rules);
    if (changes.length > 0) updates.push({ guestId, quizId: current.id, fromQuizId: knownQuizId, changes });
  }

  return { quizId: current.id, updatesCreated: await insertRuleUpdates(db, updates) };
}
