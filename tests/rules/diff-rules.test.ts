import { describe, expect, it } from "vitest";
import { diffRules } from "../../src/rules/diff-rules.js";
import type { RuleSection } from "../../src/rules/parse-rules.js";

const before: RuleSection[] = [
  { heading: "Parking", rules: ["The garage has **8 spots**.", "Vehicles taller than **2.0 m** do not fit."] },
  { heading: "Noise", rules: ["Quiet hours are **10:00 PM to 8:00 AM**."] },
];

describe("diffRules", () => {
  it("returns no changes for identical input", () => {
    expect(diffRules(before, before)).toEqual([]);
  });

  it("ignores bold markers, case and whitespace", () => {
    const after: RuleSection[] = [
      { heading: "PARKING", rules: ["The garage has 8  spots.", "vehicles taller than 2.0 m do not fit."] },
      { heading: "Noise", rules: ["Quiet hours are 10:00 PM to 8:00 AM."] },
    ];
    expect(diffRules(before, after)).toEqual([]);
  });

  it("ignores a rule that moved inside its section", () => {
    const after: RuleSection[] = [
      { heading: "Parking", rules: [before[0]!.rules[1]!, before[0]!.rules[0]!] },
      before[1]!,
    ];
    expect(diffRules(before, after)).toEqual([]);
  });

  it("reports an edited rule as one removed and one added", () => {
    const after: RuleSection[] = [
      { heading: "Parking", rules: ["The garage has **6 spots**.", before[0]!.rules[1]!] },
      before[1]!,
    ];
    expect(diffRules(before, after)).toEqual([
      { section: "Parking", removed: ["The garage has **8 spots**."], added: ["The garage has **6 spots**."] },
    ]);
  });

  it("reports a section that only exists in the new version", () => {
    const after: RuleSection[] = [...before, { heading: "Pets", rules: ["No pets.", "No exceptions."] }];
    expect(diffRules(before, after)).toEqual([
      { section: "Pets", removed: [], added: ["No pets.", "No exceptions."] },
    ]);
  });

  it("reports a section that only exists in the old version", () => {
    expect(diffRules(before, [before[0]!])).toEqual([
      { section: "Noise", removed: ["Quiet hours are **10:00 PM to 8:00 AM**."], added: [] },
    ]);
  });

  it("orders changes by the new version, then removed sections", () => {
    const after: RuleSection[] = [
      { heading: "Pets", rules: ["No pets."] },
      { heading: "Parking", rules: ["The garage is closed."] },
    ];
    expect(diffRules(before, after).map((change) => change.section)).toEqual(["Pets", "Parking", "Noise"]);
  });

  it("returns the original texts, not the normalized ones", () => {
    const after: RuleSection[] = [{ heading: "Noise", rules: ["Quiet hours start at **9 PM**."] }];
    const [change] = diffRules([before[1]!], after);
    expect(change?.removed).toEqual(["Quiet hours are **10:00 PM to 8:00 AM**."]);
    expect(change?.added).toEqual(["Quiet hours start at **9 PM**."]);
  });
});
