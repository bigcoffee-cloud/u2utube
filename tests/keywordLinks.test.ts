import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import { Logger } from "../src/logger";
import {
  followKeywordClick,
  keywordFromSearchHref,
  linkKeywordSection,
  renderKeywordLinks,
} from "../src/notes/keywordLinks";
import { runPipeline } from "../src/notes/pipeline";
import { findDuplicatePath } from "../src/notes/render";
import { DEFAULT_SETTINGS } from "../src/settings";
import { keywordsGroundedInTitleAndDescription } from "../src/text/keywords";
import { scriptedHttp } from "./helpers";
import type { YouTubeClient } from "../src/youtube/types";

const TITLE = "How to take Obsidian notes";
const DESCRIPTION = "A practical description about writing notes in Obsidian every day.";
const CHANNEL = "XylophoneChannel";
const TRANSCRIPT = "quantumflute appears only in the captions and nowhere else.";

function client(): YouTubeClient {
  return {
    id: "innertube",
    capabilities: { search: true, video: true, transcript: true },
    definitiveTranscript: true,
    async search(query) {
      return [
        {
          videoId: "bcdefghijkl",
          title: `Result for ${query}`,
          channel: "Other",
          url: "https://www.youtube.com/watch?v=bcdefghijkl",
        },
      ];
    },
    async getVideo(videoId) {
      return {
        videoId,
        title: TITLE,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        channel: CHANNEL,
        published: "2024-05-01",
        description: DESCRIPTION,
        durationSeconds: 90,
        source: "innertube",
      };
    },
    async getTranscript() {
      return {
        videoId: "abcdefghijk",
        language: "en",
        text: TRANSCRIPT,
        segments: [{ text: TRANSCRIPT, startMs: 0, durationMs: 1000 }],
      };
    },
  };
}

function assertGrounded(keywords: string[]): void {
  expect(keywords.length).toBeGreaterThan(0);
  expect(keywordsGroundedInTitleAndDescription(keywords, TITLE, DESCRIPTION)).toEqual(keywords);
  const blob = keywords.join(" ").toLowerCase();
  expect(blob).toContain("obsidian");
  expect(blob).toContain("notes");
  expect(blob).not.toContain("xylophonechannel");
  expect(blob).not.toContain("quantumflute");
}

function frontmatterOf(markdown: string): string {
  const end = markdown.indexOf("\n---\n", 3);
  return markdown.slice(0, end + 5);
}

