import type { SearchResult, TranscriptSegment, VideoMetadata } from "./types";
import { watchUrl } from "./types";

export function ytText(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value !== "object") return "";
  const record = value as { simpleText?: unknown; runs?: { text?: unknown }[] };
  if (typeof record.simpleText === "string") return record.simpleText;
  if (Array.isArray(record.runs)) {
    return record.runs.map((run) => (typeof run?.text === "string" ? run.text : "")).join("");
  }
  return "";
}

export function decodeEntities(text: string): string {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseClockDuration(text: string): number | undefined {
  const parts = text.split(":").map((part) => part.trim());
  if (parts.length < 2 || parts.length > 3) return undefined;
  if (parts.some((part) => !/^\d+$/.test(part))) return undefined;
  const numbers = parts.map((part) => Number(part));
  if (numbers.length === 2) return numbers[0] * 60 + numbers[1];
  return numbers[0] * 3600 + numbers[1] * 60 + numbers[2];
}

export function parseIso8601Duration(iso: string): number | undefined {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return undefined;
  if (!match[1] && !match[2] && !match[3]) return undefined;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${minutes}:${pad(secs)}`;
}

interface LooseRenderer {
  videoId?: unknown;
  title?: unknown;
  lengthText?: unknown;
  publishedTimeText?: unknown;
  longBylineText?: unknown;
  shortBylineText?: unknown;
  ownerText?: unknown;
  channelId?: unknown;
  descriptionSnippet?: unknown;
  thumbnail?: { thumbnails?: { url?: string }[] };
  longBylineTextRuns?: unknown;
}

function channelIdOf(record: Record<string, unknown>): string | undefined {
  if (typeof record.channelId === "string") return record.channelId;
  const byline = record.longBylineText ?? record.shortBylineText ?? record.ownerText;
  if (!byline || typeof byline !== "object") return undefined;
  const runs = (byline as { runs?: unknown[] }).runs;
  const first = Array.isArray(runs) ? runs[0] : undefined;
  if (!first || typeof first !== "object") return undefined;
  const browse = (first as { navigationEndpoint?: { browseEndpoint?: { browseId?: unknown } } })
    .navigationEndpoint?.browseEndpoint?.browseId;
  return typeof browse === "string" ? browse : undefined;
}

function thumbnailOf(record: Record<string, unknown>): string | undefined {
  const thumbs = (record.thumbnail as { thumbnails?: { url?: string }[] } | undefined)?.thumbnails;
  if (!Array.isArray(thumbs) || thumbs.length === 0) return undefined;
  const url = thumbs[thumbs.length - 1]?.url;
  return typeof url === "string" ? url : undefined;
}

function looksLikeRenderer(record: Record<string, unknown>): boolean {
  if (typeof record.videoId !== "string") return false;
  if (!ytText(record.title)) return false;
  return Boolean(record.lengthText || record.publishedTimeText || record.longBylineText || record.shortBylineText);
}

export function collectSearchResults(node: unknown, limit: number): SearchResult[] {
  const found: SearchResult[] = [];
  const seen = new Set<string>();

  const walk = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    const record = value as Record<string, unknown>;
    if (looksLikeRenderer(record) && found.length < limit) {
      const videoId = String(record.videoId);
      if (!seen.has(videoId)) {
        seen.add(videoId);
        const loose = record as LooseRenderer;
        found.push({
          videoId,
          title: ytText(loose.title),
          channel: ytText(loose.longBylineText) || ytText(loose.shortBylineText) || ytText(loose.ownerText),
          channelId: channelIdOf(record),
          url: watchUrl(videoId),
          description: ytText(loose.descriptionSnippet) || undefined,
          publishedText: ytText(loose.publishedTimeText) || undefined,
          durationSeconds: parseClockDuration(ytText(loose.lengthText)),
          thumbnailUrl: thumbnailOf(record),
        });
      }
    }
    for (const child of Object.values(record)) walk(child);
  };

  walk(node);
  return found;
}

export function parsePlayerMetadata(payload: unknown, videoId: string): VideoMetadata | null {
  if (!payload || typeof payload !== "object") return null;
  const details = (payload as { videoDetails?: Record<string, unknown> }).videoDetails;
  if (!details || typeof details.title !== "string" || !details.title.trim()) return null;
  const micro = (payload as { microformat?: { playerMicroformatRenderer?: Record<string, unknown> } })
    .microformat?.playerMicroformatRenderer;
  const published =
    (typeof micro?.publishDate === "string" && micro.publishDate) ||
    (typeof micro?.uploadDate === "string" && micro.uploadDate) ||
    undefined;
  const length = typeof details.lengthSeconds === "string" ? Number(details.lengthSeconds) : undefined;
  return {
    videoId: typeof details.videoId === "string" ? details.videoId : videoId,
    title: details.title,
    url: watchUrl(videoId),
    channel: typeof details.author === "string" ? details.author : "",
    channelId: typeof details.channelId === "string" ? details.channelId : undefined,
    published,
    description: typeof details.shortDescription === "string" ? details.shortDescription : undefined,
    durationSeconds: Number.isFinite(length) ? length : undefined,
    thumbnailUrl: thumbnailOf(details),
    source: "innertube",
  };
}

export function playabilityStatus(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "UNKNOWN";
  const status = (payload as { playabilityStatus?: { status?: unknown } }).playabilityStatus?.status;
  return typeof status === "string" ? status : "UNKNOWN";
}

export interface CaptionTrack {
  baseUrl: string;
  languageCode?: string;
}

export function captionTracks(payload: unknown): CaptionTrack[] {
  if (!payload || typeof payload !== "object") return [];
  const tracks = (
    payload as {
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Record<string, unknown>[] } };
    }
  ).captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!Array.isArray(tracks)) return [];
  return tracks
    .map((track) => ({
      baseUrl: typeof track.baseUrl === "string" ? track.baseUrl : "",
      languageCode: typeof track.languageCode === "string" ? track.languageCode : undefined,
    }))
    .filter((track) => track.baseUrl.length > 0);
}

export function preferCaption(tracks: CaptionTrack[]): CaptionTrack | undefined {
  return (
    tracks.find((track) => track.languageCode === "en") ??
    tracks.find((track) => track.languageCode?.startsWith("en")) ??
    tracks[0]
  );
}

/**
 * YouTube timedtext. `fmt=json3` still returned XML (`<p t d>`) from the
 * ANDROID client on 2026-12-07, so both the millisecond `<p>` form and the
 * classic `<text start dur>` form are parsed without DOMParser (tests run in
 * Node, and the mobile webview is not required).
 */
export function parseTimedText(xml: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  const paragraph = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  const classic = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;

  const attr = (source: string, name: string): string | undefined => {
    const match = new RegExp(`${name}="([^"]*)"`).exec(source);
    return match?.[1];
  };

  let match: RegExpExecArray | null;
  while ((match = paragraph.exec(xml))) {
    const text = decodeEntities(match[2]);
    if (!text) continue;
    segments.push({
      text,
      startMs: Number(attr(match[1], "t") ?? 0),
      durationMs: Number(attr(match[1], "d") ?? 0),
    });
  }
  if (segments.length > 0) return segments;

  while ((match = classic.exec(xml))) {
    const text = decodeEntities(match[2]);
    if (!text) continue;
    const start = Number(attr(match[1], "start") ?? 0);
    const dur = Number(attr(match[1], "dur") ?? 0);
    segments.push({
      text,
      startMs: Math.round(start * 1000),
      durationMs: Math.round(dur * 1000),
    });
  }
  return segments;
}

export function searchHitToMetadata(hit: SearchResult): VideoMetadata {
  return {
    videoId: hit.videoId,
    title: hit.title,
    url: hit.url,
    channel: hit.channel,
    channelId: hit.channelId,
    published: hit.publishedText,
    description: hit.description,
    durationSeconds: hit.durationSeconds,
    thumbnailUrl: hit.thumbnailUrl,
    source: "innertube",
  };
}
