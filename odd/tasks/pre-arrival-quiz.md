# Pre-arrival quiz (Pentice Forward Engineer challenge, Type A)

## Objective

A small production-ready agent system in Node/TypeScript that generates a quiz from a building's
house-rules Markdown, runs it for a guest, scores it deterministically and stores the result.

## Problem and why

The front desk needs to learn which house rules guests misunderstand before they arrive. The brief is
incomplete on purpose: prioritisation, assumptions and what is left out are graded as much as the code.

## Constraints

- Deadline: 2026-12-20 19:43 (48 h after the challenge email). About 4 hours of build time.
- Stack: Hono on Node 22, SQLite (libSQL file) with Drizzle, Zod, Vitest.
- LLM: Groq first, one retry, then OpenRouter as fallback, then a clear 503. Per-call timeout.
- The app must run on both house-rules files without code changes (URL is configurable).
- Secrets only as names in `.env.example`.
- TDD: strict (source: user global configuration). Runner: `npm test` (`vitest run`).
- Commits are made by the repository owner; the assistant only proposes commit messages.

## House-rules sources

- https://gist.githubusercontent.com/kenshivr/138666cb6ca80d3c25e6bef07655a122/raw/8d1bb489daf4aff1e62b068cc73102a269747cb8/house-rules-harbor-lofts.md
- https://gist.githubusercontent.com/kenshivr/138666cb6ca80d3c25e6bef07655a122/raw/8d1bb489daf4aff1e62b068cc73102a269747cb8/house-rules-pine-court.md

## Tasks

- [x] T0 Project skeleton: package.json, tsconfig, .gitignore, dependencies, `/health` endpoint.
  - Evidence: `tsc --noEmit` passes; `GET /health` returned 200 `{"status":"ok"}` on port 3008.
  - `.env.example` created by the owner (assistant is not allowed to write `.env.*`).
- [x] T1 Scoring as pure functions with tests: single answer, proportional multi-answer, weighted
  average with geometric weights (1.0, growing 10% per question).
  - Decision (owner, 2026-12-18): a wrong selection cancels one correct selection, floor at 0.
  - Evidence: RED observed (module missing), then `npm test` 22 passed; `tsc --noEmit` passes.
  - Files: `src/scoring/scoring.ts`, `tests/scoring.test.ts`. Commit: `13bb7ae` (T0 skeleton: `e8b9b83`).
- [ ] T2 Data model: quiz, question snapshot, attempt, answers, final score. Attempt is immutable
  once answered; reload returns the same attempt.
- [ ] T3 Quiz generation: fetch Markdown, LLM call with timeout, Zod validation, grounding check
  (each question quotes the rule and the quote must exist in the source), retry and fallback.
- [ ] T4 REST API: create quiz/attempt, get questions, submit answers, get result.
- [ ] T5 Most-missed questions endpoint for operations.
- [ ] T6 README: HOW TO RUN, ASSUMPTIONS, NOT BUILT, AI LOG, TIME SPENT, plus the five decisions.

## Out of scope (to be declared in NOT BUILT)

Web UI, LLM observability, multiple generation strategies, deployment, Postgres.

## Stretch (only if time remains)

A retake never repeats a question the guest already answered correctly.

## Open decisions (owner decides, one line each in the README)

1. What happens with a question the house rules do not support.
2. What "passed" means and who at the front desk sees the result.
3. Whether a guest can retake, and what a retake does to the stored attempt.
4. What is immutable once a guest has answered.
5. What the front desk does with the most-missed list.
6. Multi-answer scoring: whether selecting a wrong option subtracts.

## Next step

T2 data model (explain first, then write).
