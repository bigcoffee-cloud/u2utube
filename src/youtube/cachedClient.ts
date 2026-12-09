import { CACHE_TTL } from "../cache/ttl";
import type { CacheStore } from "../cache/store";
import type { SearchOptions, SearchResult, Transcript, VideoMetadata, YouTubeClient } from "./types";

/**
 * TTLs are identical on desktop and Android:
 * metadata 24h, search 1h, transcripts 7d.
 * oEmbed metadata is not cached, so a later run can try InnerTube again.
 * Failed transcript lookups are not cached.
 */
export class CachedYouTubeClient implements YouTubeClient {
  readonly id;
  readonly capabilities;
  readonly definitiveTranscript;

  constructor(
    private readonly inner: YouTubeClient,
    private readonly cache: CacheStore,
    private readonly now: () => number = () => Date.now(),
    private readonly write: boolean = true,
  ) {
    this.id = inner.id;
    this.capabilities = inner.capabilities;
    this.definitiveTranscript = inner.definitiveTranscript;
  }

  async search(query: string, options?: SearchOptions): Promise<SearchResult[]> {
    const limit = options?.limit ?? 10;
    const key = `search:${query.trim().toLowerCase()}:${limit}`;
    const hit = await this.cache.get<SearchResult[]>(key, CACHE_TTL.searchMs, this.now());
    if (hit) return hit;
    const value = await this.inner.search(query, { limit });
    if (this.write) await this.cache.set(key, value, this.now());
    return value;
  }

  async getVideo(videoId: string): Promise<VideoMetadata> {
    const key = `meta:${videoId}`;
    const hit = await this.cache.get<VideoMetadata>(key, CACHE_TTL.metadataMs, this.now());
    if (hit) return hit;
    const value = await this.inner.getVideo(videoId);
    if (this.write && value.source !== "oembed") await this.cache.set(key, value, this.now());
    return value;
  }

  async getTranscript(videoId: string): Promise<Transcript | null> {
    const key = `transcript:${videoId}`;
    const hit = await this.cache.get<Transcript>(key, CACHE_TTL.transcriptMs, this.now());
    if (hit) return hit;
    const value = await this.inner.getTranscript(videoId);
    if (this.write && value && value.segments.length > 0) await this.cache.set(key, value, this.now());
    return value;
  }
}
