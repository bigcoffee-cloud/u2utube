import { UserFacingError, isRetryable } from "../errors";
import { type HttpClient, type HttpResponse, safeUrlLabel } from "./types";

/** Same per-request budget on desktop and Android. */
export const REQUEST_TIMEOUT_MS = 20_000;

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new UserFacingError(`${label} timed out after ${Math.round(ms / 1000)}s.`, {
          retryable: true,
        }),
      );
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (!isRetryable(err) || attempt === attempts - 1) throw err;
    }
  }
  throw last;
}

/**
 * One automatic retry for timeouts, network failures, HTTP 429, and HTTP 5xx.
 * The caller still shows a Notice if the retry fails. Successful calls are not
 * retried, so desktop and Android make the same number of requests on the
 * happy path.
 */
export function resilientHttp(inner: HttpClient, timeoutMs = REQUEST_TIMEOUT_MS): HttpClient {
  return async (request) => {
    return withRetry(async () => {
      const response = await withTimeout(inner(request), timeoutMs, safeUrlLabel(request.url));
      if (response.status === 429 || response.status >= 500) {
        throw new UserFacingError(
          `${safeUrlLabel(request.url)} returned HTTP ${response.status}.`,
          { retryable: true },
        );
      }
      return response;
    });
  };
}

export function assertOk(response: HttpResponse, label: string): void {
  if (response.status >= 200 && response.status < 300) return;
  throw new UserFacingError(`${label} returned HTTP ${response.status}.`, {
    retryable: response.status === 429 || response.status >= 500,
  });
}
