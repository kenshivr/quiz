# Pre-arrival quiz

A small API that turns a building's house rules (a Markdown document) into a short quiz, lets a
guest take it before arriving, scores it deterministically and stores the result. The front desk
gets each guest's result and a list of the rules guests most often get wrong.

The same code runs on any house-rules document: the building is one environment variable.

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
```

### Checks

```bash
npm test            # 143 tests, no network and no LLM needed
npm run typecheck
npm run generate    # prints a freshly generated quiz without storing it
```

## API

| Route | For | Returns |
|---|---|---|
| `POST /attempts` | guest | 201, a new attempt with its questions |
| `GET /attempts/:id` | guest | The same attempt; includes the result once submitted |
| `POST /attempts/:id/answers` | guest | Score, pass flag, and per question the correct options and the quoted rule |
| `GET /guests/:guestId/result` | front desk | The guest's most recent submitted attempt |
| `GET /reports/most-missed` | front desk | Miss rate per question, with the quoted rule |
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

## NOT BUILT

- **Authentication and roles.** The front-desk routes are open. See known limits.
- **A web UI.** The brief is about the agent system; the API is what a UI would call.
- **Deployment.** It runs locally with one command.
- **LLM observability** (token counts, cost, latency dashboards). Failures are logged to the console.
- **Several generation strategies or prompt evaluation.** One prompt, validated by code.
- **Retakes that skip questions already answered correctly.** A retake shows the same quiz.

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

The task list, decisions and evidence for each step are in
[`odd/tasks/pre-arrival-quiz.md`](odd/tasks/pre-arrival-quiz.md).

## TIME SPENT

About 3 hours over three days: reading the brief and agreeing scope and stack, then building,
reviewing and running each task.
