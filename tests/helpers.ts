import type { HttpClient, HttpRequest, HttpResponse } from "../src/http/types";
import type { SearchResult, Transcript, VideoMetadata, YouTubeClient } from "../src/youtube/types";

export function encode(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export function jsonResponse(status: number, body: unknown): HttpResponse {
  return {
    status,
    headers: { "content-type": "application/json" },
    body: encode(JSON.stringify(body)),
  };
}

export function textResponse(status: number, body: string, contentType = "text/plain"): HttpResponse {
  return { status, headers: { "content-type": contentType }, body: encode(body) };
}

export function scriptedHttp(handler: (request: HttpRequest) => HttpResponse | Promise<HttpResponse>): HttpClient {
  return (request) => Promise.resolve(handler(request));
}

export function fakeClient(partial: Partial<YouTubeClient> & Pick<YouTubeClient, "id">): YouTubeClient {
  return {
    capabilities: { search: true, video: true, transcript: true },
    definitiveTranscript: partial.id === "innertube" || partial.id === "oembed",
    search: async () => [],
    getVideo: async (videoId) => video(partial.id, videoId),
    getTranscript: async () => null,
    ...partial,
  };
}

export function video(source: VideoMetadata["source"], videoId = "abcdefghijk"): VideoMetadata {
  return {
    videoId,
    title: `Title ${source}`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    channel: "Channel",
    published: "2020-01-01",
    description: "Description about notes and writing.",
    source,
  };
}

export function result(videoId: string): SearchResult {
  return { videoId, title: videoId, channel: "Channel", url: `https://www.youtube.com/watch?v=${videoId}` };
}

export function transcript(videoId: string): Transcript {
  return {
    videoId,
    language: "en",
    segments: [{ text: "hello notes", startMs: 0, durationMs: 1000 }],
    text: "hello notes",
  };
}
