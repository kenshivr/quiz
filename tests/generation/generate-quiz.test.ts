import { describe, expect, it } from "vitest";
import {
  GenerationUnavailableError,
  generateQuiz,
  generateQuizFromRules,
  type GenerationConfig,
} from "../../src/generation/generate-quiz.js";
import { HouseRulesUnavailableError } from "../../src/generation/house-rules.js";

const rulesUrl = "https://rules.test/rules.md";
const groqUrl = "https://groq.test/v1/chat/completions";
const openRouterUrl = "https://openrouter.test/v1/chat/completions";

const rules = [
  "# Test Building",
  "- Quiet hours are **10:00 PM to 8:00 AM** every day.",
  "- Check-in opens at 4:00 PM and check-out is at 11:00 AM.",
  "- Late check-out costs $40 per hour.",
  "- The garage has 8 parking spots on level B1.",
  "- Parking in the garage costs $18 per night.",
  "- Smoking is not allowed anywhere in the building.",
  "- The cleaning fee for smoking is $300.",
  "- Parties are not allowed in any unit or on the roof.",
].join("\n");

const quotes = [
  "Quiet hours are 10:00 PM to 8:00 AM every day",
  "Check-in opens at 4:00 PM and check-out is at 11:00 AM",
  "Late check-out costs $40 per hour",
  "The garage has 8 parking spots on level B1",
  "Parking in the garage costs $18 per night",
  "Smoking is not allowed anywhere in the building",
  "The cleaning fee for smoking is $300",
  "Parties are not allowed in any unit or on the roof",
];

function question(ruleQuote: string, index: number) {
  return {
    prompt: `Question ${index}?`,
    options: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
      { id: "c", text: "C" },
      { id: "d", text: "D" },
    ],
    correctOptionIds: index % 4 === 0 ? ["a", "b"] : ["a"],
    ruleQuote,
  };
}

function payload(count = 8) {
  return { questions: quotes.slice(0, count).map((quote, index) => question(quote, index)) };
}

function llmResponse(content: unknown) {
  const text = typeof content === "string" ? content : JSON.stringify(content);
  return Response.json({ choices: [{ message: { content: text } }] });
}

const config: GenerationConfig = {
  houseRulesUrl: rulesUrl,
  questionCount: 8,
  timeoutMs: 1000,
  groq: { name: "groq", baseUrl: "https://groq.test/v1", apiKey: "groq-secret", model: "g" },
  openrouter: { name: "openrouter", baseUrl: "https://openrouter.test/v1", apiKey: "or-secret", model: "o" },
};

/** Fake fetch: serves the rules, then pops one scripted reply per LLM call. */
function fakeFetch(replies: Array<Response | Error>) {
  const calls: string[] = [];
  const fetchFake = async (input: string | URL, _init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url === rulesUrl) return new Response(rules);
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected extra LLM call");
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { fetch: fetchFake, calls };
}

