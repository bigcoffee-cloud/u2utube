export type ClientId = "data-api" | "youtubei" | "innertube" | "oembed";

export interface SearchOptions {
  limit?: number;
}

export interface SearchResult {
  videoId: string;
  title: string;
  channel: string;
  channelId?: string;
  url: string;
  description?: string;
  publishedText?: string;
  durationSeconds?: number;
  thumbnailUrl?: string;
}

export interface VideoMetadata {
  videoId: string;
  title: string;
  url: string;
  channel: string;
  channelId?: string;
  published?: string;
  description?: string;
  durationSeconds?: number;
  thumbnailUrl?: string;
  source: ClientId;
}

export interface TranscriptSegment {
  text: string;
  startMs: number;
  durationMs: number;
}

export interface Transcript {
  videoId: string;
  language?: string;
  segments: TranscriptSegment[];
  text: string;
}

export interface YouTubeClient {
  readonly id: ClientId;
  /** When false, the composite client skips this backend for that operation. */
  readonly capabilities: { search: boolean; video: boolean; transcript: boolean };
  /**
   * True when a null transcript means "this video has no captions".
   * A client that cannot tell (parser failure, bot wall) must throw instead.
   */
  readonly definitiveTranscript: boolean;
  search(query: string, options?: SearchOptions): Promise<SearchResult[]>;
  getVideo(videoId: string): Promise<VideoMetadata>;
  getTranscript(videoId: string): Promise<Transcript | null>;
}

export function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}
