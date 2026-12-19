import { describe, expect, it } from "vitest";
import { isGrounded, normalize } from "../../src/generation/grounding.js";

const markdown = `
## Noise

- Quiet hours are **10:00 PM to 8:00 AM** every day.
- Two noise complaints in one stay end
  the stay without a refund.
`;

describe("normalize", () => {
  it("removes bold markers, collapses whitespace and lowercases", () => {
    expect(normalize("Quiet  hours **ARE**\n10 PM")).toBe("quiet hours are 10 pm");
  });
});

describe("isGrounded", () => {
  it("accepts a quote that ignores bold markers", () => {
    expect(isGrounded("Quiet hours are 10:00 PM to 8:00 AM every day", markdown)).toBe(true);
  });

  it("accepts a quote that differs only in case and line breaks", () => {
    expect(isGrounded("TWO NOISE COMPLAINTS IN ONE STAY END THE STAY WITHOUT A REFUND", markdown)).toBe(true);
  });

  it("rejects a quote that is not in the text", () => {
    expect(isGrounded("Pets are allowed on the roof terrace at all times", markdown)).toBe(false);
  });

  it("rejects a quote that is too short to prove anything", () => {
    expect(markdown.toLowerCase()).toContain("quiet hours");
    expect(isGrounded("quiet hours", markdown)).toBe(false);
  });
});
