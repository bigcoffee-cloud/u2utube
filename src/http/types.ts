/**
 * Every plugin network call goes through this function. The Obsidian build
 * wires it to `requestUrl`. Tests inject a fake or a fetch-backed double.
 * Plugin source must not call `fetch`, `XMLHttpRequest`, or Node `http`.
 */
export interface HttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: ArrayBuffer;
}

export type HttpClient = (request: HttpRequest) => Promise<HttpResponse>;

export function decodeBody(body: ArrayBuffer): string {
  return new TextDecoder("utf-8").decode(body);
}

export function safeUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return "request";
  }
}
