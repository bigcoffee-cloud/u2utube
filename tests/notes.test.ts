import { describe, expect, it } from "vitest";
import { Logger } from "../src/logger";
import { runPipeline } from "../src/notes/pipeline";
import { DEFAULT_SETTINGS } from "../src/settings";
import { buildFrontmatter } from "../src/text/frontmatter";
import { extractKeywords, keywordsFromTitleAndDescription } from "../src/text/keywords";
import { extractiveSummary } from "../src/text/summary";
import { parseHTML } from "linkedom";
import { showFrontmatterThumbnail } from "../src/notes/thumbnail";
import { jsonResponse, scriptedHttp } from "./helpers";
import type { YouTubeClient } from "../src/youtube/types";

const SECRET = "sk-live-super-secret-value";

describe("keywords and summary without a transcript", () => {
  it("still produces keywords and a summary from the title and description", () => {
    const keywords = extractKeywords(
      [
        { text: "How to take Obsidian notes", weight: 3 },
        { text: "A practical description about writing notes in Obsidian.", weight: 2 },
        { text: "这是笔记", weight: 1 },
      ],
      8,
    );
    expect(keywords).toContain("obsidian");
    expect(keywords).toContain("notes");
    expect(keywords.some((keyword) => keyword === "这是" || keyword.includes("笔"))).toBe(true);
    expect(extractKeywords([{ text: "Obsidian notes", weight: 3 }], 8)).toContain("obsidian notes");
    const summary = extractiveSummary(
      "A practical description about writing notes in Obsidian. The second sentence is extra.",
      keywords,
      "How to take Obsidian notes by Ada.",
    );
    expect(summary.length).toBeGreaterThan(0);
    expect(summary.toLowerCase()).toContain("notes");
  });
});

describe("frontmatter", () => {
  it("includes the Dataview fields and quotes special characters", () => {
    const markdown = buildFrontmatter({
      title: 'Notes: "quoted"',
      videoId: "abcdefghijk",
      url: "https://www.youtube.com/watch?v=abcdefghijk",
      channel: "Ada",
      published: "2024-01-02",
      keywords: ["obsidian", "notes"],
      summary: "A summary",
      created: "2026-12-07T00:00:00.000Z",
      source: "innertube",
      hasTranscript: false,
    });
    for (const field of ["title:", "videoId:", "url:", "channel:", "published:", "keywords:", "created:"]) {
      expect(markdown).toContain(field);
    }
    expect(markdown).toContain('"Notes: \\"quoted\\""');
    expect(markdown).toContain('  - "obsidian"');
    expect(markdown.startsWith("---\n")).toBe(true);
  });
});

