# Pre-arrival quiz

A small API that turns a building's house rules (a Markdown document) into a short quiz, lets a
guest take it before arriving, scores it deterministically and stores the result. The front desk
gets each guest's result and a list of the rules guests most often get wrong.

The same code runs on any house-rules document: the building is one environment variable.

When the building changes its rules, a guest whose stay has not ended gets an update listing exactly
what changed. That part was added later as a requirement change and is described in
[Requirement change: rule updates](#requirement-change-rule-updates).

## HOW TO RUN

Requires Node 22 or newer.

```bash
npm install
cp .env.example .env      # then fill in the values below
npm start                 # http://localhost:3008
```

| Variable | Needed | Default | Purpose |
|---|---|---|---|
| `HOUSE_RULES_URL` | yes | none | Markdown document the quiz is generated from |
| `GROQ_API_KEY` | one of the two | none | Primary LLM provider |
| `OPENROUTER_API_KEY` | one of the two | none | Fallback LLM provider |
| `GROQ_MODEL` | no | `openai/gpt-oss-120b` | |
| `OPENROUTER_MODEL` | no | `google/gemma-4-31b-it:free` | |
| `QUIZ_QUESTION_COUNT` | no | `8` | Between 5 and 8 |
| `PASS_THRESHOLD` | no | `3` | Out of 4 |
| `MOST_MISSED_MIN_ANSWERS` | no | `3` | |
| `LLM_TIMEOUT_MS` | no | `20000` | Per call |
| `BUILDING_TIME_ZONE` | no | `UTC` | IANA zone of the building, for example `America/Chicago`. Decides which stays have ended |
| `DATABASE_URL` | no | `file:./data/quiz.db` | SQLite file, created on first start |
| `PORT` | no | `3008` | |

The database and its tables are created automatically on start. There is nothing else to install.

Two house-rules documents to try (switch buildings by changing `HOUSE_RULES_URL`):

- `https://gist.githubusercontent.com/kenshivr/138666cb6ca80d3c25e6bef07655a122/raw/8d1bb489daf4aff1e62b068cc73102a269747cb8/house-rules-harbor-lofts.md`
- `https://gist.githubusercontent.com/kenshivr/138666cb6ca80d3c25e6bef07655a122/raw/8d1bb489daf4aff1e62b068cc73102a269747cb8/house-rules-pine-court.md`

### Try it

```bash
# 1. A guest starts the quiz (the first call generates it, about 5 seconds)
curl -X POST localhost:3008/attempts -H "content-type: application/json" \
  -d '{"guestId":"guest-1"}'

# 2. Submit the answers, using the attemptId and question ids from step 1
curl -X POST localhost:3008/attempts/<attemptId>/answers -H "content-type: application/json" \
  -d '{"answers":[{"questionId":"<id>","selectedOptionIds":["a"]}]}'

# 3. Front desk
curl localhost:3008/guests/guest-1/result
curl localhost:3008/reports/most-missed

# 4. Rule updates: a guest with a stay, then the scheduled check, then the guest's updates
curl -X POST localhost:3008/attempts -H "content-type: application/json" \
  -d '{"guestId":"guest-2","checkIn":"2026-12-24","checkOut":"2026-12-27"}'
curl -X POST localhost:3008/rules/refresh
curl localhost:3008/guests/guest-2/updates
```

Step 4 creates an update only when the document behind `HOUSE_RULES_URL` changed after the guest
got the quiz. The two sample URLs are pinned to one revision, so to see an update, point
`HOUSE_RULES_URL` at a document you can edit, change a rule and call the refresh again.

### Checks

```bash
npm test            # 189 tests, no network and no LLM needed
npm run typecheck
npm run generate    # prints a freshly generated quiz without storing it
```

## API

| Route | For | Returns |
|---|---|---|
| `POST /attempts` | guest | 201, a new attempt with its questions. Optional `checkIn` and `checkOut` (`YYYY-MM-DD`) record the stay |
| `GET /attempts/:id` | guest | The same attempt; includes the result once submitted |
| `POST /attempts/:id/answers` | guest | Score, pass flag, and per question the correct options and the quoted rule |
| `GET /guests/:guestId/result` | front desk | The guest's most recent submitted attempt |
| `GET /reports/most-missed` | front desk | Miss rate per question, with the quoted rule |
| `POST /rules/refresh` | scheduler | Checks the rules and creates the updates; returns how many were created |
| `GET /guests/:guestId/updates` | guest | The rule changes that affect this guest, most recent first |
| `GET /health` | ops | `{"status":"ok"}` |

Errors are `{ "error": { "code", "message" } }`: 400 invalid input, 404 unknown, 409 already
submitted, 503 quiz unavailable.

## How it works

1. **Generate.** The Markdown is downloaded and sent to the LLM with a request for questions, each
   carrying a word-for-word quote of the rule it is based on.
2. **Validate.** Every question must pass a schema check and a grounding check: its quote has to
   exist in the Markdown. This is a plain text comparison, not a second LLM call, so the same input
   always gives the same verdict. The four options of each question are then put in a random order,
   because models tend to place the correct answer on the same letter.
3. **Store once.** The quiz is saved with a hash of the rules and reused for every guest until the
   document changes.
4. **Score.** Scoring is pure code with no LLM involved: 0 to 4 points per question, later questions
   weigh 10% more than the previous one, and the final score is the weighted average.

## Decisions

The brief left these open. Each is a one-line product decision with its reason.

1. **A question the house rules do not support** is dropped and never shown. If fewer than 5
   questions survive, the generation counts as failed and the next provider is tried. One bad
   question should not cost a whole quiz, and an invented rule should never reach a guest.
2. **"Passed"** means 3.0 out of 4 or more (75%, configurable). The guest sees the score and the
   quoted rule for each question. The front desk sees each guest's result. **Failing does not block
   check-in**: it flags the guest for a two-minute review of the missed rules on arrival. Locking
   out a paying guest over a quiz is a business problem the brief did not ask for.
3. **Retakes are allowed** and each one is a new attempt; earlier attempts are never modified. The
   guest's result is the most recent one. The point of the quiz is that the guest learns the rule.
4. **Immutable** once answered: the questions of a generated quiz, and the answers, scores and pass
   flag of a submitted attempt. The pass flag is stored, so changing the threshold later never
   flips an old result.
5. **The most-missed list** is for fixing how a rule is communicated, not for judging guests. The
   front desk mentions the top ones when handing over the keys; a rule that stays on top means the
   guide needs rewriting. It counts only each guest's first attempt, because that shows what guests
   understand without help, and it skips questions with fewer than 3 answers.

Two more that came up while building:

6. **Multi-answer scoring:** every wrong option selected cancels a correct one, floor at 0. Ticking
   every box can never beat knowing the answer.
7. **One quiz per version of the rules, shared by all guests.** The most-missed list only means
   something when guests answer the same questions, and it costs one LLM call per rules version
   instead of one per guest.

## Requirement change: rule updates

Built on the branch `change-1`. The requirement: the building now updates its house rules every
week, and a guest who already got the pre-arrival message must get an update only if a rule that
affects their stay changed.

### The approach in 5 lines

1. Every version of the rules is stored split into sections and rules, next to the quiz generated from it.
2. Two versions are compared by code, not by an LLM, after removing formatting: the result is the exact rules removed and added, per section.
3. A stay is two dates sent with the attempt; a change affects a guest while their check-out is today or later.
4. `POST /rules/refresh`, called by a scheduler, compares each such guest's last known version with the current one and stores one update when something changed.
5. A unique key per guest and version makes the refresh safe to repeat; the update is stored and read with `GET /guests/:guestId/updates`, and sending it is the next step.

### What "affects their stay" means

There are two honest readings, and I built the first.

- **By dates (built).** A change affects every guest whose stay has not ended. A guest who already
  checked out gets nothing; a guest who arrives next week does. It needs only the dates of the
  stay, which any booking system has.
- **By topic (not built).** A parking change goes only to guests who booked parking, a pet rule
  only to guests travelling with a service animal. It is finer, but it needs booking details this
  service does not receive, and a mapping from each section of the rules to the guests it concerns.
  Guessing that mapping would produce confident, wrong silence: a guest not told about a rule that
  did apply to them.

By dates comes first because it is correct with the data that exists today, and telling a guest
about a rule that turns out not to matter to them costs far less than not telling them about one
that does. The by-topic filter has one place to go: `findGuestsWithOpenStay` in
`src/updates/repository.ts` decides who is a candidate, and a second condition there is the whole
change once the booking data arrives.

Each guest is compared with **the last version they knew** (their latest quiz or update), not with
the previous version. A guest who skipped a version sees everything that changed for them, and a
rule that changed and then changed back produces no update at all.

A guest with no dates gets no update: without a check-out, the service cannot say the stay is
still open, and notifying every old attempt is the opposite of what was asked.

### Dates

Stay dates are `YYYY-MM-DD` text on the way in, in the database and on the way out, with no
conversion. They are days on the building's calendar, not instants, so a timestamp would move the
day with the time zone. It is also the format of Guesty's localized stay dates
(`checkInDateLocalized`, `checkOutDateLocalized`), so a caller passes them through unchanged.
`MM/DD/YYYY` belongs to the screen that shows a date to a person, not to the API.

"Today" is read in `BUILDING_TIME_ZONE`. At 11 PM in Chicago it is already tomorrow in UTC, and a
guest checking out today would silently stop counting.

### Why the schedule is not inside the service

The service exposes `POST /rules/refresh` and does not run a timer of its own. An internal timer
would be about ten lines, so leaving it out is a decision, not a shortcut:

- **More than one copy of the service.** With two processes behind a load balancer, an internal
  timer fires in both. The unique key would still prevent a duplicated update, but both would
  download the rules and could both generate a quiz. An external scheduler fires once, however many
  copies are running.
- **Restarts and deploys.** A timer lives as long as its process. If the service restarts at the
  scheduled minute, that run is lost and nothing records it. A scheduler retries and keeps a
  history of what ran and what failed.
- **It can be triggered by hand.** When the building changes an urgent rule at noon, someone calls
  the route and the guests are covered, without waiting for the next run and without a deploy.
- **The schedule is configuration.** Moving from twice a day to every hour, or to a different hour
  per building, changes a line in the scheduler and nothing in this code.
- **It is tested like any other route.** No fake clocks: the tests call the refresh and check what
  was stored.

The cost is real: there is one more piece to configure, and the project no longer does everything
with one command. For a single process an internal timer would work. The route is the choice that
still works at 200 buildings.

This is safe only because the refresh is idempotent: calling it twice, or by two schedulers by
mistake, creates nothing new.

**Recommended schedule: twice a day**, in the building's time zone, even though the rules change
weekly.

```cron
CRON_TZ=America/Chicago
0 7,17 * * *  curl -fsS -X POST https://<host>/rules/refresh
```

The morning run covers what is pending before the working day starts. The afternoon run covers
what was changed during the day, because a guest can arrive at any hour and a rule edited at noon
should not wait until next morning. Running it often costs almost nothing: a refresh downloads the
document and compares a hash. The LLM is called once per version of the rules, never per run and
never per guest. With weekly changes that is 14 downloads and one generation a week.

### How I would deliver the update

Delivery is not built. This change stores the update and exposes it; the rest is how I would take
it to the guest.

- **Per-guest updates: fan-out on write.** The content of a change is stored once and each affected
  guest gets a small row pointing at it, carrying their own state: pending, sent, read. Reading an
  inbox is then one indexed query, and the system can answer "who was told, and when". This is the
  model I have run in production for in-app notifications, and `rule_updates` is its first table.
- **Building-wide notices: fan-out on read.** A notice that concerns every guest of a building
  (the lobby is closed on Tuesday) would be stored once with no row per guest, and each guest would
  see the notices newer than the last one they read. One event for many readers should not turn
  into thousands of rows. I have not run this half in production; it is what I would add here.
- **Live in the app: a WebSocket.** A guest who has the app open sees the change appear without
  reloading.
- **Outside the app: SMS, WhatsApp, push or email.** Check-in and check-out are time-sensitive, so
  a guest must be reachable without opening anything. The channel is the one the booking already
  uses to send the door code. Sending is retried, and the unique key keeps a retry from telling
  the guest twice.
- **Webhooks, server to server only.** Guesty tells this service about a new, changed or cancelled
  reservation, which is where the stay dates should come from instead of the caller.
- **An optional guest account.** Without one, everything works with the reservation id and a
  signed link. With one, a guest gets an inbox, a history across stays and a choice of channel.
  Guests are invited to create it, never required to.

## ASSUMPTIONS

- A guest is identified by an opaque `guestId` supplied by the caller (a booking system, in
  practice). This service does not know who the guest is.
- One deployment serves one building, chosen by `HOUSE_RULES_URL`.
- The house rules fit in a single prompt. Both sample documents are about 3 KB.
- An unanswered question scores 0.
- SQLite is enough here and makes the project run with no external service. The data layer goes
  through Drizzle, so moving to Postgres is a change of driver and migrations, not of the code that
  uses it.
- The service runs as a single process (see known limits).
- The caller knows the stay and sends its dates with the attempt. A guest without dates is never
  sent a rule update.
- The house rules keep their shape: `## ` sections with one `- ` bullet per rule. That is what makes
  a rule something code can compare.

## NOT BUILT

- **Authentication and roles.** The front-desk routes are open. See known limits.
- **A web UI.** The brief is about the agent system; the API is what a UI would call.
- **Deployment.** It runs locally with one command.
- **LLM observability** (token counts, cost, latency dashboards). Failures are logged to the console.
- **Several generation strategies or prompt evaluation.** One prompt, validated by code.
- **Retakes that skip questions already answered correctly.** A retake shows the same quiz.
- **Delivery of rule updates.** An update is stored and can be read; nothing is sent to the guest.
  The design is in [How I would deliver the update](#how-i-would-deliver-the-update).
- **The by-topic filter for rule updates**, and the scheduler itself: the service exposes the route
  a scheduler calls.

## Known limits

Things I know are imperfect and chose to state instead of hide:

- **Open front-desk routes leak answers.** With no authentication, anyone can call
  `/reports/most-missed` or `/guests/:guestId/result` and read rule quotes and correct options.
  The fix is authentication, which is out of scope.
- **Grounding proves the quote exists, not that it justifies the answer.** A question can quote a
  real rule and still mark the wrong option as correct.
- **The OpenRouter fallback is covered by tests only.** In my real runs the free model answered
  HTTP 429 (rate limit), so I never saw the fallback succeed against the live service.
- **Single process.** Concurrent writes are queued in memory and concurrent first requests share one
  generation, both inside one process. Two processes could each generate a quiz for the same rules.
- **Two tests prove less than their names suggest.** The "nothing is stored on failure" tests fail
  before any write, so they do not exercise the rollback; the concurrent-submit test exercises the
  write queue, not the `submitted_at IS NULL` guard behind it.
- A model reply wrapped in a code fence fails that attempt and is retried.
- **The refresh depends on the LLM when the rules changed.** A new version of the rules gets its
  quiz generated in the same call, so while every provider is down the refresh answers 503 and
  stores nothing; the next scheduled run tries again. The upside is that the first guest after a
  change does not wait for the generation.
- **`POST /rules/refresh` and `GET /guests/:guestId/updates` are open**, like the front-desk
  routes. Anyone can trigger a refresh; it is idempotent and calls the LLM only when the rules
  really changed, so the damage is bounded, but it needs the same authentication.
- **Comparing rules is textual.** An edited rule shows as one removed and one added, a rule moved
  to another section shows as removed there and added here, two identical rules in one section
  count as one, and a nested bullet is read as part of the rule above it.
- **A guest is matched by any unfinished stay.** A returning guest with an old stay and a new one
  is compared with the last version they knew across both.
- **A quiz created before this change has no stored rules**, so a guest who only knows that
  version gets no update until they take a newer quiz.

## AI LOG

I used Claude Code throughout. The split was the same from start to finish: **I decided, the
assistant executed, I reviewed the result and chose what to keep.**

- **Before any code**, I read the brief and discussed with the assistant what was actually being
  asked, what to build and what to leave out, and which stack to use.
- **I made the decisions**: SQLite so the project installs with one command, the data model, the
  scoring rules, and every product decision listed above. The assistant laid out the options and
  their consequences; the choice was mine each time.
- **The assistant wrote the code**, tests first, one task at a time. I reviewed each task before
  committing it myself.
- **The data model, the generation and the API each got a second, independent review pass** by a
  separate agent that had not written the code. Generation and the API were also run for real
  against the live LLM.

Writing code was the smaller part of the work. What mattered was finding problems and deciding what
to do about them. The ones worth knowing:

| Problem | How it was found | What I did |
|---|---|---|
| A guest scoring exactly 3.0 was stored as **failed**: floating-point noise turned 3 into 2.9999999999999996 on quizzes of 5 or more questions | Independent review; the existing test used a single question, where the error does not appear | Round the final score to 12 decimals; test with several quiz lengths |
| The default Groq model returned HTTP 404 | First real run. The assistant had picked a model that was retired months ago | Switched the default; kept the model configurable |
| Empty variables in `.env` crashed the start | First real run | Empty now means "use the default" |
| A reply with more questions than requested was stored whole; a repeated question was kept | Independent review | Cut to the requested count; drop repeats |
| A question count below 5 could never succeed | Independent review | Rejected at start-up with a clear error |
| A second concurrent write failed with `SQLITE_BUSY` | While building the data model | Queue writes inside the process |
| The answers payload had no size limit | Independent review | Limits in the input schema |
| A guest could **pass without reading the rules**: the model put the correct answer on "b" in five of six questions, so choosing "b" every time scored 3.17 | I tested the finished API by hand, then asked for a script that answers a whole quiz with one letter | Shuffle the options of every question before the quiz is stored. After the fix the best single-letter score in a real run was 2.08 |

Where the assistant was wrong, it was usually confident: the retired model had been reported as
listed in the provider's documentation. The real run is what caught it, which is why I ran everything
against the live service instead of trusting green tests.

The requirement change was built the same way. Two things in it came from checking instead of
assuming. I wanted the stay dates in the format people in the United States read, `MM/DD/YYYY`;
looking at the MySQL, PostgreSQL and Guesty documentation showed that the format between systems is
`YYYY-MM-DD` and the other one belongs to the screen, so the code stayed as it was. And I chose to
run the check twice a day instead of weekly, from how a working day goes at a front desk, after
confirming that a run costs a download and a hash, not an LLM call.

The task list, decisions and evidence for each step are in
[`odd/tasks/pre-arrival-quiz.md`](odd/tasks/pre-arrival-quiz.md) and, for the requirement change,
[`odd/tasks/rule-updates.md`](odd/tasks/rule-updates.md).

## TIME SPENT

About 3 hours over three days: reading the brief and agreeing scope and stack, then building,
reviewing and running each task.
