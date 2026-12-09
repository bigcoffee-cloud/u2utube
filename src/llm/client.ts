import { UserFacingError } from "../errors";
import { assertOk, resilientHttp } from "../http/retry";
import { decodeBody, type HttpClient } from "../http/types";

export interface LlmMessage {
  role: "system" | "user";
  content: string;
}

export interface LlmResult {
  summary: string;
  keywords: string[];
  raw: string;
}

/**
 * OpenAI-compatible chat completions. The base URL must be reachable from the
 * phone (a desktop `localhost` URL is not). The API key is sent as a Bearer
 * token and is never included in the returned text, notes, or logs.
 */
export function llmEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) throw new UserFacingError("LLM base URL is empty.");
  if (trimmed.endsWith("/chat/completions")) return trimmed;
  return `${trimmed}/chat/completions`;
}

export async function completeChat(
  http: HttpClient,
  options: { endpoint: string; model: string; apiKey: string; messages: LlmMessage[] },
): Promise<LlmResult> {
  const client = resilientHttp(http, 30_000);
  const response = await client({
    url: options.endpoint,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify({
      model: options.model,
      temperature: 0.2,
      messages: options.messages,
    }),
  });
  assertOk(response, "LLM");
  const text = decodeBody(response.body);
  let payload: { choices?: { message?: { content?: unknown } }[]; error?: { message?: string } };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new UserFacingError("LLM returned a response that was not JSON.");
  }
  if (payload.error?.message) {
    throw new UserFacingError(`LLM error: ${payload.error.message}`);
  }
  const content = payload.choices?.[0]?.message?.content;
  const raw = typeof content === "string" ? content : "";
  if (!raw.trim()) throw new UserFacingError("LLM returned an empty message.");
  const parsed = parseLlmJson(raw);
  return { summary: parsed.summary, keywords: parsed.keywords, raw };
}

export function parseLlmJson(raw: string): { summary: string; keywords: string[] } {
  const stripped = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const value = JSON.parse(stripped) as { summary?: unknown; keywords?: unknown };
    const summary = typeof value.summary === "string" ? value.summary : stripped;
    const keywords = Array.isArray(value.keywords)
      ? value.keywords.map((item) => String(item).trim()).filter(Boolean)
      : [];
    return { summary, keywords };
  } catch {
    return { summary: stripped, keywords: [] };
  }
}

export async function validateLlm(http: HttpClient, baseUrl: string, model: string, apiKey: string): Promise<string> {
  const result = await completeChat(http, {
    endpoint: llmEndpoint(baseUrl),
    model,
    apiKey,
    messages: [
      { role: "system", content: "Reply with the single word OK." },
      { role: "user", content: "Reply with the single word OK." },
    ],
  });
  return result.raw;
}
