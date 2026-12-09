export class UserFacingError extends Error {
  readonly retryable: boolean;

  constructor(message: string, options?: { cause?: unknown; retryable?: boolean }) {
    super(message);
    this.name = "UserFacingError";
    this.retryable = options?.retryable ?? false;
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export class UnsupportedClientOperation extends Error {
  constructor(clientId: string, operation: string) {
    super(`${clientId} does not support ${operation}`);
    this.name = "UnsupportedClientOperation";
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}

export function isRetryable(err: unknown): boolean {
  if (err instanceof UserFacingError) return err.retryable;
  if (err instanceof UnsupportedClientOperation) return false;
  const message = errorMessage(err).toLowerCase();
  return (
    message.includes("timed out") ||
    message.includes("network") ||
    message.includes("failed to fetch") ||
    message.includes("econnreset") ||
    message.includes("enotfound")
  );
}

/**
 * Same timeout budget on desktop and Android so the phone is not made slower
 * by extra waiting. The extra sentence is only the message, not a longer timer.
 */
export function friendlyError(err: unknown, platform: string): string {
  const message = errorMessage(err);
  if (platform !== "Desktop" && /timed out|network|http 429|http 5\d\d/i.test(message)) {
    return `${message} On a mobile network, open the dialog and tap Retry, or run the command again.`;
  }
  return message;
}