describe("pipeline", () => {
  it("builds a note without writing keys when captions are missing", async () => {
    const lines: string[] = [];
    const client: YouTubeClient = {
      id: "innertube",
      capabilities: { search: true, video: true, transcript: true },
      definitiveTranscript: true,
      async search() {
        return [];
      },
      async getVideo(videoId) {
        return {
          videoId,
          title: "How to take Obsidian notes",
          url: `https://www.youtube.com/watch?v=${videoId}`,
          channel: "Ada",
          published: "2024-05-01",
          description: "A practical description about writing notes in Obsidian every day.",
          durationSeconds: 90,
          source: "innertube",
        };
      },
      async getTranscript() {
        return null;
      },
    };
    const result = await runPipeline(
      {
        client,
        http: scriptedHttp(() => {
          throw new Error("network should not run");
        }),
        settings: {
          ...DEFAULT_SETTINGS,
          youtubeApiKey: SECRET,
          llmApiKey: SECRET,
          llmBaseUrl: "",
          llmModel: "",
        },
        platform: "Android",
        log: new Logger(
          () => "Android",
          () => [SECRET],
          (line) => lines.push(line),
        ),
        now: () => new Date("2026-12-07T00:00:00.000Z"),
      },
      "https://youtu.be/abcdefghijk",
    );
    expect(result.transcript).toBeNull();
    expect(result.keywords).toContain("obsidian");
    expect(result.keywords).toContain("notes");
    expect(result.keywords).not.toContain("ada");
    expect(result.draft.markdown).toContain("obsidian://u2utube-search?keyword=obsidian");
    expect(result.draft.markdown.split("\n---\n")[0]).not.toContain("obsidian://");
    expect(result.draft.markdown).toContain('  - "obsidian"');
    expect(result.summary.length).toBeGreaterThan(0);
    expect(result.draft.markdown).toContain("videoId:");
    expect(result.draft.markdown).toContain("abcdefghijk");
    expect(result.draft.markdown).toContain("hasTranscript: false");
    expect(result.draft.markdown).not.toContain(SECRET);
    expect(result.draft.fileName).toContain("abcdefghijk");
    expect(lines.join("\n")).not.toContain(SECRET);
    expect(result.transcriptNotice).toMatch(/No captions/);
  });

  it("asks the LLM for title and description keywords and drops transcript-only phrases", async () => {
    const prompts: string[] = [];
    const result = await runPipeline(pipelineDeps(scriptedHttp((request) => {
      prompts.push(request.body ?? "");
      return jsonResponse(200, {
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "A short summary about Obsidian notes.",
                keywords: ["Obsidian notes", "quantumflute", "writing"],
              }),
            },
          },
        ],
      });
    })), "abcdefghijk");
    expect(result.llmUsed).toBe(true);
    expect(result.keywords).toEqual(["Obsidian notes", "writing"]);
    expect(prompts[0]).toContain("How to take Obsidian notes");
    expect(prompts[0]).toContain("writing notes in Obsidian");
    expect(prompts[0]).toContain("prose of the description");
    expect(result.draft.markdown).toContain("obsidian://u2utube-search?keyword=Obsidian%20notes");
    expect(result.draft.markdown).toContain('  - "Obsidian notes"');
    expect(result.draft.frontmatter.keywords).not.toContain("quantumflute");
    expect(result.keywords).not.toContain("quantumflute");
  });

  it("falls back to title and description words when the LLM call fails", async () => {
    const result = await runPipeline(
      pipelineDeps(scriptedHttp(() => jsonResponse(400, { error: { message: "nope" } }))),
      "abcdefghijk",
    );
    expect(result.llmUsed).toBe(false);
    expect(result.keywords).toContain("obsidian");
    expect(result.keywords.join(" ")).not.toContain("quantumflute");
    expect(result.keywords.join(" ")).not.toContain("xylophonechannel");
    expect(result.transcriptNotice).toMatch(/title and description/);
    expect(result.draft.markdown).toContain("obsidian://u2utube-search?keyword=obsidian");
  });

  it("ignores LLM keywords that are not in the title or description", async () => {
    const result = await runPipeline(
      pipelineDeps(
        scriptedHttp(() =>
          jsonResponse(200, {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: "Summary from the model.",
                    keywords: ["quantumflute", "XylophoneChannel"],
                  }),
                },
              },
            ],
          }),
        ),
      ),
      "abcdefghijk",
    );
    expect(result.llmUsed).toBe(true);
    expect(result.keywords).toContain("obsidian");
    expect(result.keywords.join(" ").toLowerCase()).not.toContain("quantumflute");
    expect(result.keywords.join(" ").toLowerCase()).not.toContain("xylophone");
  });
});

const TITLE = "How to take Obsidian notes";
const DESCRIPTION = "A practical description about writing notes in Obsidian every day.";

const PROMO_TITLE = "禁用这个功能！Windows 10/11 秒变流畅，彻底告别卡顿臃肿，老旧电脑也能起飞！ | 零度解说";

function promoDescription(): string {
  const watch = "https://youtu.be/pw5DYaj65xo";
  const affiliate = "https://bittly.cc/win?aff_c=1&offer_id=99&aff_id=42";
  return [
    "下载器",
    "推荐",
    ...Array.from({ length: 24 }, () => watch),
    ...Array.from({ length: 12 }, () => affiliate),
    `推荐 ${affiliate}`,
    `下载器 ${watch}`,
    "aff_c=1 offer_id=99 aff_id=42",
    "bittly.cc",
  ].join("\n");
}

