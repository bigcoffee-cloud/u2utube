import { describe, expect, it, vi } from "vitest";
import { CachedYouTubeClient } from "../src/youtube/cachedClient";
import { CompositeYouTubeClient } from "../src/youtube/composite";
import { DataApiClient } from "../src/youtube/dataApi";
import { InnertubeClient } from "../src/youtube/innertubeClient";
import { Logger } from "../src/logger";
import { MemoryCache } from "../src/cache/store";
import { parseClockDuration, parseIso8601Duration, parseTimedText } from "../src/youtube/parse";
import { toFetch } from "../src/http/toFetch";
import { UserFacingError } from "../src/errors";
import { fakeClient, jsonResponse, result, scriptedHttp, textResponse, transcript, video } from "./helpers";

function logger(lines: string[] = []) {
  return new Logger(
    () => "Desktop",
    () => [],
    (line) => lines.push(line),
  );
}

describe("request adapter", () => {
  it("sends the call through the injected client and not global fetch", async () => {
    const seen: string[] = [];
    const http = scriptedHttp((request) => {
      seen.push(`${request.method} ${request.url}`);
      return jsonResponse(200, { ok: true });
    });
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn(() => {
      throw new Error("global fetch must not run");
    }) as typeof fetch;
    try {
      const response = await toFetch(http)("https://example.test/youtubei/v1/player?key=secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: "abcdefghijk" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(seen).toEqual(["POST https://example.test/youtubei/v1/player?key=secret"]);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("client fallback", () => {
  it("uses the API client first, then youtubei.js, then InnerTube, then oEmbed", async () => {
    const order: string[] = [];
    const data = fakeClient({
      id: "data-api",
      getVideo: async (id) => {
        order.push("data-api");
        throw new UserFacingError("api down");
      },
    });
    const youtubei = fakeClient({
      id: "youtubei",
      definitiveTranscript: false,
      getVideo: async () => {
        order.push("youtubei");
        throw new UserFacingError("parser failed");
      },
    });
    const innertube = fakeClient({
      id: "innertube",
      getVideo: async (id) => {
        order.push("innertube");
        return video("innertube", id);
      },
    });
    const oembed = fakeClient({
      id: "oembed",
      capabilities: { search: false, video: true, transcript: false },
      getVideo: async (id) => {
        order.push("oembed");
        return video("oembed", id);
      },
    });
    const lines: string[] = [];
    const client = new CompositeYouTubeClient({
      clients: [data, youtubei, innertube, oembed],
      log: logger(lines),
      notify: () => undefined,
    });
    const metadata = await client.getVideo("abcdefghijk");
    expect(metadata.source).toBe("innertube");
    expect(order).toEqual(["data-api", "youtubei", "innertube"]);
    expect(lines.some((line) => line.includes("client=data-api") && line.includes("downgrade=true"))).toBe(true);
    expect(lines.some((line) => line.includes("platform=Desktop"))).toBe(true);
  });

  it("notifies when oEmbed is the only metadata source", async () => {
    const notices: string[] = [];
    const client = new CompositeYouTubeClient({
      clients: [
        fakeClient({
          id: "youtubei",
          definitiveTranscript: false,
          getVideo: async () => {
            throw new UserFacingError("nope");
          },
        }),
        fakeClient({
          id: "innertube",
          getVideo: async () => {
            throw new UserFacingError("blocked");
          },
        }),
        fakeClient({
          id: "oembed",
          capabilities: { search: false, video: true, transcript: false },
          getVideo: async (id) => video("oembed", id),
        }),
      ],
      log: logger(),
      notify: (message) => notices.push(message),
    });
    const metadata = await client.getVideo("abcdefghijk");
    expect(metadata.source).toBe("oembed");
    expect(notices[0]).toMatch(/oEmbed/);
  });

  it("does not call the data API when that client is absent", async () => {
    const order: string[] = [];
    const client = new CompositeYouTubeClient({
      clients: [
        fakeClient({
          id: "youtubei",
          definitiveTranscript: false,
          search: async () => {
            order.push("youtubei");
            return [result("abcdefghijk")];
          },
        }),
        fakeClient({
          id: "innertube",
          search: async () => {
            order.push("innertube");
            return [];
          },
        }),
      ],
      log: logger(),
      notify: () => undefined,
    });
    const results = await client.search("notes");
    expect(results).toHaveLength(1);
    expect(order).toEqual(["youtubei"]);
  });
});

describe("InnerTube parser and client", () => {
  it("parses durations and timed text", () => {
    expect(parseClockDuration("14:44")).toBe(884);
    expect(parseClockDuration("2:01:55")).toBe(7315);
    expect(parseIso8601Duration("PT1H2M3S")).toBe(3723);
    const segments = parseTimedText(
      `<timedtext><body><p t="1360" d="1680">We&#39;re no strangers</p><p t="3000" d="1000"></p></body></timedtext>`,
    );
    expect(segments).toEqual([{ text: "We're no strangers", startMs: 1360, durationMs: 1680 }]);
  });

  it("recovers metadata from search when the player is blocked", async () => {
    const http = scriptedHttp((request) => {
      if (request.url.includes("/player")) {
        return jsonResponse(200, { playabilityStatus: { status: "LOGIN_REQUIRED" } });
      }
      return jsonResponse(200, {
        contents: {
          videoRenderer: {
            videoId: "jNQXAC9IVRw",
            title: { simpleText: "Me at the zoo" },
            shortBylineText: { simpleText: "jawed" },
            publishedTimeText: { simpleText: "21 years ago" },
            lengthText: { simpleText: "0:19" },
          },
        },
      });
    });
    const metadata = await new InnertubeClient(http, logger()).getVideo("jNQXAC9IVRw");
    expect(metadata.title).toBe("Me at the zoo");
    expect(metadata.channel).toBe("jawed");
    expect(metadata.durationSeconds).toBe(19);
    expect(metadata.source).toBe("innertube");
    expect(metadata.published).toBe("21 years ago");
  });

  it("reads a player response and a caption track", async () => {
    const http = scriptedHttp((request) => {
      if (request.url.includes("/player")) {
        return jsonResponse(200, {
          playabilityStatus: { status: "OK" },
          videoDetails: {
            videoId: "dQw4w9WgXcQ",
            title: "Never Gonna Give You Up",
            author: "Rick Astley",
            channelId: "UCuAXFkgsw1L7xaCfnd5JJOw",
            shortDescription: "A song",
            lengthSeconds: "213",
          },
          microformat: { playerMicroformatRenderer: { publishDate: "2009-10-25" } },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [{ baseUrl: "https://example.test/caption", languageCode: "en" }],
            },
          },
        });
      }
      return textResponse(200, `<text start="1.5" dur="2.0">We&#39;re no strangers to love</text>`);
    });
    const client = new InnertubeClient(http, logger());
    const metadata = await client.getVideo("dQw4w9WgXcQ");
    expect(metadata.title).toBe("Never Gonna Give You Up");
    expect(metadata.published).toBe("2009-10-25");
    expect(metadata.durationSeconds).toBe(213);
    const captions = await client.getTranscript("dQw4w9WgXcQ");
    expect(captions?.text).toContain("no strangers");
  });
});

describe("data API", () => {
  it("does not echo the API key in the error", async () => {
    const key = "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w";
    const http = scriptedHttp((request) => {
      expect(request.url).toContain(key);
      return jsonResponse(403, { error: { message: `bad key=${key}` } });
    });
    await expect(new DataApiClient(http, key).getVideo("abcdefghijk")).rejects.toThrowError(/key=\[redacted\]/);
  });
});

describe("cached client", () => {
  it("honors each TTL and skips caching oEmbed metadata", async () => {
    let now = 0;
    const cache = new MemoryCache();
    let videoCalls = 0;
    const inner = fakeClient({
      id: "innertube",
      getVideo: async (id) => {
        videoCalls += 1;
        return videoCalls === 1 ? video("innertube", id) : video("oembed", id);
      },
      search: async () => [result("abcdefghijk")],
      getTranscript: async (id) => transcript(id),
    });
    const client = new CachedYouTubeClient(inner, cache, () => now, true);
    await client.getVideo("abcdefghijk");
    await client.getVideo("abcdefghijk");
    expect(videoCalls).toBe(1);
    now += 24 * 60 * 60 * 1000;
    await client.getVideo("abcdefghijk");
    expect(videoCalls).toBe(2);

    const oembedInner = fakeClient({
      id: "oembed",
      capabilities: { search: false, video: true, transcript: false },
      getVideo: async (id) => {
        videoCalls += 1;
        return video("oembed", id);
      },
    });
    const oembedCached = new CachedYouTubeClient(oembedInner, new MemoryCache(), () => now, true);
    await oembedCached.getVideo("abcdefghijk");
    await oembedCached.getVideo("abcdefghijk");
    expect(videoCalls).toBe(4);
  });
});
