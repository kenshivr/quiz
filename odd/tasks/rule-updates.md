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
- [x] R3 Scheduled entry point and the guest's updates.
  - `POST /rules/refresh` (meant for a scheduler) downloads the rules; if they changed it stores
    the new version and creates one update per affected guest. `GET /guests/:guestId/updates`
    returns them. Running the refresh twice creates nothing new.
  - Decision (owner, 2026-12-21): the scheduler runs it twice a day, not once a week. The
    morning run covers what is pending before the working day, the afternoon run covers what
    changed during the day, because a guest can arrive at any hour. It costs no extra LLM call:
    the refresh only downloads the rules and compares the hash, and a quiz is generated once per
    version of the rules.
  - Decision (owner, 2026-12-21): the building's time zone is a variable, `BUILDING_TIME_ZONE`
    (default `UTC`), because "today" decides which stays have ended. The check-out day still
    counts. An invalid zone stops the start-up.
  - Each guest is compared with the last version they knew (their latest attempt or update), not
    with the previous version: a guest who skipped a version sees everything that changed for
    them, and a rule that changed and changed back creates nothing.
  - New table `rule_updates` with a unique key on guest and version; inserts ignore a conflict.
  - Known limits: the refresh generates the quiz of a new version, so it answers 503 and stores
    nothing while the LLM is unavailable (the scheduler tries again); both routes are open, like
    the front-desk routes; a guest with an old finished stay and a new one is matched by any
    unfinished stay.
  - Evidence: RED observed (new modules missing, new routes 404), then `npm test` 189 passed and
    `tsc --noEmit` passes. Real run with the live LLM on a rules file served locally and a
    separate database: three guests (stay until Dec 27, stay ended Dec 15, no dates); refresh
    with unchanged rules created 0; after the parking price went from $18 to $22 the refresh
    created 1 (3.2 s, new quiz generated) and a second run created 0; only the guest with the
    unfinished stay has the update, with the old and the new rule.
  - Files: `src/updates/`, `src/db/schema.ts`, `src/config.ts`, `src/app.ts`, `src/index.ts`,
    `drizzle/0003_*`, `tests/updates/`, `tests/app.test.ts`.
- [x] R4 README: the approach in 5 lines, the two readings of "affects their stay", and how
  delivery would be built.
  - New section "Requirement change: rule updates": the 5 lines, by dates against by topic, the
    date format and the time zone, why the schedule is a route and not a timer inside the
    service (decision explained in depth at the owner's request), the twice-a-day schedule with
    its cron line, and the delivery design.
  - Also updated: variables table, the try-it steps, the test count, the API table, assumptions,
    not built, known limits and the AI log.
  - Check: structural readback of the file; the commands of the new try-it step are the ones of
    the R3 real run.

## Acceptance

- A guest with an unfinished stay who received the quiz of version N gets exactly one update
  listing the changed rules when version N+1 appears.
- A guest whose stay ended, or one created after the change, gets none.
- A formatting-only change of the Markdown creates no update.
- `npm test` and `npm run typecheck` pass.

## Progress

R1 and R2 committed (`0b3094b`, `59fb321`). R3 and R4 done, waiting for the owner's commits.
Next step: push `change-1` and reply to the email with the 5 lines.
