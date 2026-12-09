import { UnsupportedClientOperation, UserFacingError } from "../errors";
import { assertOk, resilientHttp } from "../http/retry";
import { decodeBody, type HttpClient } from "../http/types";
import type { SearchOptions, SearchResult, Transcript, VideoMetadata, YouTubeClient } from "./types";
import { watchUrl } from "./types";

/**
 * Last-resort metadata. oEmbed has no search and no captions. The composite
 * client shows a Notice when a note is built from this source.
 */
export class OEmbedClient implements YouTubeClient {
  readonly id = "oembed" as const;
  readonly capabilities = { search: false, video: true, transcript: false };
  readonly definitiveTranscript = false;
  private readonly http: HttpClient;

  constructor(http: HttpClient) {
    this.http = resilientHttp(http);
  }

  async search(_query: string, _options?: SearchOptions): Promise<SearchResult[]> {
    throw new UnsupportedClientOperation(this.id, "search");
  }

  async getVideo(videoId: string): Promise<VideoMetadata> {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl(videoId))}`;
    const response = await this.http({
      url,
      method: "GET",
      headers: { Accept: "application/json" },
    });
    assertOk(response, "YouTube oEmbed");
    const text = decodeBody(response.body);
    let payload: { title?: unknown; author_name?: unknown; thumbnail_url?: unknown };
    try {
      payload = JSON.parse(text) as typeof payload;
    } catch {
      throw new UserFacingError("YouTube oEmbed returned a response that was not JSON.");
    }
    if (typeof payload.title !== "string" || !payload.title.trim()) {
      throw new UserFacingError(`YouTube oEmbed did not return a title for ${videoId}.`);
    }
    return {
      videoId,
      title: payload.title,
      url: watchUrl(videoId),
      channel: typeof payload.author_name === "string" ? payload.author_name : "",
      thumbnailUrl: typeof payload.thumbnail_url === "string" ? payload.thumbnail_url : undefined,
      source: "oembed",
    };
  }

  async getTranscript(_videoId: string): Promise<Transcript | null> {
    throw new UnsupportedClientOperation(this.id, "transcript");
  }
}
