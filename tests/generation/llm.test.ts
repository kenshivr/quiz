import { describe, expect, it } from "vitest";
import { callChatCompletion } from "../../src/generation/llm.js";

const provider = { name: "groq", baseUrl: "https://llm.test/v1", apiKey: "secret-key-123", model: "m1" };

describe("callChatCompletion", () => {
  it("posts an OpenAI-style JSON-mode request and returns the message content", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchFake = async (url: string | URL, init?: RequestInit) => {
      seen = { url: String(url), init: init! };
      return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
    };

    const content = await callChatCompletion(provider, "hello", { fetch: fetchFake, timeoutMs: 1000 });

    expect(content).toBe('{"ok":true}');
    expect(seen?.url).toBe("https://llm.test/v1/chat/completions");
    expect((seen?.init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key-123");
    const body = JSON.parse(String(seen?.init.body));
    expect(body.model).toBe("m1");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.temperature).toBeLessThanOrEqual(0.3);
    expect(body.messages.at(-1)).toEqual({ role: "user", content: "hello" });
  });

  it("throws on an HTTP error without leaking the api key", async () => {
    const fetchFake = async () => new Response("denied for secret-key-123", { status: 401 });
    const error = await callChatCompletion(provider, "x", { fetch: fetchFake, timeoutMs: 1000 }).catch((e) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain("401");
    expect(error.message).not.toContain("secret-key-123");
  });

  it("throws when the response has no content", async () => {
    const fetchFake = async () => Response.json({ choices: [] });
    await expect(callChatCompletion(provider, "x", { fetch: fetchFake, timeoutMs: 1000 })).rejects.toThrow();
  });

  it("throws on timeout", async () => {
    const hangs = (_input: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    await expect(callChatCompletion(provider, "x", { fetch: hangs, timeoutMs: 20 })).rejects.toThrow();
  });
});
