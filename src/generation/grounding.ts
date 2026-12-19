/** Shorter quotes are too easy to find by chance ("the pool"). */
const MIN_QUOTE_LENGTH = 15;

/** Lowercase, no Markdown bold markers, single spaces. */
export function normalize(text: string): string {
  return text.replaceAll("**", "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * A question is supported only if its quote appears literally in the rules.
 * This is a plain text check on purpose: asking another model to judge the
 * first one would add cost and a second source of mistakes.
 */
export function isGrounded(ruleQuote: string, markdown: string): boolean {
  const quote = normalize(ruleQuote);
  if (quote.length < MIN_QUOTE_LENGTH) return false;
  return normalize(markdown).includes(quote);
}
