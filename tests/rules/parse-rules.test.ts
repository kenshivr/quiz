import { describe, expect, it } from "vitest";
import { parseRules } from "../../src/rules/parse-rules.js";

describe("parseRules", () => {
  it("splits sections and bullets", () => {
    const markdown = `## Parking

- First rule.
- Second rule.

## Noise

- Quiet hours are **10:00 PM to 8:00 AM** every day.
`;
    expect(parseRules(markdown)).toEqual([
      { heading: "Parking", rules: ["First rule.", "Second rule."] },
      { heading: "Noise", rules: ["Quiet hours are **10:00 PM to 8:00 AM** every day."] },
    ]);
  });

  it("joins a wrapped bullet with single spaces", () => {
    const markdown = `## Parking

- A spot must be booked in advance and costs
  **$18 per night**; it is not included
  in the reservation.
- Short rule.
`;
    expect(parseRules(markdown)).toEqual([
      {
        heading: "Parking",
        rules: [
          "A spot must be booked in advance and costs **$18 per night**; it is not included in the reservation.",
          "Short rule.",
        ],
      },
    ]);
  });

  it("ignores the title and any text before the first section", () => {
    const markdown = `# Harbor Lofts — House Rules

Welcome to Harbor Lofts.
- Not a rule, it comes before any section.

## Noise

- Quiet hours apply.
`;
    expect(parseRules(markdown)).toEqual([{ heading: "Noise", rules: ["Quiet hours apply."] }]);
  });

  it("handles CRLF line endings", () => {
    const markdown = "## Noise\r\n\r\n- Quiet hours\r\n  apply every day.\r\n- Second rule.\r\n";
    expect(parseRules(markdown)).toEqual([
      { heading: "Noise", rules: ["Quiet hours apply every day.", "Second rule."] },
    ]);
  });

  it("returns a section without bullets with no rules", () => {
    const markdown = "## Empty\n\nJust a sentence.\n\n## Noise\n\n- Rule.\n";
    expect(parseRules(markdown)).toEqual([
      { heading: "Empty", rules: [] },
      { heading: "Noise", rules: ["Rule."] },
    ]);
  });

  it("returns no sections for text without headings", () => {
    expect(parseRules("# Title\n\nSome text.\n")).toEqual([]);
  });
});
