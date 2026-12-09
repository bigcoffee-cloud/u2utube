import { describe, expect, it } from "vitest";
import { Logger } from "../src/logger";
import { runPipeline } from "../src/notes/pipeline";
import { DEFAULT_SETTINGS } from "../src/settings";
import { buildFrontmatter } from "../src/text/frontmatter";
import { extractKeywords } from "../src/text/keywords";
import { extractiveSummary } from "../src/text/summary";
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
    expect(prompts[0]).toContain("title or description");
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
