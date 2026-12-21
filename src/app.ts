import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import {
  AttemptAlreadySubmittedError,
  AttemptNotFoundError,
  InvalidAnswerError,
  createAttempt,
  getAttempt,
  getLatestSubmittedAttempt,
  submitAttempt,
  type AttemptWithAnswers,
} from "./attempts/repository.js";
import type { Db } from "./db/client.js";
import type { Question } from "./db/schema.js";
import { GenerationUnavailableError } from "./generation/generate-quiz.js";
import { HouseRulesUnavailableError } from "./generation/house-rules.js";
import { getOrCreateCurrentQuiz, type CurrentQuizDeps } from "./quizzes/current-quiz.js";
import { getQuiz, type QuizWithQuestions } from "./quizzes/repository.js";
import { getMostMissed } from "./reports/most-missed.js";
import { MAX_POINTS } from "./scoring/scoring.js";
import { refreshRules, type RefreshDeps } from "./updates/refresh-rules.js";
import { listGuestUpdates } from "./updates/repository.js";

/** Everything the app needs, so tests can pass fakes for the outside world. */
export type AppDeps = RefreshDeps & {
  db: Db;
  passThreshold: number;
  mostMissedMinAnswers: number;
};

/** A request body that is not valid JSON; mapped to HTTP 400. */
class MalformedJsonError extends Error {
  constructor() {
    super("The request body is not valid JSON");
    this.name = "MalformedJsonError";
  }
}

/** A client mistake on a lookup (unknown guest); mapped to HTTP 404. */
class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

// A date on the building's calendar. Zod 4's iso.date() rejects impossible
// days such as 2026-02-30 and any format other than YYYY-MM-DD.
const stayDate = z.iso.date();

const createAttemptBody = z
  .object({
    guestId: z.string().trim().min(1).max(100),
    checkIn: stayDate.optional(),
    checkOut: stayDate.optional(),
  })
  .refine((body) => (body.checkIn === undefined) === (body.checkOut === undefined), {
    message: "checkIn and checkOut must be sent together",
  })
  // YYYY-MM-DD strings compare in date order.
  .refine((body) => body.checkIn === undefined || body.checkOut === undefined || body.checkOut >= body.checkIn, {
    message: "checkOut cannot be before checkIn",
    path: ["checkOut"],
  });

// The limits are far above any real quiz; they only stop a huge payload from
// being accepted and stored.
const submitAnswersBody = z.object({
  answers: z
    .array(z.object({ questionId: z.string().min(1).max(100), selectedOptionIds: z.array(z.string().max(100)).max(20) }))
    .max(100)
    .refine((list) => new Set(list.map((a) => a.questionId)).size === list.length, {
      message: "Each question can be answered only once",
    }),
});

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new MalformedJsonError();
  }
}

/**
 * The questions as a guest may see them before submitting. The correct
 * options and the rule quote are left out; `selectionType` only tells the UI
 * whether to show radio buttons or checkboxes.
 */
function questionsForGuest(quizQuestions: Question[]) {
  return quizQuestions.map((question) => ({
    id: question.id,
    position: question.position,
    prompt: question.prompt,
    options: question.options,
    selectionType: question.correctOptionIds.length > 1 ? "multiple" : "single",
  }));
}

function attemptView(attempt: AttemptWithAnswers, quiz: QuizWithQuestions) {
  return {
    attemptId: attempt.id,
    quizId: attempt.quizId,
    guestId: attempt.guestId,
    checkIn: attempt.checkIn,
    checkOut: attempt.checkOut,
    submitted: attempt.submittedAt !== null,
    questions: questionsForGuest(quiz.questions),
  };
}

/** The stored result of a submitted attempt, in quiz order. Nothing is recomputed. */
function resultView(attempt: AttemptWithAnswers, quizQuestions: Question[]) {
  const answerByQuestion = new Map(attempt.answers.map((answer) => [answer.questionId, answer]));
  return {
    attemptId: attempt.id,
    guestId: attempt.guestId,
    finalScore: attempt.finalScore,
    maxScore: MAX_POINTS,
    passed: attempt.passed,
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    questions: quizQuestions.map((question) => {
      const answer = answerByQuestion.get(question.id)!;
      return {
        questionId: question.id,
        prompt: question.prompt,
        selectedOptionIds: answer.selectedOptionIds,
        correctOptionIds: question.correctOptionIds,
        score: answer.score,
        correct: answer.score === MAX_POINTS,
        ruleQuote: question.ruleQuote,
      };
    }),
  };
}

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

