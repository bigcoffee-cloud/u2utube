import { requestUrl } from "obsidian";
import type { HttpClient } from "./types";

/**
 * Obsidian desktop and Android both implement `requestUrl`. It is the only
 * HTTP entry point in the plugin runtime. Do not replace this with `fetch`
 * or Node `http` — Android has no Node, and `fetch` is blocked by CORS.
 */
export function createObsidianHttp(): HttpClient {
  return async (request) => {
    const response = await requestUrl({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: request.body,
      throw: false,
    });
    return {
      status: response.status,
      headers: response.headers,
      body: response.arrayBuffer,
    };
  };
}
