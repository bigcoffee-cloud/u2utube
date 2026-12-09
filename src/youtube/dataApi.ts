import { UnsupportedClientOperation, UserFacingError } from "../errors";
import { assertOk, resilientHttp } from "../http/retry";
import { decodeBody, type HttpClient } from "../http/types";
import { parseIso8601Duration } from "./parse";
import type { SearchOptions, SearchResult, Transcript, VideoMetadata, YouTubeClient } from "./types";
import { watchUrl } from "./types";

/**
 * YouTube Data API v3. Used only when the user saved an API key.
 *
 * Captions: `captions.list` and `captions.download` require OAuth. An API key
 * cannot download transcript tracks. This client therefore reports transcript
 * as unsupported so the composite client continues to InnerTube timedtext.
 * The key is sent as a query parameter and is never logged (the HTTP label
 * drops the query string, and the logger redacts `key=` and `AIza` values).
 */
export class DataApiClient implements YouTubeClient {
  readonly id = "data-api" as const;
  readonly capabilities = { search: true, video: true, transcript: false };
  readonly definitiveTranscript = false;
  private readonly http: HttpClient;

  constructor(
    http: HttpClient,
    private readonly apiKey: string,
  ) {
    this.http = resilientHttp(http);
  }

  async search(query: string, options?: SearchOptions): Promise<SearchResult[]> {
    const limit = options?.limit ?? 10;
    const url = new URL("https://www.googleapis.com/youtube/v3/search");
    url.searchParams.set("part", "snippet");
    url.searchParams.set("type", "video");
    url.searchParams.set("maxResults", String(Math.min(Math.max(limit, 1), 25)));
    url.searchParams.set("q", query);
    url.searchParams.set("key", this.apiKey);
    const payload = await this.getJson(url.toString());
    const items = Array.isArray(payload.items) ? payload.items : [];
    const results: SearchResult[] = [];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const id = (item as { id?: { videoId?: unknown } }).id?.videoId;
      const snippet = (item as { snippet?: Record<string, unknown> }).snippet;
      if (typeof id !== "string" || !snippet) continue;
      results.push({
        videoId: id,
        title: typeof snippet.title === "string" ? snippet.title : id,
        channel: typeof snippet.channelTitle === "string" ? snippet.channelTitle : "",
        channelId: typeof snippet.channelId === "string" ? snippet.channelId : undefined,
        url: watchUrl(id),
        description: typeof snippet.description === "string" ? snippet.description : undefined,
        publishedText: typeof snippet.publishedAt === "string" ? snippet.publishedAt : undefined,
        thumbnailUrl: thumbnail(snippet.thumbnails),
      });
    }
    return results;
  }

  async getVideo(videoId: string): Promise<VideoMetadata> {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.searchParams.set("part", "snippet,contentDetails");
    url.searchParams.set("id", videoId);
    url.searchParams.set("key", this.apiKey);
    const payload = await this.getJson(url.toString());
    const items = Array.isArray(payload.items) ? payload.items : [];
    const item = items[0] as { snippet?: Record<string, unknown>; contentDetails?: { duration?: unknown } } | undefined;
    if (!item?.snippet || typeof item.snippet.title !== "string") {
      throw new UserFacingError(`YouTube Data API did not return video ${videoId}.`);
    }
    const snippet = item.snippet;
    const duration =
      typeof item.contentDetails?.duration === "string"
        ? parseIso8601Duration(item.contentDetails.duration)
        : undefined;
    return {
      videoId,
      title: snippet.title as string,
      url: watchUrl(videoId),
      channel: typeof snippet.channelTitle === "string" ? snippet.channelTitle : "",
      channelId: typeof snippet.channelId === "string" ? snippet.channelId : undefined,
      published: typeof snippet.publishedAt === "string" ? snippet.publishedAt : undefined,
      description: typeof snippet.description === "string" ? snippet.description : undefined,
      durationSeconds: duration,
      thumbnailUrl: thumbnail(snippet.thumbnails),
      source: "data-api",
    };
  }

  async getTranscript(_videoId: string): Promise<Transcript | null> {
    throw new UnsupportedClientOperation(this.id, "transcript");
  }

  private async getJson(url: string): Promise<{ items?: unknown[] }> {
    const response = await this.http({ url, method: "GET", headers: { Accept: "application/json" } });
    const text = decodeBody(response.body);
    if (response.status < 200 || response.status >= 300) {
      throw new UserFacingError(`YouTube Data API returned HTTP ${response.status}. ${apiError(text)}`.trim(), {
        retryable: response.status === 429 || response.status >= 500,
      });
    }
    try {
      return JSON.parse(text) as { items?: unknown[] };
    } catch {
      throw new UserFacingError("YouTube Data API returned a response that was not JSON.");
    }
  }
}

function thumbnail(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const thumbs = value as { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } };
  return thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url;
}

function apiError(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    const message = parsed.error?.message;
    if (!message) return "";
    return message.replace(/key=[^&\s]+/gi, "key=[redacted]");
  } catch {
    return "";
  }
}
