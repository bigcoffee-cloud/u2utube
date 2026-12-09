import { describe, expect, it } from "vitest";
import { MemoryCache } from "../src/cache/store";
import { CACHE_TTL, isFresh } from "../src/cache/ttl";
import { buildCommands, REQUIRED_COMMAND_NAMES, registerCommands } from "../src/commands";
import { friendlyError, UserFacingError } from "../src/errors";
import { Logger, LOG_PREFIX, redactSecrets } from "../src/logger";
import { parseLlmJson, llmEndpoint } from "../src/llm/client";
import { normalizeKeywordValue, searchIndex, upsertIndex } from "../src/index/localIndex";
import { findDuplicatePath } from "../src/notes/render";
import { capabilityReport, platformLabel } from "../src/platform";
import { parseVideoId } from "../src/youtube/videoId";
import manifest from "../manifest.json";

describe("platform", () => {
  it("labels Android, other mobile, and desktop", () => {
    expect(platformLabel({ isDesktop: false, isMobile: true, isAndroid: true, isIos: false })).toBe("Android");
    expect(platformLabel({ isDesktop: false, isMobile: true, isAndroid: false, isIos: true })).toBe("Mobile");
    expect(platformLabel({ isDesktop: true, isMobile: false, isAndroid: false, isIos: false })).toBe("Desktop");
  });

  it("reports mobile-safe capabilities", () => {
    const report = capabilityReport({ isDesktop: false, isMobile: true, isAndroid: true, isIos: false });
    expect(report.isDesktopOnly).toBe(false);
    expect(report.network).toBe("requestUrl");
    expect(report.ui).toBe("Modal/Notice/SettingTab");
    expect(report.childProcess).toBe(false);
    expect(report.nodeFs).toBe(false);
    expect(report.electron).toBe(false);
  });
});

describe("manifest", () => {
  it("declares mobile support", () => {
    expect(manifest.id).toBe("u2utube");
    expect(manifest.name).toBe("u2utube");
    expect(manifest.isDesktopOnly).toBe(false);
  });
});

describe("video ids", () => {
  it("parses common YouTube URL shapes", () => {
    expect(parseVideoId("abcdefghijk")).toBe("abcdefghijk");
    expect(parseVideoId("https://www.youtube.com/watch?v=abcdefghijk&t=3")).toBe("abcdefghijk");
    expect(parseVideoId("https://youtu.be/abcdefghijk")).toBe("abcdefghijk");
    expect(parseVideoId("https://m.youtube.com/shorts/abcdefghijk")).toBe("abcdefghijk");
    expect(parseVideoId("https://www.youtube.com/embed/abcdefghijk")).toBe("abcdefghijk");
    expect(parseVideoId("https://www.youtube.com/live/abcdefghijk")).toBe("abcdefghijk");
    expect(parseVideoId("https://www.youtube.com/playlist?list=PL123")).toBeNull();
    expect(parseVideoId("not a url")).toBeNull();
  });
});

describe("commands", () => {
  it("registers the five self-check commands", () => {
    const commands = buildCommands({
      generate() {},
      search() {},
      searchIndex() {},
      followUp() {},
      testConnection() {},
      testTranscript() {},
      validateLlm() {},
      dryRun() {},
      platformInfo() {},
    });
    const names = commands.map((command) => command.name);
    for (const required of REQUIRED_COMMAND_NAMES) expect(names).toContain(required);
    const added: string[] = [];
    registerCommands((command) => added.push(command.name), commands);
    expect(added).toEqual(names);

    const warnings: string[] = [];
    expect(() =>
      registerCommands(
        () => undefined,
        commands.filter((command) => command.name !== REQUIRED_COMMAND_NAMES[0]),
        (message) => warnings.push(message),
      ),
    ).not.toThrow();
    expect(warnings).toEqual([`Missing command ${REQUIRED_COMMAND_NAMES[0]}`]);
  });

  it("does not throw when addCommand prefixes id and name", () => {
    const commands = buildCommands({
      generate() {},
      search() {},
      searchIndex() {},
      followUp() {},
      testConnection() {},
      testTranscript() {},
      validateLlm() {},
      dryRun() {},
      platformInfo() {},
    });
    const warnings: string[] = [];
    const registered: Array<{ id: string; name: string }> = [];
    expect(() =>
      registerCommands(
        (command) => {
          // Plugin.addCommand mutates the object and returns it prefixed.
          command.id = `u2utube:${command.id}`;
          command.name = `u2utube: ${command.name}`;
          registered.push({ id: command.id, name: command.name });
        },
        commands,
        (message) => warnings.push(message),
      ),
    ).not.toThrow();
    expect(warnings).toEqual([]);
    expect(registered).toHaveLength(commands.length);
    for (const required of REQUIRED_COMMAND_NAMES) {
      expect(registered.map((command) => command.name)).toContain(`u2utube: ${required}`);
    }
    expect(registered.map((command) => command.id)).toContain("u2utube:youtube-note-test-connection");
  });
});

