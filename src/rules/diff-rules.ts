import { normalize } from "../generation/grounding.js";
import type { RuleSection } from "./parse-rules.js";

export type RuleChange = { section: string; removed: string[]; added: string[] };

/**
 * Compares two versions of the house rules. Sections and rules are matched
 * after the same normalisation the grounding check uses, so formatting, case
 * and the order of rules inside a section are not changes. An edited rule
 * shows as one removed and one added.
 */
export function diffRules(before: RuleSection[], after: RuleSection[]): RuleChange[] {
  const oldRules = new Map(before.map((section) => [normalize(section.heading), section]));
  const newKeys = new Set(after.map((section) => normalize(section.heading)));

  const changes = [
    ...after.map((section) => compareSection(oldRules.get(normalize(section.heading)), section.heading, section.rules)),
    ...before
      .filter((section) => !newKeys.has(normalize(section.heading)))
      .map((section) => compareSection(section, section.heading, [])),
  ];

  return changes.filter((change) => change.removed.length > 0 || change.added.length > 0);
}

function compareSection(old: RuleSection | undefined, heading: string, newRules: string[]): RuleChange {
  const oldRules = old?.rules ?? [];
  return {
    section: heading,
    removed: missingFrom(oldRules, newRules),
    added: missingFrom(newRules, oldRules),
  };
}

/** Rules in `rules` that have no equivalent in `others`. */
function missingFrom(rules: string[], others: string[]): string[] {
  const known = new Set(others.map(normalize));
  return rules.filter((rule) => !known.has(normalize(rule)));
}