export function createApp(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono();

  app.get("/health", (c) => c.json({ status: "ok" }));

  app.post("/attempts", async (c) => {
    const { guestId, checkIn, checkOut } = createAttemptBody.parse(await readJson(c));
    const quiz = await getOrCreateCurrentQuiz(db, deps);
    const attempt = await createAttempt(db, { quizId: quiz.id, guestId, checkIn, checkOut });
    return c.json(attemptView({ ...attempt, answers: [] }, quiz), 201);
  });

  app.get("/attempts/:id", async (c) => {
    const attemptId = c.req.param("id");
    const attempt = await getAttempt(db, attemptId);
    if (!attempt) throw new AttemptNotFoundError(attemptId);

    const quiz = (await getQuiz(db, attempt.quizId))!;
    const view = attemptView(attempt, quiz);
    if (!attempt.submittedAt) return c.json(view);
    return c.json({ ...view, result: resultView(attempt, quiz.questions) });
  });

  app.post("/attempts/:id/answers", async (c) => {
    const { answers } = submitAnswersBody.parse(await readJson(c));
    const attempt = await submitAttempt(db, c.req.param("id"), answers, deps.passThreshold);

    const quiz = (await getQuiz(db, attempt.quizId))!;
    return c.json(resultView(attempt, quiz.questions));
  });

  app.get("/guests/:guestId/result", async (c) => {
    const guestId = c.req.param("guestId");
    const latest = await getLatestSubmittedAttempt(db, guestId);
    if (!latest) throw new NotFoundError(`Guest ${guestId} has no submitted attempt`);

    const quiz = (await getQuiz(db, latest.attempt.quizId))!;
    return c.json({ ...resultView(latest.attempt, quiz.questions), attemptCount: latest.attemptCount });
  });

  // Reads what is stored; it never downloads the rules or calls an LLM.
  app.get("/reports/most-missed", async (c) => {
    const report = await getMostMissed(db, {
      houseRulesUrl: deps.houseRulesUrl,
      minAnswers: deps.mostMissedMinAnswers,
    });
    return c.json(report);
  });

  // Meant for a scheduler: downloads the rules and records what changed for each guest.
  app.post("/rules/refresh", async (c) => c.json(await refreshRules(db, deps)));

  app.get("/guests/:guestId/updates", async (c) => {
    const guestId = c.req.param("guestId");
    const updates = await listGuestUpdates(db, guestId);
    return c.json({
      guestId,
      updates: updates.map((update) => ({
        updateId: update.id,
        quizId: update.quizId,
        fromQuizId: update.fromQuizId,
        createdAt: update.createdAt.toISOString(),
        changes: update.changes,
      })),
    });
  });

  app.notFound((c) => c.json(errorBody("not_found", "Route not found"), 404));

  app.onError((error, c) => {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const where = issue?.path.join(".") || "body";
      return c.json(errorBody("invalid_request", `${where}: ${issue?.message ?? "invalid value"}`), 400);
    }
    if (error instanceof MalformedJsonError || error instanceof InvalidAnswerError) {
      return c.json(errorBody("invalid_request", error.message), 400);
    }
    if (error instanceof AttemptNotFoundError || error instanceof NotFoundError) {
      return c.json(errorBody("not_found", error.message), 404);
    }
    if (error instanceof AttemptAlreadySubmittedError) {
      return c.json(errorBody("already_submitted", error.message), 409);
    }
    if (error instanceof GenerationUnavailableError) {
      // The failure list names providers; it goes to the log, not to the guest.
      console.error(error.message);
      return c.json(errorBody("unavailable", "The quiz is unavailable right now. Try again later."), 503);
    }
    if (error instanceof HouseRulesUnavailableError) {
      console.error(error.message);
      return c.json(errorBody("unavailable", "The house rules are unavailable right now. Try again later."), 503);
    }

    console.error(error);
    return c.json(errorBody("internal_error", "Something went wrong"), 500);
  });

  return app;
}
