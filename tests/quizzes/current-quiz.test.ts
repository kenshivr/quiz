import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GenerationUnavailableError, type GeneratedQuiz } from "../../src/generation/generate-quiz.js";
import { HouseRulesUnavailableError, type HouseRules } from "../../src/generation/house-rules.js";
import { getOrCreateCurrentQuiz } from "../../src/quizzes/current-quiz.js";
import { createTestDb } from "../helpers/test-db.js";

const url = "https://rules.test/rules.md";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});
afterEach(() => cleanup());

function rulesWithHash(sourceHash: string): HouseRules {
  return { sourceUrl: url, markdown: "rules", sourceHash };
}

function generated(sourceHash: string): GeneratedQuiz {
  return {
    sourceUrl: url,
    sourceHash,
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
}

/** Fake dependencies: the rules hash can change between calls; generation is counted. */
function fakeDeps(options: { hash?: () => string; delayMs?: number } = {}) {
  const state = { generations: 0 };
  const hash = options.hash ?? (() => "h1");
  return {
    state,
    deps: {
      houseRulesUrl: url,
      fetchRules: async () => rulesWithHash(hash()),
      generate: async (rules: HouseRules) => {
        state.generations += 1;
        if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
        return generated(rules.sourceHash);
      },
    },
  };
}

describe("getOrCreateCurrentQuiz", () => {
  it("generates and stores a quiz the first time, then reuses it", async () => {
    const { deps, state } = fakeDeps();

    const first = await getOrCreateCurrentQuiz(db, deps);
    const second = await getOrCreateCurrentQuiz(db, deps);

    expect(second.id).toBe(first.id);
    expect(first.questions).toHaveLength(1);
    expect(state.generations).toBe(1);
  });

  it("stores the parsed rules of the downloaded markdown", async () => {
    const markdown = "# Rules\n\n## Quiet hours\n- Quiet hours start at 10 pm.\n\n## Pets\n- Cats are welcome.\n";
    const { deps } = fakeDeps();

    const quiz = await getOrCreateCurrentQuiz(db, {
      ...deps,
      fetchRules: async () => ({ sourceUrl: url, markdown, sourceHash: "h1" }),
    });

    expect(quiz.rules).toEqual([
      { heading: "Quiet hours", rules: ["Quiet hours start at 10 pm."] },
      { heading: "Pets", rules: ["Cats are welcome."] },
    ]);
  });

  it("creates a new quiz when the rules hash changes", async () => {
    let hash = "h1";
    const { deps, state } = fakeDeps({ hash: () => hash });

    const first = await getOrCreateCurrentQuiz(db, deps);
    hash = "h2";
    const second = await getOrCreateCurrentQuiz(db, deps);

    expect(second.id).not.toBe(first.id);
    expect(second.sourceHash).toBe("h2");
    expect(state.generations).toBe(2);
  });

  it("shares one generation between concurrent first requests", async () => {
    const { deps, state } = fakeDeps({ delayMs: 20 });

    const [a, b, c] = await Promise.all([
      getOrCreateCurrentQuiz(db, deps),
      getOrCreateCurrentQuiz(db, deps),
      getOrCreateCurrentQuiz(db, deps),
    ]);

    expect(state.generations).toBe(1);
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
  });

  it("serves the latest stored quiz when the rules cannot be downloaded", async () => {
    const { deps } = fakeDeps();
    const stored = await getOrCreateCurrentQuiz(db, deps);

    const offline = {
      ...deps,
      fetchRules: async (): Promise<HouseRules> => {
        throw new HouseRulesUnavailableError("offline");
      },
    };

    expect((await getOrCreateCurrentQuiz(db, offline)).id).toBe(stored.id);
  });

  it("fails when the rules cannot be downloaded and there is no stored quiz", async () => {
    const { deps } = fakeDeps();
    const offline = {
      ...deps,
      fetchRules: async (): Promise<HouseRules> => {
        throw new HouseRulesUnavailableError("offline");
      },
    };

    await expect(getOrCreateCurrentQuiz(db, offline)).rejects.toBeInstanceOf(HouseRulesUnavailableError);
  });

  it("propagates a generation failure and allows a later retry", async () => {
    const { deps, state } = fakeDeps();
    let fail = true;
    const flaky = {
      ...deps,
      generate: async (rules: HouseRules) => {
        if (fail) throw new GenerationUnavailableError(["groq: down"]);
        return deps.generate(rules);
      },
    };

    await expect(getOrCreateCurrentQuiz(db, flaky)).rejects.toBeInstanceOf(GenerationUnavailableError);
    fail = false;
    const quiz = await getOrCreateCurrentQuiz(db, flaky);

    expect(quiz.questions).toHaveLength(1);
    expect(state.generations).toBe(1);
  });
});
