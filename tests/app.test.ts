import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { GenerationUnavailableError, type GeneratedQuiz } from "../src/generation/generate-quiz.js";
import { HouseRulesUnavailableError, type HouseRules } from "../src/generation/house-rules.js";
import type { NewQuestion } from "../src/quizzes/repository.js";
import { createTestDb } from "./helpers/test-db.js";

const rulesUrl = "https://rules.test/rules.md";

/** Response bodies are checked field by field, so a loose type is enough here. */
type Json = Record<string, any>;

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
  // Unexpected errors and 503s are logged by the app; keep the test output clean.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

/**
 * Q1: one correct option (a). Q2: two correct options (a, b). Q3: one correct option (b).
 * Weights are 1.0, 1.1 and 1.21.
 */
const threeQuestions: NewQuestion[] = [
  {
    prompt: "When do quiet hours start?",
    options: [
      { id: "a", text: "10 pm" },
      { id: "b", text: "midnight" },
    ],
    correctOptionIds: ["a"],
    ruleQuote: "Quiet hours start at 10 pm.",
  },
  {
    prompt: "Which pets are welcome?",
    options: [
      { id: "a", text: "Cats" },
      { id: "b", text: "Dogs" },
      { id: "c", text: "Snakes" },
    ],
    correctOptionIds: ["a", "b"],
    ruleQuote: "Cats and dogs are welcome.",
  },
  {
    prompt: "Where is parking?",
    options: [
      { id: "a", text: "Level 1" },
      { id: "b", text: "Level B1" },
    ],
    correctOptionIds: ["b"],
    ruleQuote: "Parking is on level B1.",
  },
];

/** One question with four correct options: selecting 3 of them scores exactly 3.0. */
const allCorrectQuestion: NewQuestion[] = [
  {
    prompt: "Which are allowed on the roof?",
    options: [
      { id: "a", text: "Chairs" },
      { id: "b", text: "Plants" },
      { id: "c", text: "Grills" },
      { id: "d", text: "Parties" },
    ],
    correctOptionIds: ["a", "b", "c", "d"],
    ruleQuote: "Everything on this list is allowed on the roof.",
  },
];

/** The outside world is faked: the rules hash and the generator can be controlled per test. */
function setup(options: { questions?: NewQuestion[]; passThreshold?: number; minAnswers?: number } = {}) {
  const world = {
    hash: "hash-1",
    markdown: "rules",
    rulesDown: false,
    generations: 0,
    generationError: undefined as Error | undefined,
  };

  function makeApp(overrides: { passThreshold?: number } = {}) {
    return createApp({
      db,
      houseRulesUrl: rulesUrl,
      passThreshold: overrides.passThreshold ?? options.passThreshold ?? 3,
      mostMissedMinAnswers: options.minAnswers ?? 3,
      today: () => "2026-06-15",
      fetchRules: async (): Promise<HouseRules> => {
        if (world.rulesDown) throw new HouseRulesUnavailableError("Could not download the house rules");
        return { sourceUrl: rulesUrl, markdown: world.markdown, sourceHash: world.hash };
      },
      generate: async (rules: HouseRules): Promise<GeneratedQuiz> => {
        world.generations += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (world.generationError) throw world.generationError;
        return {
          sourceUrl: rules.sourceUrl,
          sourceHash: rules.sourceHash,
          provider: "fake",
          dropped: 0,
          questions: options.questions ?? threeQuestions,
        };
      },
    });
  }

  return { world, app: makeApp(), makeApp };
}

type App = ReturnType<typeof setup>["app"];