describe("cache TTL", () => {
  it("uses 24h metadata, 1h search, and 7d transcripts", () => {
    expect(CACHE_TTL.metadataMs).toBe(24 * 60 * 60 * 1000);
    expect(CACHE_TTL.searchMs).toBe(60 * 60 * 1000);
    expect(CACHE_TTL.transcriptMs).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("expires entries on the same clock for desktop and mobile", async () => {
    let now = 1_000_000;
    const cache = new MemoryCache();
    await cache.set("meta:abc", { title: "A" }, now);
    expect(await cache.get("meta:abc", CACHE_TTL.metadataMs, now + 1000)).toEqual({ title: "A" });
    expect(isFresh(now, CACHE_TTL.searchMs, now + CACHE_TTL.searchMs - 1)).toBe(true);
    expect(isFresh(now, CACHE_TTL.searchMs, now + CACHE_TTL.searchMs)).toBe(false);
    expect(await cache.get("meta:abc", CACHE_TTL.metadataMs, now + CACHE_TTL.metadataMs)).toBeUndefined();
  });
});

describe("logging and redaction", () => {
  it("prefixes lines and never leaves keys in the text", () => {
    const secret = "sk-live-super-secret-value";
    const apiKey = "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w";
    const lines: string[] = [];
    const logger = new Logger(
      () => "Android",
      () => [secret, apiKey],
      (line) => lines.push(line),
    );
    logger.info("getVideo", {
      client: "innertube",
      durationMs: 42,
      reason: `failed key=${apiKey} Authorization: Bearer ${secret}`,
    });
    expect(lines[0].startsWith(LOG_PREFIX)).toBe(true);
    expect(lines[0]).toContain("platform=Android");
    expect(lines[0]).toContain("client=innertube");
    expect(lines[0]).toContain("durationMs=42");
    expect(lines[0]).not.toContain(secret);
    expect(lines[0]).not.toContain(apiKey);
    expect(redactSecrets(`Bearer ${secret}`, [])).toBe("Bearer [redacted]");
  });
});

describe("dedup and local index", () => {
  it("finds an existing note by videoId and does not add a second index row", () => {
    expect(findDuplicatePath([{ path: "YouTube Notes/a.md", videoId: "abcdefghijk" }], "abcdefghijk")).toBe(
      "YouTube Notes/a.md",
    );
    expect(findDuplicatePath([{ path: "Other/b.md", videoId: "otherother1" }], "abcdefghijk")).toBeNull();
    const first = upsertIndex([], {
      videoId: "abcdefghijk",
      path: "a.md",
      title: "Notes",
      channel: "Ada",
      keywords: ["obsidian", "notes"],
      created: "2026-01-01T00:00:00.000Z",
    });
    const second = upsertIndex(first, { ...first[0], path: "b.md", title: "Notes updated" });
    expect(second).toHaveLength(1);
    expect(second[0].path).toBe("b.md");
    expect(searchIndex(second, "obsidian").map((entry) => entry.videoId)).toEqual(["abcdefghijk"]);
    expect(normalizeKeywordValue([" one ", "two"])).toEqual(["one", "two"]);
  });
});

describe("errors", () => {
  it("adds a retry hint on mobile timeouts without changing the desktop message", () => {
    const err = new UserFacingError("www.youtube.com/youtubei/v1/player timed out after 20s.", { retryable: true });
    expect(friendlyError(err, "Desktop")).not.toContain("mobile network");
    expect(friendlyError(err, "Android")).toContain("Retry");
  });
});

describe("llm helpers", () => {
  it("joins the chat path once and parses fenced JSON", () => {
    expect(llmEndpoint("https://example.com/v1/")).toBe("https://example.com/v1/chat/completions");
    expect(llmEndpoint("https://example.com/v1/chat/completions")).toBe("https://example.com/v1/chat/completions");
    const parsed = parseLlmJson('```json\n{"summary":"Hello","keywords":["notes","obsidian"]}\n```');
    expect(parsed.summary).toBe("Hello");
    expect(parsed.keywords).toEqual(["notes", "obsidian"]);
  });
});
