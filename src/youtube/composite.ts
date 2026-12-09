import { UnsupportedClientOperation, UserFacingError, errorMessage } from "../errors";
import type { Logger } from "../logger";
import type { SearchOptions, SearchResult, Transcript, VideoMetadata, YouTubeClient } from "./types";

export interface CompositeOptions {
  clients: YouTubeClient[];
  log: Logger;
  /** Called for a successful oEmbed downgrade. Failures are thrown and noticed by the caller. */
  notify: (message: string) => void;
}

/**
 * Fallback order (spec):
 * 1. YouTube Data API v3 when the user configured a key (omitted from `clients` otherwise).
 * 2. youtubei.js through the requestUrl fetch adapter.
 * 3. Pure requestUrl InnerTube client (Android-safe fallback when youtubei.js throws).
 * 4. oEmbed, with a Notice. oEmbed cannot search or fetch captions.
 *
 * Each attempt logs platform, client id, duration, and on failure the downgrade
 * reason. Keys are redacted by the logger.
 */
export class CompositeYouTubeClient implements YouTubeClient {
  readonly id = "innertube" as const;
  readonly capabilities = { search: true, video: true, transcript: true };
  readonly definitiveTranscript = true;

  constructor(private readonly options: CompositeOptions) {}

  async search(query: string, searchOptions?: SearchOptions): Promise<SearchResult[]> {
    return this.attempt("search", (client) => client.search(query, searchOptions), { query });
  }

  async getVideo(videoId: string): Promise<VideoMetadata> {
    const video = await this.attempt("video", (client) => client.getVideo(videoId), { videoId });
    if (video.source === "oembed") {
      const message =
        "YouTube Note: InnerTube was unavailable, so this note uses oEmbed. It has the title and channel only — no description, publish date, or transcript.";
      this.options.notify(message);
      this.options.log.warn("oembed-fallback", {
        client: "oembed",
        videoId,
        downgrade: true,
        reason: "innertube-and-youtubei-failed",
      });
    }
    return video;
  }

  async getTranscript(videoId: string): Promise<Transcript | null> {
    const capable = this.options.clients.filter((client) => client.capabilities.transcript);
    let lastError: unknown;
    for (let index = 0; index < capable.length; index++) {
      const client = capable[index];
      const started = Date.now();
      try {
        const transcript = await client.getTranscript(videoId);
        const durationMs = Date.now() - started;
        if (transcript && transcript.segments.length > 0) {
          this.options.log.info("getTranscript", {
            client: client.id,
            videoId,
            durationMs,
            segments: transcript.segments.length,
          });
          return transcript;
        }
        this.options.log.info("getTranscript-empty", {
          client: client.id,
          videoId,
          durationMs,
          downgrade: !client.definitiveTranscript && index < capable.length - 1,
          reason: client.definitiveTranscript ? "no-captions" : "empty-continue",
        });
        if (client.definitiveTranscript) return null;
      } catch (err) {
        if (err instanceof UnsupportedClientOperation) {
          this.options.log.info("getTranscript-skip", {
            client: client.id,
            videoId,
            durationMs: Date.now() - started,
            downgrade: true,
            reason: "unsupported",
          });
          continue;
        }
        lastError = err;
        this.options.log.warn("getTranscript-downgrade", {
          client: client.id,
          videoId,
          durationMs: Date.now() - started,
          downgrade: index < capable.length - 1,
          reason: errorMessage(err),
        });
      }
    }
    if (lastError) throw lastError;
    return null;
  }

  private async attempt<T>(
    operation: "search" | "video",
    run: (client: YouTubeClient) => Promise<T>,
    fields: { query?: string; videoId?: string },
  ): Promise<T> {
    const capability = operation === "search" ? "search" : "video";
    const capable = this.options.clients.filter((client) => client.capabilities[capability]);
    let lastError: unknown;
    if (capable.length === 0) {
      throw new UserFacingError(`No YouTube client can ${operation}.`);
    }
    for (let index = 0; index < capable.length; index++) {
      const client = capable[index];
      const started = Date.now();
      try {
        const value = await run(client);
        this.options.log.info(operation, {
          client: client.id,
          durationMs: Date.now() - started,
          ...fields,
        });
        return value;
      } catch (err) {
        if (err instanceof UnsupportedClientOperation) {
          this.options.log.info(`${operation}-skip`, {
            client: client.id,
            durationMs: Date.now() - started,
            downgrade: true,
            reason: "unsupported",
            ...fields,
          });
          continue;
        }
        lastError = err;
        const more = index < capable.length - 1;
        this.options.log.warn(`${operation}-downgrade`, {
          client: client.id,
          durationMs: Date.now() - started,
          downgrade: more,
          reason: errorMessage(err),
          ...fields,
        });
      }
    }
    throw new UserFacingError(
      `YouTube ${operation} failed. ${errorMessage(lastError) || "No client succeeded."}`,
      { cause: lastError, retryable: true },
    );
  }
}
