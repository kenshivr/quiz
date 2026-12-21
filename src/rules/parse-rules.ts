export type RuleSection = { heading: string; rules: string[] };

const SECTION_PREFIX = "## ";
const RULE_PREFIX = "- ";

/**
 * Splits house rules written in Markdown into sections (`## ` headings) and
 * rules (top-level `- ` bullets). Text before the first section is ignored.
 * A bullet may continue on the following indented lines.
 */
export function parseRules(markdown: string): RuleSection[] {
  const sections: RuleSection[] = [];
  let section: RuleSection | undefined;
  let rule: string[] | undefined;

  const closeRule = () => {
    if (section && rule) section.rules.push(collapse(rule.join(" ")));
    rule = undefined;
  };

  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith(SECTION_PREFIX)) {
      closeRule();
      section = { heading: collapse(line.slice(SECTION_PREFIX.length)), rules: [] };
      sections.push(section);
    } else if (line.startsWith(RULE_PREFIX)) {
      closeRule();
      rule = [line.slice(RULE_PREFIX.length)];
    } else if (rule && /^\s+\S/.test(line)) {
      rule.push(line);
    } else {
      closeRule();
    }
  }
  closeRule();

  return sections;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
