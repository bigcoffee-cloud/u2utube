import { ClientType, Innertube, Log } from "youtubei.js/web";
import { UserFacingError } from "../errors";
import { resilientHttp } from "../http/retry";
import { toFetch } from "../http/toFetch";
import type { HttpClient } from "../http/types";
import { parseClockDuration } from "./parse";
import type { SearchOptions, SearchResult, Transcript, VideoMetadata, YouTubeClient } from "./types";
import { watchUrl } from "./types";

/**
 * Compatibility decision: import the browser build only (`youtubei.js/web`).
 * The Node build is a different export and is not referenced.
 *
 * `Log.setLevel(NONE)` keeps youtubei.js from writing session payloads (which
 * can include request URLs) to the console. User-facing failures go through
 * our logger, which redacts keys.
 *
 * `generate_session_locally`, `retrieve_player: false`, and
 * `retrieve_innertube_config: false` avoid IndexedDB, player `eval`, and an
 * extra config round-trip. The passed `fetch` is youtubei.js's documented
 * hook; `toFetch` implements it with the shared HttpClient (requestUrl in the
 * plugin). WEB is used because youtubei.js 18.3.0's ANDROID search parser
 * crashes on current responses — see the comment in `innertubeClient.ts`.
 * Empty titles and LOGIN_REQUIRED are thrown so the pure InnerTube client can
 * recover metadata from search.
 */
Log.setLevel(Log.Level.NONE);

interface BasicInfoResponse {
  basic_info?: {
    id?: string;
    title?: string;
    author?: string;
    channel_id?: string;
    short_description?: string;
    duration?: number;
    thumbnail?: { url?: string }[];
  };
  playability_status?: { status?: string };
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "toString" in value) {
    const text = String(value);
    if (text && text !== "[object Object]") return text;
  }
  if (value && typeof value === "object" && "text" in value) return asText((value as { text: unknown }).text);
  return "";
}

export class YoutubeiClient implements YouTubeClient {
  readonly id = "youtubei" as const;
  readonly capabilities = { search: true, video: true, transcript: true };
  /** Parser and get_transcript failures are not proof that captions are absent. */
  readonly definitiveTranscript = false;
  private session: Promise<Innertube> | null = null;

  private readonly http: HttpClient;

  constructor(http: HttpClient) {
    this.http = resilientHttp(http);
  }

  async search(query: string, options?: SearchOptions): Promise<SearchResult[]> {
    const limit = options?.limit ?? 10;
    const yt = await this.getSession();
    let feed: { videos?: unknown[] };
    try {
      feed = (await yt.search(query, { type: "video" })) as { videos?: unknown[] };
    } catch (err) {
      throw new UserFacingError(`youtubei.js search failed. ${messageOf(err)}`, { cause: err, retryable: true });
    }
    const videos = Array.isArray(feed.videos) ? feed.videos : [];
    const results: SearchResult[] = [];
    for (const item of videos) {
      if (results.length >= limit) break;
      const mapped = mapSearchVideo(item);
      if (mapped) results.push(mapped);
    }
    return results;
  }

  async getVideo(videoId: string): Promise<VideoMetadata> {
    const yt = await this.getSession();
    let info: BasicInfoResponse;
    try {
      info = (await yt.getBasicInfo(videoId)) as BasicInfoResponse;
    } catch (err) {
      throw new UserFacingError(`youtubei.js could not read video ${videoId}. ${messageOf(err)}`, {
        cause: err,
        retryable: true,
      });
    }
    const title = info.basic_info?.title?.trim() ?? "";
    const status = info.playability_status?.status ?? "";
    if (!title || status === "LOGIN_REQUIRED" || status === "ERROR") {
      throw new UserFacingError(
        `youtubei.js returned no usable metadata for ${videoId} (status ${status || "empty"}).`,
        { retryable: status === "LOGIN_REQUIRED" },
      );
    }
    const basic = info.basic_info;
    return {
      videoId,
      title,
      url: watchUrl(videoId),
      channel: basic?.author ?? "",
      channelId: basic?.channel_id,
      description: basic?.short_description,
      durationSeconds: typeof basic?.duration === "number" ? basic.duration : undefined,
      thumbnailUrl: basic?.thumbnail?.[basic.thumbnail.length - 1]?.url,
      source: "youtubei",
    };
  }

  async getTranscript(videoId: string): Promise<Transcript | null> {
    const yt = await this.getSession();
    try {
      const info = await yt.getInfo(videoId);
      const transcript = await info.getTranscript();
      const segments = readSegments(transcript);
      if (segments.length === 0) return null;
      return {
        videoId,
        segments,
        text: segments.map((segment) => segment.text).join("\n"),
      };
    } catch (err) {
      throw new UserFacingError(`youtubei.js transcript failed for ${videoId}. ${messageOf(err)}`, {
        cause: err,
        retryable: true,
      });
    }
  }

  private getSession(): Promise<Innertube> {
    if (!this.session) {
      this.session = Innertube.create({
        generate_session_locally: true,
        retrieve_player: false,
        retrieve_innertube_config: false,
        enable_session_cache: false,
        client_type: ClientType.WEB,
        fetch: toFetch(this.http),
      }).catch((err: unknown) => {
        this.session = null;
        throw new UserFacingError(`youtubei.js session failed. ${messageOf(err)}`, {
          cause: err,
          retryable: true,
        });
      });
    }
    return this.session;
  }
}

function mapSearchVideo(item: unknown): SearchResult | null {
  if (!item || typeof item !== "object") return null;
  const video = item as Record<string, unknown>;
  const videoId = typeof video.video_id === "string" ? video.video_id : typeof video.id === "string" ? video.id : "";
  const title = asText(video.title);
  if (!videoId || !title) return null;
  const author = video.author as { name?: unknown } | undefined;
  const durationText = asText((video.duration as { text?: unknown } | undefined)?.text ?? video.duration);
  const thumbs = video.thumbnails as { url?: string }[] | undefined;
  return {
    videoId,
    title,
    channel: asText(author?.name ?? video.author),
    url: watchUrl(videoId),
    description: asText(video.description) || undefined,
    publishedText: asText(video.published) || undefined,
    durationSeconds: parseClockDuration(durationText),
    thumbnailUrl: Array.isArray(thumbs) ? thumbs[thumbs.length - 1]?.url : undefined,
  };
}

function readSegments(transcript: unknown): { text: string; startMs: number; durationMs: number }[] {
  const root = transcript as {
    transcript?: {
      content?: { body?: { initial_segments?: { snippet?: { text?: string }; start_ms?: string; end_ms?: string }[] } };
    };
  };
  const initial = root?.transcript?.content?.body?.initial_segments;
  if (!Array.isArray(initial)) return [];
  return initial
    .map((segment) => {
      const text = segment.snippet?.text?.trim() ?? "";
      const startMs = Number(segment.start_ms ?? 0);
      const endMs = Number(segment.end_ms ?? startMs);
      return { text, startMs, durationMs: Math.max(0, endMs - startMs) };
    })
    .filter((segment) => segment.text.length > 0);
}

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message.split("\n")[0];
  return String(err);
}