describe("promo-link descriptions", () => {
  it("keeps title topics and drops URL and affiliate fragments", () => {
    const keywords = keywordsFromTitleAndDescription(PROMO_TITLE, promoDescription(), 8, "零度解说");
    for (const junk of ["youtu", "aff", "id", "bittly", "cc", "下载", "推荐", "零度"]) {
      expect(keywords).not.toContain(junk);
    }
    expect(keywords).toContain("windows 10");
    expect(keywords).toContain("windows 11");
    expect(keywords.some((keyword) => /流畅|卡顿|臃肿|电脑|禁用/.test(keyword))).toBe(true);
    expect(keywords).toEqual([
      "windows 10",
      "windows 11",
      "彻底告别卡顿臃肿",
      "禁用这个功能",
      "秒变流畅",
      "老旧电脑也能起飞",
    ]);
  });

  it("shows the thumbnail as an image and does not summarize the link list", async () => {
    const thumbnail = "https://i.ytimg.com/vi/pw5DYaj65xo/hqdefault.jpg";
    const result = await runPipeline(
      {
        ...pipelineDeps(scriptedHttp(() => {
          throw new Error("network should not run");
        })),
        settings: { ...DEFAULT_SETTINGS, llmBaseUrl: "", llmModel: "", llmApiKey: "" },
        client: {
          ...pipelineDeps(scriptedHttp(() => jsonResponse(500, {}))).client,
          async getVideo(videoId) {
            return {
              videoId,
              title: PROMO_TITLE,
              url: `https://www.youtube.com/watch?v=${videoId}`,
              channel: "零度解说",
              description: promoDescription(),
              thumbnailUrl: thumbnail,
              source: "youtubei",
            };
          },
          async getTranscript() {
            return null;
          },
        },
      },
      "pw5DYaj65xo",
    );
    expect(result.llmUsed).toBe(false);
    expect(result.keywords).toContain("windows 10");
    expect(result.keywords).toContain("windows 11");
    expect(result.keywords.join(" ")).not.toMatch(/youtu|bittly|\baff\b|\bcc\b/);
    expect(result.summary).not.toMatch(/youtu\.be|bittly|aff_c/);
    expect(result.summary).toContain("Windows");
    const frontmatter = result.draft.markdown.slice(0, result.draft.markdown.indexOf("\n---\n", 3));
    expect(frontmatter).toContain(`thumbnail: "${thumbnail}"`);
    expect(result.draft.markdown).toContain(`![thumbnail](${thumbnail})`);
    const source = ["---", `thumbnail: "${thumbnail}"`, "---", "", "# Already generated", ""].join("\n");
    const { document } = parseHTML("<!doctype html><body><div><h1>Already generated</h1><p>Body</p></div></body>");
    const preview = document.querySelector("div");
    expect(preview).toBeTruthy();
    showFrontmatterThumbnail(preview?.firstElementChild as HTMLElement, thumbnail, source);
    expect(document.querySelector("img")?.getAttribute("src")).toBe(thumbnail);
    expect(document.querySelectorAll("img").length).toBe(1);
    showFrontmatterThumbnail(preview?.querySelector("p") as HTMLElement, thumbnail, source);
    expect(document.querySelectorAll("img").length).toBe(1);
    expect(source).toBe(["---", `thumbnail: "${thumbnail}"`, "---", "", "# Already generated", ""].join("\n"));
  });
});

function pipelineDeps(http: ReturnType<typeof scriptedHttp>) {
  const client: YouTubeClient = {
    id: "innertube",
    capabilities: { search: true, video: true, transcript: true },
    definitiveTranscript: true,
    async search() {
      return [];
    },
    async getVideo(videoId) {
      return {
        videoId,
        title: TITLE,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        channel: "XylophoneChannel",
        published: "2024-05-01",
        description: DESCRIPTION,
        source: "innertube",
      };
    },
    async getTranscript() {
      return {
        videoId: "abcdefghijk",
        language: "en",
        text: "quantumflute appears only in the captions.",
        segments: [{ text: "quantumflute appears only in the captions.", startMs: 0, durationMs: 1000 }],
      };
    },
  };
  return {
    client,
    http,
    settings: {
      ...DEFAULT_SETTINGS,
      llmBaseUrl: "https://llm.example/v1",
      llmModel: "test-model",
      llmApiKey: SECRET,
    },
    platform: "Desktop",
    log: new Logger(() => "Desktop", () => [SECRET], () => undefined),
    now: () => new Date("2026-12-07T00:00:00.000Z"),
  };
}
