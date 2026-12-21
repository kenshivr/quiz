# Rule updates (requirement change, branch `change-1`)

## Objective

When a building changes its house rules, a guest who already received the pre-arrival quiz gets an
update only if a rule that affects their stay changed.

## Problem and why

The building now updates its house rules every week. Today the service only stores a hash of the
rules, so it knows that they changed but not what changed. It knows nothing about the stay (a guest
is an opaque id), it only looks at the rules when a guest asks for a quiz, and it sends nothing.

## Decisions (owner, 2026-12-21)

- **What changed is decided by code, not by an LLM.** The Markdown is split into sections and
  bullet rules, and two versions are compared after the same normalisation the grounding check
  uses. A change of formatting or spacing is not a rule change.
- **"Affects their stay" means by dates.** A change affects every guest whose stay has not ended.
  A guest who already checked out gets nothing.
- **The by-topic reading is documented, not built.** Telling a parking change only to guests who
  booked parking needs booking data this service does not receive. The README names the single
  function where that filter would go. Need and priority come before scale.
- **Updates are stored, not sent.** A stored update with a unique key per guest and rules version
  is what this change builds. Delivery (in-app inbox, live updates, SMS or push, optional guest
  account) is described in the README as the next step.

## Constraints

- Branch: `change-1`. Commits are made by the repository owner; the assistant proposes messages.
- TDD is on (source: project convention, see `odd/tasks/pre-arrival-quiz.md`). Runner: `npm test`
  (`vitest run`). Type check: `npm run typecheck`.
- No new dependency. No LLM call in this feature.
- The quiz behaviour does not change: new rules still produce a new quiz.

## Tasks

- [x] R1 Split the house rules into sections and rules, and compare two versions.
  - Pure functions, no database and no network.
  - Checks: same text with different formatting gives no change; an edited rule shows as one
    removed and one added; a new and a removed section are reported; a rule that moved inside
    its section is not a change.
  - Evidence: RED observed (`Cannot find module '../../src/rules/parse-rules.js'`, same for the
    diff), then `npm test` 157 passed (143 before, 14 new) and `tsc --noEmit` passes. Run on the
    real Harbor Lofts rules: 9 sections and 26 rules read; changing the parking price from $18 to
    $22 together with a spacing and case change in another rule reported one change, in Parking.
  - Limits: two rules with the same text in one section count as one; nested bullets are read as
    part of the rule above them.
  - Files: `src/rules/parse-rules.ts`, `src/rules/diff-rules.ts`, `tests/rules/`. Commit: `0b3094b`.
- [x] R2 Store the rules of every version and the dates of the stay.
  - The parsed rules are saved with the quiz they belong to; `POST /attempts` accepts optional
    `checkIn` and `checkOut`.
  - `quizzes.rules` (JSON, nullable): a quiz is already one version of the rules, so no separate
    versions table. Null means the quiz was created before rules were stored.
  - `attempts.check_in` and `attempts.check_out` (text `YYYY-MM-DD`, nullable): dates on the
    building's calendar, not instants. Both or neither, real calendar dates, check-out not before
    check-in; anything else is a 400. Decision (owner, 2026-12-21): store both dates even though
    only the check-out decides today.
  - A guest without dates will get no update in R3: without a check-out the stay cannot be said
    to be unfinished.
  - Evidence: RED observed (7 new tests failing, the existing ones passing), then `npm test` 165
    passed and `tsc --noEmit` passes. Real run on port 3008: with dates 201 and the dates echoed,
    without dates 201, one date only 400, check-out before check-in 400, `2026-02-30` 400.
  - Files: `src/db/schema.ts`, `src/quizzes/`, `src/attempts/repository.ts`, `src/app.ts`,
    `drizzle/0002_*`, tests next to each.
- [ ] R3 Weekly entry point and the guest's updates.
  - `POST /rules/refresh` (meant for a scheduler) downloads the rules; if they changed it stores
    the new version and creates one update per affected guest. `GET /guests/:guestId/updates`
    returns them. Running the refresh twice creates nothing new.
- [ ] R4 README: the approach in 5 lines, the two readings of "affects their stay", and how
  delivery would be built.

## Acceptance

- A guest with an unfinished stay who received the quiz of version N gets exactly one update
  listing the changed rules when version N+1 appears.
- A guest whose stay ended, or one created after the change, gets none.
- A formatting-only change of the Markdown creates no update.
- `npm test` and `npm run typecheck` pass.

## Progress

R1 committed. R2 done, waiting for the owner's commit. Next step: R3.
