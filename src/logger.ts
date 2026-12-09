export const LOG_PREFIX = "[YouTubeNote]";

const MIN_SECRET_LENGTH = 8;

/**
 * Redact user-supplied API keys and LLM keys, Authorization headers, and
 * Google-style API key query parameters. The public InnerTube key is also an
 * `AIza…` string; it is redacted if it ever reaches a log line.
 * Secrets shorter than 8 characters are ignored so a placeholder cannot wipe
 * unrelated words.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  const unique = [...new Set(secrets.map((s) => s.trim()).filter((s) => s.length >= MIN_SECRET_LENGTH))];
  unique.sort((a, b) => b.length - a.length);
  for (const secret of unique) {
    out = out.split(secret).join("[redacted]");
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, "Bearer [redacted]");
  out = out.replace(/([?&](?:key|api_key|token)=)[^&\s'"]+/gi, "$1[redacted]");
  out = out.replace(/\bAIza[0-9A-Za-z\-_]{20,}\b/g, "[redacted]");
  out = out.replace(/\bsk-[A-Za-z0-9\-_]{8,}\b/g, "[redacted]");
  return out;
}

export type LogFields = Record<string, string | number | boolean | undefined | null>;

export class Logger {
  constructor(
    private readonly platform: () => string,
    private readonly secrets: () => readonly string[],
    private readonly sink: (line: string) => void = (line) => {
      console.info(line);
    },
  ) {}

  info(event: string, fields: LogFields = {}): void {
    this.write("info", event, fields);
  }

  warn(event: string, fields: LogFields = {}): void {
    this.write("warn", event, fields);
  }

  private write(level: "info" | "warn", event: string, fields: LogFields): void {
    const parts = [
      LOG_PREFIX,
      `level=${level}`,
      `platform=${this.platform()}`,
      `event=${event}`,
    ];
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null || value === "") continue;
      parts.push(`${key}=${String(value).replace(/\s+/g, " ")}`);
    }
    this.sink(redactSecrets(parts.join(" "), this.secrets()));
  }
}
