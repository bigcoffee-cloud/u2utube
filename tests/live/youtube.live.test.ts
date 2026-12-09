import { describe, expect, it } from "vitest";
import type { HttpClient } from "../../src/http/types";
import { Logger } from "../../src/logger";
import { InnertubeClient } from "../../src/youtube/innertubeClient";
import { OEmbedClient } from "../../src/youtube/oembed";
import { YoutubeiClient } from "../../src/youtube/youtubeiClient";

/**
 * Live checks use global fetch only in this test file. The plugin runtime
 * passes Obsidian requestUrl into the same client classes.
 */
function nodeHttp(): HttpClient {
  return async (request) => {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
    });
    const body = await response.arrayBuffer();
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key] = value;
    });
    return { status: response.status, headers, body };
  };
}

const log = new Logger(() => "Desktop", () => [], () => undefined);

describe("live YouTube", () => {
  it("reads oEmbed for the first YouTube video", async () => {
    const video = await new OEmbedClient(nodeHttp()).getVideo("jNQXAC9IVRw");
    expect(video.title).toBe("Me at the zoo");
    expect(video.channel.toLowerCase()).toContain("jawed");
    expect(video.source).toBe("oembed");
  });

  it("reads InnerTube metadata, search, and captions", async () => {
    const client = new InnertubeClient(nodeHttp(), log);
    const zoo = await client.getVideo("jNQXAC9IVRw");
    expect(zoo.title).toBe("Me at the zoo");
    const rick = await client.getVideo("dQw4w9WgXcQ");
    expect(rick.title.toLowerCase()).toContain("never gonna give you up");
    const results = await client.search("obsidian notes", { limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].videoId).toMatch(/^[a-zA-Z0-9_-]{11}$/);
    const captions = await client.getTranscript("dQw4w9WgXcQ");
    expect(captions?.segments.length ?? 0).toBeGreaterThan(3);
    expect(captions?.text.toLowerCase()).toMatch(/stranger|love|gonna/);
  });

  it("searches through youtubei.js", async () => {
    const results = await new YoutubeiClient(nodeHttp()).search("obsidian", { limit: 3 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].title.length).toBeGreaterThan(0);
  });
});
