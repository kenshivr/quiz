import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GenerationUnavailableError, type GeneratedQuiz } from "../../src/generation/generate-quiz.js";
import { createAttempt } from "../../src/attempts/repository.js";
import type { HouseRules } from "../../src/generation/house-rules.js";
import { getOrCreateCurrentQuiz } from "../../src/quizzes/current-quiz.js";
import { refreshRules } from "../../src/updates/refresh-rules.js";
import { listGuestUpdates } from "../../src/updates/repository.js";
import { createTestDb } from "../helpers/test-db.js";

const url = "https://rules.test/rules.md";
const today = "2026-06-15";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});
afterEach(() => cleanup());

const quiet = "## Quiet hours\n- Quiet hours start at 10 pm.\n- No parties after midnight.\n";
const parking = "## Parking\n- Parking costs $18 per day.\n";
const base = quiet + parking;

/** The rules the "building" serves; each test moves them through versions. */
function setup() {
  const world = { markdown: base, generationError: undefined as Error | undefined };
  const deps = {
    houseRulesUrl: url,
    today: () => today,
    fetchRules: async (): Promise<HouseRules> => ({ sourceUrl: url, markdown: world.markdown, sourceHash: world.markdown }),
    generate: async (rules: HouseRules): Promise<GeneratedQuiz> => {
      if (world.generationError) throw world.generationError;
      return {
        sourceUrl: rules.sourceUrl,
        sourceHash: rules.sourceHash,
        provider: "fake",
        dropped: 0,
        questions: [
          {
            prompt: "Quiet hours start at?",
            options: [
              { id: "a", text: "10 pm" },
              { id: "b", text: "midnight" },
            ],
            correctOptionIds: ["a"],
            ruleQuote: "Quiet hours start at 10 pm.",
          },
        ],
      };
    },
  };

  /** The guest takes the quiz of whatever version is current now. */
  async function guestTakesQuiz(guestId: string, checkOut: string | null = "2026-07-01") {
    const quiz = await getOrCreateCurrentQuiz(db, deps);
    const dates = checkOut ? { checkIn: "2026-06-01", checkOut } : {};
    await createAttempt(db, { quizId: quiz.id, guestId, ...dates });
    return quiz;
  }

  return { world, deps, guestTakesQuiz };
}

describe("refreshRules", () => {
  it("gives a guest with an unfinished stay one update with the exact changes", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    const v1 = await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    const result = await refreshRules(db, deps);

    expect(result.updatesCreated).toBe(1);
    const updates = await listGuestUpdates(db, "ana");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      guestId: "ana",
      quizId: result.quizId,
      fromQuizId: v1.id,
      changes: [{ section: "Parking", removed: ["Parking costs $18 per day."], added: ["Parking costs $22 per day."] }],
    });
  });

  it("still updates a guest who checks out today", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana", today);

    world.markdown = base.replace("$18", "$22");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(1);
  });

  it("gives nothing to a guest whose stay ended", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana", "2026-06-14");

    world.markdown = base.replace("$18", "$22");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
    expect(await listGuestUpdates(db, "ana")).toEqual([]);
  });

  it("gives nothing to a guest without dates", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana", null);

    world.markdown = base.replace("$18", "$22");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
  });

  it("gives nothing to a guest who already took the new version", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    await guestTakesQuiz("ana");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
  });

  it("does not treat a formatting-only change as an update", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");

    world.markdown = base.toUpperCase().replace(/\n/g, "\n\n").replace("- ", "-   ");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
  });

  it("creates nothing new when it runs twice", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");
    world.markdown = base.replace("$18", "$22");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(1);
    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
    expect(await listGuestUpdates(db, "ana")).toHaveLength(1);
  });

  it("compares with the last version the guest knew when a version was skipped", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    const v1 = await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    await getOrCreateCurrentQuiz(db, deps); // version 2 exists, but no refresh ran
    world.markdown = base.replace("$18", "$25");
    const result = await refreshRules(db, deps);

    const [update] = await listGuestUpdates(db, "ana");
    expect(result.updatesCreated).toBe(1);
    expect(update?.fromQuizId).toBe(v1.id);
    expect(update?.changes).toEqual([
      { section: "Parking", removed: ["Parking costs $18 per day."], added: ["Parking costs $25 per day."] },
    ]);
  });

  it("gives nothing when the rules went back to the version the guest knew", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    await getOrCreateCurrentQuiz(db, deps);
    world.markdown = base;

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
  });

  it("compares with the version of the last update, not with the one in the guest's attempt", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    const v2 = await refreshRules(db, deps);
    world.markdown = base.replace("$18", "$25");
    await refreshRules(db, deps);

    const [latest, first] = await listGuestUpdates(db, "ana");
    expect(first?.quizId).toBe(v2.quizId);
    expect(latest?.fromQuizId).toBe(v2.quizId);
    expect(latest?.changes).toEqual([
      { section: "Parking", removed: ["Parking costs $22 per day."], added: ["Parking costs $25 per day."] },
    ]);
  });

  it("orders by what the guest was told, not by when each version was created", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    const v2 = await refreshRules(db, deps);
    world.markdown = base; // back to version 1, which is older than version 2
    const result = await refreshRules(db, deps);

    const [latest] = await listGuestUpdates(db, "ana");
    expect(result.updatesCreated).toBe(1);
    expect(latest?.fromQuizId).toBe(v2.quizId);
    expect(latest?.changes).toEqual([
      { section: "Parking", removed: ["Parking costs $22 per day."], added: ["Parking costs $18 per day."] },
    ]);
  });

  it("skips a guest whose previous quiz has no stored rules", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    const v1 = await guestTakesQuiz("ana");
    // A quiz created before rules were stored.
    await db.$client.execute({ sql: "UPDATE quizzes SET rules = NULL WHERE id = ?", args: [v1.id] });

    world.markdown = base.replace("$18", "$22");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
  });

  it("rejects and stores nothing when the quiz cannot be generated", async () => {
    const { world, deps, guestTakesQuiz } = setup();
    await guestTakesQuiz("ana");

    world.markdown = base.replace("$18", "$22");
    world.generationError = new GenerationUnavailableError(["down"]);

    await expect(refreshRules(db, deps)).rejects.toBeInstanceOf(GenerationUnavailableError);
    expect(await listGuestUpdates(db, "ana")).toEqual([]);
  });

  it("ignores guests who took a quiz from a different rules URL", async () => {
    const { world, deps } = setup();
    const other = { ...deps, houseRulesUrl: "https://other.test/rules.md" };
    const otherQuiz = await getOrCreateCurrentQuiz(db, {
      ...other,
      fetchRules: async () => ({ sourceUrl: other.houseRulesUrl, markdown: base, sourceHash: "x" }),
    });
    await createAttempt(db, { quizId: otherQuiz.id, guestId: "ana", checkIn: "2026-06-01", checkOut: "2026-07-01" });

    world.markdown = base.replace("$18", "$22");

    expect((await refreshRules(db, deps)).updatesCreated).toBe(0);
  });
});