describe("keyword links in a generated note", () => {
  it("renders title and description keywords as links that open YouTube search", async () => {
    const searches: string[] = [];
    const youtube = client();
    const result = await runPipeline(
      {
        client: {
          ...youtube,
          async search(query, options) {
            searches.push(query);
            return youtube.search(query, options);
          },
        },
        http: scriptedHttp(() => {
          throw new Error("network should not run");
        }),
        settings: { ...DEFAULT_SETTINGS, llmBaseUrl: "", llmModel: "", llmApiKey: "" },
        platform: "Android",
        log: new Logger(() => "Android", () => [], () => undefined),
        now: () => new Date("2026-12-07T00:00:00.000Z"),
      },
      "https://youtu.be/abcdefghijk",
    );

    assertGrounded(result.keywords);
    const frontmatter = frontmatterOf(result.draft.markdown);
    expect(frontmatter).not.toContain("obsidian://");
    expect(frontmatter).toContain("keywords:");
    for (const keyword of result.keywords) {
      expect(frontmatter).toContain(`  - "${keyword.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
    }
    const body = result.draft.markdown.slice(frontmatter.length);
    expect(body).toContain(renderKeywordLinks(result.keywords));

    const { document, window } = parseHTML("<!doctype html><html><body></body></html>");
    const preview = readingView(document, result.draft.markdown);
    document.body.appendChild(preview);
    const opened: string[] = [];
    preview.addEventListener(
      "click",
      (event: Event) => {
        if (followKeywordClick(event.target, (keyword) => opened.push(keyword))) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      true,
    );

    const anchors = Array.from(preview.querySelectorAll("a"));
    expect(anchors.length).toBe(result.keywords.length);
    for (const anchor of anchors) {
      const event = new window.Event("click", { bubbles: true, cancelable: true });
      anchor.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      const keyword = keywordFromSearchHref(anchor.getAttribute("href") ?? "");
      expect(keyword).toBeTruthy();
      const found = await youtube.search(keyword ?? "");
      expect(found[0].title).toContain(keyword ?? "");
      expect(findDuplicatePath([{ path: "YouTube Notes/existing.md", videoId: found[0].videoId }], found[0].videoId)).toBe(
        "YouTube Notes/existing.md",
      );
      expect(findDuplicatePath([], found[0].videoId)).toBeNull();
    }
    expect(opened).toEqual(result.keywords);
    expect(searches).toEqual([]);
    for (const keyword of opened) {
      const found = await youtube.search(keyword);
      searches.push(keyword);
      expect(found).toHaveLength(1);
    }
    expect(searches).toEqual(result.keywords);
  });
});

describe("existing notes", () => {
  it("makes a plain keyword line tappable without changing the file text", () => {
    const source = ["## Keywords", "obsidian, notes", ""].join("\n");
    const { document, window } = parseHTML("<!doctype html><html><body></body></html>");
    const preview = document.createElement("div");
    preview.innerHTML = "<h2>Keywords</h2><p>obsidian, notes</p><h2>Description</h2><p>A practical description about writing notes in Obsidian.</p>";
    document.body.appendChild(preview);
    linkKeywordSection(preview, { keywords: ["obsidian", "notes"], noteText: source, lineStart: 1 });

    const keywordLinks = Array.from(preview.querySelectorAll("a")).filter((anchor) =>
      (anchor.getAttribute("href") ?? "").includes("u2utube-search"),
    );
    expect(keywordLinks.map((anchor) => anchor.textContent)).toEqual(["obsidian", "notes"]);
    expect(preview.querySelector("h2 + p + h2 + p a")).toBeNull();
    expect(source).toBe(["## Keywords", "obsidian, notes", ""].join("\n"));

    const opened: string[] = [];
    preview.addEventListener(
      "click",
      (event: Event) => {
        if (followKeywordClick(event.target, (keyword) => opened.push(keyword))) event.preventDefault();
      },
      true,
    );
    keywordLinks[0].dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));
    expect(opened).toEqual(["obsidian"]);
  });

  it("links a keyword line under a Keywords heading when frontmatter no longer matches", () => {
    const { document } = parseHTML("<!doctype html><p>obsidian, notes</p>");
    const paragraph = document.querySelector("p");
    expect(paragraph).toBeTruthy();
    linkKeywordSection(paragraph as ParentNode, {
      noteText: "## Keywords\nobsidian, notes\n",
      lineStart: 1,
      keywords: ["edited-away"],
    });
    expect(Array.from(paragraph?.querySelectorAll("a") ?? []).map((anchor) => anchor.textContent)).toEqual([
      "obsidian",
      "notes",
    ]);
  });

  it("links a rendered keyword paragraph from frontmatter when the heading is a separate block", () => {
    const { document } = parseHTML("<!doctype html><p>obsidian, notes</p>");
    const paragraph = document.querySelector("p");
    expect(paragraph).toBeTruthy();
    linkKeywordSection(paragraph as ParentNode, { keywords: ["notes", "obsidian"] });
    expect(Array.from(paragraph?.querySelectorAll("a") ?? []).map((anchor) => anchor.getAttribute("data-keyword"))).toEqual([
      "obsidian",
      "notes",
    ]);
  });
});

function readingView(document: Document, markdown: string): HTMLElement {
  const root = document.createElement("div");
  const body = markdown.replace(/^---[\s\S]*?\n---\n/, "");
  for (const line of body.split("\n")) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const el = document.createElement(`h${heading[1].length}`);
      el.textContent = heading[2];
      root.appendChild(el);
      continue;
    }
    if (!line.trim()) continue;
    const paragraph = document.createElement("p");
    appendMarkdownLine(paragraph, line, document);
    root.appendChild(paragraph);
  }
  return root;
}

function appendMarkdownLine(paragraph: HTMLElement, line: string, document: Document): void {
  const pattern = /\[((?:\\.|[^\]\n])+)\]\((obsidian:\/\/u2utube-search\?keyword=[^)\s]+)\)/g;
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) paragraph.appendChild(document.createTextNode(line.slice(last, index)));
    const anchor = document.createElement("a");
    anchor.setAttribute("href", match[2]);
    anchor.textContent = match[1].replace(/\\([\\\[\]])/g, "$1");
    paragraph.appendChild(anchor);
    last = index + match[0].length;
  }
  if (last < line.length) paragraph.appendChild(document.createTextNode(line.slice(last)));
}
