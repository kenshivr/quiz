import type { FetchFn } from "./house-rules.js";

export type ProviderConfig = { name: string; baseUrl: string; apiKey: string; model: string };

/** Low on purpose: we want the model to copy rules, not to be creative. */
const TEMPERATURE = 0.2;

/**
 * Calls an OpenAI-compatible chat-completions endpoint (Groq and OpenRouter
 * both speak it) in JSON mode and returns the raw message content.
 * Error messages never include the API key or the response body.
 */
export async function callChatCompletion(
  provider: ProviderConfig,
  prompt: string,
  deps: { fetch: FetchFn; timeoutMs: number },
): Promise<string> {
  const response = await deps.fetch(`${provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      temperature: TEMPERATURE,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "You write quizzes. Reply with a single JSON object and nothing else." },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(deps.timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`${provider.name} returned HTTP ${response.status}`);
  }

  const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error(`${provider.name} returned no message content`);
  }
  return content;
}