describe("generateQuiz", () => {
  it("generateQuizFromRules uses the rules it is given and never downloads them", async () => {
    const { fetch, calls } = fakeFetch([llmResponse(payload())]);
    const given = { sourceUrl: rulesUrl, markdown: rules, sourceHash: "h".repeat(64) };

    const result = await generateQuizFromRules(config, given, { fetch });

    expect(result.sourceHash).toBe("h".repeat(64));
    expect(result.questions).toHaveLength(8);
    expect(calls).toEqual([groqUrl]);
  });

  it("returns questions shaped for createQuiz, with the source hash and provider", async () => {
    const { fetch, calls } = fakeFetch([llmResponse(payload())]);
    // A random source that always returns just under 1 leaves the option order untouched.
    const result = await generateQuiz(config, { fetch, random: () => 0.999 });

    expect(result.sourceUrl).toBe(rulesUrl);
    expect(result.sourceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.provider).toBe("groq");
    expect(result.dropped).toBe(0);
    expect(result.questions).toHaveLength(8);
    expect(result.questions[0]).toEqual(question(quotes[0]!, 0));
    expect(calls).toEqual([rulesUrl, groqUrl]);
  });

  it("drops a question whose quote is not in the rules", async () => {
    const data = payload();
    data.questions[2]!.ruleQuote = "Pets may sleep on the roof terrace every night";
    const { fetch } = fakeFetch([llmResponse(data)]);
    const result = await generateQuiz(config, { fetch });

    expect(result.questions).toHaveLength(7);
    expect(result.dropped).toBe(1);
    expect(result.questions.map((q) => q.prompt)).not.toContain("Question 2?");
  });

  it("drops a single malformed question inside a valid payload", async () => {
    const data = payload();
    data.questions[1]!.correctOptionIds = [];
    const { fetch } = fakeFetch([llmResponse(data)]);
    const result = await generateQuiz(config, { fetch });

    expect(result.questions).toHaveLength(7);
    expect(result.dropped).toBe(1);
  });

  it("fails the attempt when fewer than 5 grounded questions survive", async () => {
    const data = payload();
    for (const q of data.questions.slice(0, 4)) q.ruleQuote = "This sentence is nowhere in the rules";
    const { fetch, calls } = fakeFetch([llmResponse(data), llmResponse(data), llmResponse(data)]);

    await expect(generateQuiz(config, { fetch })).rejects.toBeInstanceOf(GenerationUnavailableError);
    expect(calls).toEqual([rulesUrl, groqUrl, groqUrl, openRouterUrl]);
  });

  it.each([
    ["invalid JSON", "this is not json"],
    ["a payload without questions", { items: [] }],
    ["questions without a correct option", { questions: payload().questions.map((q) => ({ ...q, correctOptionIds: [] })) }],
    [
      "correct ids that are not options",
      { questions: payload().questions.map((q) => ({ ...q, correctOptionIds: ["z"] })) },
    ],
    [
      "duplicate option ids",
      {
        questions: payload().questions.map((q) => ({
          ...q,
          options: q.options.map((o) => ({ ...o, id: "a" })),
        })),
      },
    ],
  ])("counts %s as a failed attempt", async (_name, bad) => {
    const { fetch, calls } = fakeFetch([llmResponse(bad), llmResponse(payload())]);
    const result = await generateQuiz(config, { fetch });

    expect(result.provider).toBe("groq");
    expect(calls).toEqual([rulesUrl, groqUrl, groqUrl]);
  });

  it("retries Groq once after a failure", async () => {
    const { fetch, calls } = fakeFetch([new Response("boom", { status: 500 }), llmResponse(payload())]);
    const result = await generateQuiz(config, { fetch });

    expect(result.provider).toBe("groq");
    expect(calls).toEqual([rulesUrl, groqUrl, groqUrl]);
  });

  it("falls back to OpenRouter after Groq fails twice", async () => {
    const { fetch, calls } = fakeFetch([
      new Response("boom", { status: 500 }),
      new Response("boom", { status: 500 }),
      llmResponse(payload()),
    ]);
    const result = await generateQuiz(config, { fetch });

    expect(result.provider).toBe("openrouter");
    expect(calls).toEqual([rulesUrl, groqUrl, groqUrl, openRouterUrl]);
  });

  it("throws GenerationUnavailableError when every attempt fails, without leaking keys", async () => {
    const { fetch, calls } = fakeFetch([
      new Response("groq-secret", { status: 500 }),
      new Response("groq-secret", { status: 500 }),
      new Response("or-secret", { status: 500 }),
    ]);
    const error = await generateQuiz(config, { fetch }).catch((e) => e);

    expect(error).toBeInstanceOf(GenerationUnavailableError);
    expect(error.message).not.toContain("groq-secret");
    expect(error.message).not.toContain("or-secret");
    expect(calls).toEqual([rulesUrl, groqUrl, groqUrl, openRouterUrl]);
  });

  it("treats a timeout as a failed attempt", async () => {
    const timeoutFetch = async (input: string | URL, init?: RequestInit) => {
      if (String(input) === rulesUrl) return new Response(rules);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    };

    await expect(generateQuiz({ ...config, timeoutMs: 20 }, { fetch: timeoutFetch })).rejects.toBeInstanceOf(
      GenerationUnavailableError,
    );
  });

  it("skips a provider with no api key", async () => {
    const { fetch, calls } = fakeFetch([llmResponse(payload())]);
    const result = await generateQuiz({ ...config, groq: undefined }, { fetch });

    expect(result.provider).toBe("openrouter");
    expect(calls).toEqual([rulesUrl, openRouterUrl]);
  });

  it("throws GenerationUnavailableError when no provider has a key", async () => {
    const { fetch } = fakeFetch([]);
    await expect(generateQuiz({ ...config, groq: undefined, openrouter: undefined }, { fetch })).rejects.toBeInstanceOf(
      GenerationUnavailableError,
    );
  });

  it("throws HouseRulesUnavailableError when the rules cannot be fetched", async () => {
    const fetchFake = async () => new Response("gone", { status: 404 });
    await expect(generateQuiz(config, { fetch: fetchFake })).rejects.toBeInstanceOf(HouseRulesUnavailableError);
  });
});

describe("generateQuiz answer positions", () => {
  it("does not keep the correct answer on the letter the model chose", async () => {
    // The model put the correct answer of every single-answer question on "a".
    const { fetch } = fakeFetch([llmResponse(payload())]);
    const quiz = await generateQuiz(config, { fetch, random: () => 0 });

    const single = quiz.questions[1]!;
    expect(single.correctOptionIds).toEqual(["d"]);
    expect(single.options.find((option) => option.id === "d")!.text).toBe("A");
    expect(single.options.map((option) => option.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("generateQuiz output limits", () => {
  it("never returns more questions than requested", async () => {
    const { fetch } = fakeFetch([llmResponse(payload(8))]);
    const quiz = await generateQuiz({ ...config, questionCount: 5 }, { fetch });

    expect(quiz.questions.map((q) => q.prompt)).toEqual([
      "Question 0?",
      "Question 1?",
      "Question 2?",
      "Question 3?",
      "Question 4?",
    ]);
  });

  it("drops a question the model repeated", async () => {
    const repeated = payload(8);
    repeated.questions.push({ ...repeated.questions[0]!, prompt: "  question 0?" });
    const { fetch } = fakeFetch([llmResponse(repeated)]);
    const quiz = await generateQuiz({ ...config, questionCount: 9 }, { fetch });

    expect(quiz.questions).toHaveLength(8);
    expect(quiz.dropped).toBe(1);
  });
});