function post(app: App, path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function startAttempt(app: App, guestId = "guest-1"): Promise<Json> {
  const response = await post(app, "/attempts", { guestId });
  expect(response.status).toBe(201);
  return (await response.json()) as Json;
}

/** Answers every question of a started attempt; `picks` are the selected option ids per question. */
function submit(app: App, started: Json, picks: string[][]) {
  return post(app, `/attempts/${started.attemptId}/answers`, {
    answers: started.questions.map((question: Json, index: number) => ({
      questionId: question.id,
      selectedOptionIds: picks[index],
    })),
  });
}

describe("health and unknown routes", () => {
  it("answers GET /health", async () => {
    const { app } = setup();
    const response = await app.request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("answers an unknown route with a JSON 404", async () => {
    const { app } = setup();
    const response = await app.request("/nope");

    expect(response.status).toBe(404);
    expect((await response.json() as Json).error.code).toBe("not_found");
  });
});

describe("full attempt flow", () => {
  it("creates, reloads, submits, reads the result and rejects a second submit", async () => {
    const { app } = setup();

    const started = await startAttempt(app);
    expect(started.submitted).toBe(false);
    expect(started.guestId).toBe("guest-1");
    expect(started.questions).toHaveLength(3);
    expect(started.questions.map((q: Json) => q.selectionType)).toEqual(["single", "multiple", "single"]);
    expect(started.questions[0].options).toEqual([
      { id: "a", text: "10 pm" },
      { id: "b", text: "midnight" },
    ]);

    const reloaded = (await (await app.request(`/attempts/${started.attemptId}`)).json()) as Json;
    expect(reloaded).toEqual(started);

    const submitted = await submit(app, started, [["a"], ["a", "b"], ["b"]]);
    expect(submitted.status).toBe(200);
    const result = (await submitted.json()) as Json;
    expect(result.finalScore).toBeCloseTo(4, 10);
    expect(result.passed).toBe(true);

    const afterSubmit = (await (await app.request(`/attempts/${started.attemptId}`)).json()) as Json;
    expect(afterSubmit.submitted).toBe(true);
    expect(afterSubmit.result).toEqual(result);
    expect(afterSubmit.questions).toEqual(started.questions);

    const second = await submit(app, started, [["b"], ["c"], ["a"]]);
    expect(second.status).toBe(409);
    expect((await second.json() as Json).error.code).toBe("already_submitted");

    const afterSecond = (await (await app.request(`/attempts/${started.attemptId}`)).json()) as Json;
    expect(afterSecond.result).toEqual(result);
  });
});

describe("answers never leak before submit", () => {
  it("hides correct options and rule quotes in the create and reload responses", async () => {
    const { app } = setup();

    const created = await post(app, "/attempts", { guestId: "guest-1" });
    const createdText = await created.text();
    const attemptId = (JSON.parse(createdText) as Json).attemptId;
    const reloadedText = await (await app.request(`/attempts/${attemptId}`)).text();

    for (const text of [createdText, reloadedText]) {
      expect(text).not.toContain("correctOptionIds");
      expect(text).not.toContain("ruleQuote");
      expect(text).not.toContain("Quiet hours start at 10 pm.");
      expect(text).not.toContain("Cats and dogs are welcome.");
      expect(text).not.toContain("Parking is on level B1.");
    }
  });
});

describe("scoring and the pass flag", () => {
  it("returns per-question detail for a mixed result, in quiz order", async () => {
    const { app } = setup();
    const started = await startAttempt(app);

    // Q1 right = 4, Q2 one of two correct = 2, Q3 wrong = 0.
    const response = await submit(app, started, [["a"], ["a"], ["a"]]);
    const result = (await response.json()) as Json;

    expect(result.maxScore).toBe(4);
    expect(result.finalScore).toBeCloseTo((4 * 1 + 2 * 1.1 + 0 * 1.21) / 3.31, 10);
    expect(result.passed).toBe(false);
    expect(typeof result.submittedAt).toBe("string");
    expect(result.questions.map((q: Json) => [q.score, q.correct])).toEqual([
      [4, true],
      [2, false],
      [0, false],
    ]);
    expect(result.questions[1]).toMatchObject({
      questionId: started.questions[1].id,
      prompt: "Which pets are welcome?",
      selectedOptionIds: ["a"],
      correctOptionIds: ["a", "b"],
      ruleQuote: "Cats and dogs are welcome.",
    });
  });

  it("passes at exactly 3.0 and fails below it", async () => {
    const { app } = setup({ questions: allCorrectQuestion });

    const exact = await submit(app, await startAttempt(app, "guest-a"), [["a", "b", "c"]]);
    const below = await submit(app, await startAttempt(app, "guest-b"), [["a", "b"]]);

    const exactResult = (await exact.json()) as Json;
    expect(exactResult.finalScore).toBe(3);
    expect(exactResult.passed).toBe(true);
    expect(((await below.json()) as Json).passed).toBe(false);
  });

  it("keeps the stored pass flag when the app is recreated with another threshold", async () => {
    const { app, makeApp } = setup({ questions: allCorrectQuestion });
    const started = await startAttempt(app);
    await submit(app, started, [["a", "b", "c"]]);

    const strictApp = makeApp({ passThreshold: 4 });
    const reloaded = (await (await strictApp.request(`/attempts/${started.attemptId}`)).json()) as Json;

    expect(reloaded.result.passed).toBe(true);
  });
});

describe("validation errors", () => {
  it("rejects a missing, empty or too long guestId", async () => {
    const { app } = setup();

    for (const body of [{}, { guestId: "" }, { guestId: "   " }, { guestId: "x".repeat(101) }, { guestId: 5 }]) {
      const response = await post(app, "/attempts", body);
      expect(response.status).toBe(400);
      expect(((await response.json()) as Json).error.code).toBe("invalid_request");
    }
  });

  it("trims the guestId", async () => {
    const { app } = setup();

    expect((await startAttempt(app, "  guest-1  ")).guestId).toBe("guest-1");
  });

  it("rejects malformed JSON", async () => {
    const { app } = setup();

    const response = await post(app, "/attempts", "{not json");

    expect(response.status).toBe(400);
    expect(((await response.json()) as Json).error.code).toBe("invalid_request");
  });

  it("rejects an oversized selection or answer list", async () => {
    const { app } = setup();
    const started = await startAttempt(app);
    const path = `/attempts/${started.attemptId}/answers`;
    const first = started.questions[0].id;

    const tooManyOptions = { answers: [{ questionId: first, selectedOptionIds: new Array(21).fill("a") }] };
    const tooManyAnswers = {
      answers: Array.from({ length: 101 }, (_, i) => ({ questionId: `q${i}`, selectedOptionIds: [] })),
    };

    for (const body of [tooManyOptions, tooManyAnswers]) {
      const response = await post(app, path, JSON.stringify(body));
      expect(response.status).toBe(400);
      expect(((await response.json()) as Json).error.code).toBe("invalid_request");
    }
  });

  it("rejects a bad answers body, a duplicate question, and foreign question or option ids", async () => {
    const { app } = setup();
    const started = await startAttempt(app);
    const path = `/attempts/${started.attemptId}/answers`;
    const first = started.questions[0].id;

    const bodies = [
      {},
      { answers: "a" },
      { answers: [{ questionId: first }] },
      { answers: [{ questionId: first, selectedOptionIds: ["a"] }, { questionId: first, selectedOptionIds: ["b"] }] },
      { answers: [{ questionId: "not-a-question", selectedOptionIds: ["a"] }] },
      { answers: [{ questionId: first, selectedOptionIds: ["zzz"] }] },
    ];
    for (const body of bodies) {
      const response = await post(app, path, body);
      expect(response.status).toBe(400);
    }

    // None of the rejected submits locked the attempt.
    const reloaded = (await (await app.request(`/attempts/${started.attemptId}`)).json()) as Json;
    expect(reloaded.submitted).toBe(false);
  });
});

describe("dates of the stay", () => {
  it("accepts a stay, echoes its dates and keeps them on reload", async () => {
    const { app } = setup();

    const response = await post(app, "/attempts", { guestId: "guest-1", checkIn: "2026-03-01", checkOut: "2026-03-05" });

    expect(response.status).toBe(201);
    const started = (await response.json()) as Json;
    expect(started.checkIn).toBe("2026-03-01");
    expect(started.checkOut).toBe("2026-03-05");
    const reloaded = (await (await app.request(`/attempts/${started.attemptId}`)).json()) as Json;
    expect(reloaded.checkIn).toBe("2026-03-01");
    expect(reloaded.checkOut).toBe("2026-03-05");
  });

  it("returns null dates when the guest sends none", async () => {
    const { app } = setup();

    const started = await startAttempt(app);

    expect(started.checkIn).toBeNull();
    expect(started.checkOut).toBeNull();
  });

  it("accepts a same-day stay and a stay across a leap day", async () => {
    const { app } = setup();

    for (const stay of [
      { checkIn: "2026-03-01", checkOut: "2026-03-01" },
      { checkIn: "2028-02-28", checkOut: "2028-02-29" },
    ]) {
      expect((await post(app, "/attempts", { guestId: "guest-1", ...stay })).status).toBe(201);
    }
  });

  it("rejects a stay with only one date, a malformed date, an impossible date or a check-out before the check-in", async () => {
    const { app } = setup();

    const bodies = [
      { checkIn: "2026-03-01" },
      { checkOut: "2026-03-05" },
      { checkIn: "2026-1-5", checkOut: "2026-03-05" },
      { checkIn: "2026-03-01", checkOut: "March 5" },
      { checkIn: "2026-03-01T10:00:00Z", checkOut: "2026-03-05" },
      { checkIn: 20260301, checkOut: "2026-03-05" },
      { checkIn: "2026-02-30", checkOut: "2026-03-05" },
      { checkIn: "2026-03-01", checkOut: "2026-04-31" },
      { checkIn: "2026-03-05", checkOut: "2026-03-01" },
    ];
    for (const body of bodies) {
      const response = await post(app, "/attempts", { guestId: "guest-1", ...body });
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(((await response.json()) as Json).error.code).toBe("invalid_request");
    }
  });
});

describe("not found", () => {
  it("returns 404 for an unknown attempt and an unknown guest", async () => {
    const { app } = setup();

    expect((await app.request("/attempts/missing")).status).toBe(404);
    expect((await post(app, "/attempts/missing/answers", { answers: [] })).status).toBe(404);
    expect((await app.request("/guests/nobody/result")).status).toBe(404);
  });

  it("returns 404 for a guest who started but never submitted", async () => {
    const { app } = setup();
    await startAttempt(app);

    expect((await app.request("/guests/guest-1/result")).status).toBe(404);
  });
});

describe("the shared quiz", () => {
  it("gives every guest the same quiz and generates it once", async () => {
    const { app, world } = setup();

    const first = await startAttempt(app, "guest-1");
    const second = await startAttempt(app, "guest-2");

    expect(second.quizId).toBe(first.quizId);
    expect(second.questions).toEqual(first.questions);
    expect(second.attemptId).not.toBe(first.attemptId);
    expect(world.generations).toBe(1);
  });

  it("creates a new quiz when the house rules change", async () => {
    const { app, world } = setup();
    const before = await startAttempt(app);

    world.hash = "hash-2";
    const after = await startAttempt(app);

    expect(after.quizId).not.toBe(before.quizId);
    expect(world.generations).toBe(2);
  });

  it("triggers one generation for two concurrent first requests", async () => {
    const { app, world } = setup();

    const [a, b] = await Promise.all([
      post(app, "/attempts", { guestId: "guest-1" }),
      post(app, "/attempts", { guestId: "guest-2" }),
    ]);

    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(((await a.json()) as Json).quizId).toBe(((await b.json()) as Json).quizId);
    expect(world.generations).toBe(1);
  });

  it("still serves the stored quiz when the rules cannot be downloaded", async () => {
    const { app, world } = setup();
    const before = await startAttempt(app);

    world.rulesDown = true;
    const after = await startAttempt(app, "guest-2");

    expect(after.quizId).toBe(before.quizId);
  });
});

describe("outside failures", () => {
  it("returns 503 when the rules cannot be downloaded and there is no stored quiz", async () => {
    const { app, world } = setup();
    world.rulesDown = true;

    const response = await post(app, "/attempts", { guestId: "guest-1" });

    expect(response.status).toBe(503);
    expect(((await response.json()) as Json).error.code).toBe("unavailable");
  });

  it("returns 503 without provider details when generation fails", async () => {
    const { app, world } = setup();
    world.generationError = new GenerationUnavailableError(["groq: HTTP 429", "openrouter: timeout"]);

    const response = await post(app, "/attempts", { guestId: "guest-1" });
    const text = await response.text();

    expect(response.status).toBe(503);
    expect(text).not.toContain("groq");
    expect(text).not.toContain("openrouter");
    expect(text).toContain("unavailable");
  });

  it("returns a generic 500 without a stack trace for an unexpected error", async () => {
    const { app, world } = setup();
    world.generationError = new Error("secret internal detail");

    const response = await post(app, "/attempts", { guestId: "guest-1" });
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain("secret internal detail");
    expect(text).not.toContain(" at ");
    expect((JSON.parse(text) as Json).error.code).toBe("internal_error");
  });
});

describe("retakes and the guest result", () => {
  it("creates a new attempt on retake and shows the latest result with the attempt count", async () => {
    const { app } = setup();
    const first = await startAttempt(app);
    await submit(app, first, [["b"], ["c"], ["a"]]);
    const retake = await startAttempt(app);
    await submit(app, retake, [["a"], ["a", "b"], ["b"]]);

    expect(retake.attemptId).not.toBe(first.attemptId);
    expect(retake.questions).toEqual(first.questions);

    const response = await app.request("/guests/guest-1/result");
    const body = (await response.json()) as Json;

    expect(response.status).toBe(200);
    expect(body.attemptId).toBe(retake.attemptId);
    expect(body.attemptCount).toBe(2);
    expect(body.passed).toBe(true);
    expect(body.questions).toHaveLength(3);

    // The first attempt is untouched.
    const firstAfter = (await (await app.request(`/attempts/${first.attemptId}`)).json()) as Json;
    expect(firstAfter.result.passed).toBe(false);
  });
});

describe("GET /reports/most-missed", () => {
  it("returns an empty report before any quiz exists, without generating one", async () => {
    const { app, world } = setup();

    const response = await app.request("/reports/most-missed");
    const body = (await response.json()) as Json;

    expect(response.status).toBe(200);
    expect(body).toEqual({ quizId: null, sourceUrl: rulesUrl, guestsCounted: 0, minAnswers: 3, questions: [] });
    expect(world.generations).toBe(0);
  });

  it("ranks questions by miss rate using each guest's first attempt only", async () => {
    const { app } = setup({ minAnswers: 2 });
    // Q2 is missed by both guests on their first attempt, Q3 by one, Q1 by none.
    await submit(app, await startAttempt(app, "g1"), [["a"], ["a"], ["b"]]);
    await submit(app, await startAttempt(app, "g2"), [["a"], ["c"], ["a"]]);
    // A perfect retake must not change the report.
    await submit(app, await startAttempt(app, "g2"), [["a"], ["a", "b"], ["b"]]);

    const response = await app.request("/reports/most-missed");
    const body = (await response.json()) as Json;

    expect(body.guestsCounted).toBe(2);
    expect(body.minAnswers).toBe(2);
    expect(body.questions.map((q: Json) => [q.prompt, q.answers, q.missed, q.missRate])).toEqual([
      ["Which pets are welcome?", 2, 2, 1],
      ["Where is parking?", 2, 1, 0.5],
      ["When do quiet hours start?", 2, 0, 0],
    ]);
    expect(body.questions[0].ruleQuote).toBe("Cats and dogs are welcome.");
  });
});

describe("rule updates", () => {
  const v1 = "## Parking\n- Parking costs $18 per day.\n";
  const v2 = "## Parking\n- Parking costs $22 per day.\n";

  async function startWithStay(app: App, guestId: string) {
    const response = await post(app, "/attempts", { guestId, checkIn: "2026-06-01", checkOut: "2026-07-01" });
    expect(response.status).toBe(201);
  }

  it("refreshes the rules and lists the update for the guest, most recent first", async () => {
    const { app, world } = setup();
    world.markdown = v1;
    await startWithStay(app, "ana");

    world.hash = "hash-2";
    world.markdown = v2;
    const refreshed = await post(app, "/rules/refresh", "");
    const refreshBody = (await refreshed.json()) as Json;

    expect(refreshed.status).toBe(200);
    expect(refreshBody.updatesCreated).toBe(1);

    const response = await app.request("/guests/ana/updates");
    const body = (await response.json()) as Json;

    expect(response.status).toBe(200);
    expect(body.guestId).toBe("ana");
    expect(body.updates).toHaveLength(1);
    expect(body.updates[0]).toMatchObject({
      quizId: refreshBody.quizId,
      changes: [{ section: "Parking", removed: ["Parking costs $18 per day."], added: ["Parking costs $22 per day."] }],
    });
    expect(body.updates[0].fromQuizId).toEqual(expect.any(String));
    expect(new Date(body.updates[0].createdAt).toISOString()).toBe(body.updates[0].createdAt);
    expect(body.updates[0].updateId).toEqual(expect.any(String));
  });

  it("returns an empty list, not a 404, for a guest without updates", async () => {
    const { app } = setup();

    const response = await app.request("/guests/nobody/updates");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ guestId: "nobody", updates: [] });
  });

  it("creates nothing when the rules did not change", async () => {
    const { app } = setup();
    await startWithStay(app, "ana");

    const body = (await (await post(app, "/rules/refresh", "")).json()) as Json;

    expect(body.updatesCreated).toBe(0);
  });

  it("returns 503 on refresh when the quiz cannot be generated", async () => {
    const { app, world } = setup();
    world.generationError = new GenerationUnavailableError(["groq: HTTP 429"]);

    const response = await post(app, "/rules/refresh", "");

    expect(response.status).toBe(503);
    expect(((await response.json()) as Json).error.code).toBe("unavailable");
  });

  it("returns 503 on refresh when the rules cannot be downloaded and there is no stored quiz", async () => {
    const { app, world } = setup();
    world.rulesDown = true;

    expect((await post(app, "/rules/refresh", "")).status).toBe(503);
  });
});
