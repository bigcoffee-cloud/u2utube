import type { HttpClient } from "./types";

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) out[key] = value;
    return out;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (value != null) out[key] = String(value);
  }
  return out;
}

function coerceBody(body: BodyInit): string {
  if (typeof body === "string") return body;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return body.toString();
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  if (ArrayBuffer.isView(body)) return new TextDecoder().decode(body);
  return String(body);
}

/**
 * youtubei.js accepts a `fetch` implementation. This adapter is the only
 * bridge: the library never opens its own socket. Obsidian's global `fetch`
 * is intentionally not used, because on mobile it is subject to CORS and
 * would violate the requestUrl-only rule.
 */
export function toFetch(http: HttpClient): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let url: string;
    let method = init?.method ?? "GET";
    let headers = headersToRecord(init?.headers);
    let body: string | undefined;

    if (typeof Request !== "undefined" && input instanceof Request) {
      url = input.url;
      method = init?.method ?? input.method;
      headers = { ...headersToRecord(input.headers), ...headers };
      if (init?.body != null) body = coerceBody(init.body);
      else if (method !== "GET" && method !== "HEAD") {
        try {
          const text = await input.clone().text();
          body = text || undefined;
        } catch {
          body = undefined;
        }
      }
    } else if (input instanceof URL) {
      url = input.href;
    } else {
      url = String(input);
    }

    if (body === undefined && init?.body != null) body = coerceBody(init.body);

    const response = await http({ url, method: method.toUpperCase(), headers, body });
    return new Response(response.body, {
      status: response.status,
      headers: response.headers,
    });
  };
}
