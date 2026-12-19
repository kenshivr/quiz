import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HouseRulesUnavailableError, fetchHouseRules } from "../../src/generation/house-rules.js";

const url = "https://example.com/rules.md";

describe("fetchHouseRules", () => {
  it("returns the markdown with its source url and sha256 hash", async () => {
    const fetchFake = async () => new Response("# Rules\nBe nice.");
    const result = await fetchHouseRules(url, { fetch: fetchFake, timeoutMs: 1000 });

    expect(result).toEqual({
      sourceUrl: url,
      markdown: "# Rules\nBe nice.",
      sourceHash: createHash("sha256").update("# Rules\nBe nice.").digest("hex"),
    });
  });

  it("throws when the status is not 200", async () => {
    const fetchFake = async () => new Response("nope", { status: 404 });
    await expect(fetchHouseRules(url, { fetch: fetchFake, timeoutMs: 1000 })).rejects.toBeInstanceOf(
      HouseRulesUnavailableError,
    );
  });

  it("throws when the body is empty", async () => {
    const fetchFake = async () => new Response("  \n ");
    await expect(fetchHouseRules(url, { fetch: fetchFake, timeoutMs: 1000 })).rejects.toBeInstanceOf(
      HouseRulesUnavailableError,
    );
  });

  it("throws when the body cannot be read", async () => {
    const brokenBody = { status: 200, text: async () => Promise.reject(new Error("connection reset")) };
    const fetchFake = async () => brokenBody as unknown as Response;
    await expect(fetchHouseRules(url, { fetch: fetchFake, timeoutMs: 1000 })).rejects.toBeInstanceOf(
      HouseRulesUnavailableError,
    );
  });

  it("throws when the request times out", async () => {
    const hangs = (_input: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    await expect(fetchHouseRules(url, { fetch: hangs, timeoutMs: 20 })).rejects.toBeInstanceOf(
      HouseRulesUnavailableError,
    );
  });
});
