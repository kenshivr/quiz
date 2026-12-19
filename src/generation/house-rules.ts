import { createHash } from "node:crypto";

export class HouseRulesUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HouseRulesUnavailableError";
  }
}

export type FetchFn = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type HouseRules = { sourceUrl: string; markdown: string; sourceHash: string };

/**
 * Downloads the house rules. The hash is stored with the quiz so we can tell
 * later which version of the rules a quiz was generated from.
 */
export async function fetchHouseRules(
  url: string,
  deps: { fetch: FetchFn; timeoutMs: number },
): Promise<HouseRules> {
  let response: Response;
  try {
    response = await deps.fetch(url, { signal: AbortSignal.timeout(deps.timeoutMs) });
  } catch {
    throw new HouseRulesUnavailableError(`Could not download the house rules from ${url}`);
  }
  if (response.status !== 200) {
    throw new HouseRulesUnavailableError(`House rules request returned HTTP ${response.status}`);
  }

  // The connection can still drop or time out while the body is being read.
  let markdown: string;
  try {
    markdown = await response.text();
  } catch {
    throw new HouseRulesUnavailableError(`Could not read the house rules from ${url}`);
  }
  if (markdown.trim() === "") {
    throw new HouseRulesUnavailableError("The house rules document is empty");
  }

  const sourceHash = createHash("sha256").update(markdown).digest("hex");
  return { sourceUrl: url, markdown, sourceHash };
}
