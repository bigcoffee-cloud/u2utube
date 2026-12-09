/**
 * Keyword links open the same YouTube search as "YouTube Note: Search YouTube".
 *
 * New notes store a real markdown link, so the keyword is tappable wherever
 * Obsidian renders or follows links. Existing notes stay on disk unchanged.
 * Reading view and live preview run `linkKeywordSection`, which turns a plain
 * keyword line into the same links. Source mode shows the markdown for new
 * notes and the original comma-separated text for notes already in the vault.
 */

export const KEYWORD_SEARCH_ACTION = "u2utube-search";

const HREF_PREFIX = `obsidian://${KEYWORD_SEARCH_ACTION}?keyword=`;

export function keywordSearchHref(keyword: string): string {
  return `${HREF_PREFIX}${encodeURIComponent(keyword)}`;
}

export function keywordFromSearchHref(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "obsidian:") return null;
  const action = url.hostname || url.pathname.replace(/^\/+/, "");
  if (action !== KEYWORD_SEARCH_ACTION) return null;
  const keyword = url.searchParams.get("keyword")?.trim() ?? "";
  return keyword || null;
}

export function renderKeywordLinks(keywords: string[]): string {
  return keywords
    .map((keyword) => {
      const label = keyword.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
      return `[${label}](${keywordSearchHref(keyword)})`;
    })
    .join(", ");
}

export function splitPlainKeywords(text: string): string[] {
  return text
    .split(/[,，、]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 0 && part.length <= 80 && !part.includes("]("));
}

export interface KeywordPreviewContext {
  /** Full note markdown, when the renderer can see it. */
  noteText?: string;
  /** 0-based start line of this rendered block inside `noteText`. */
  lineStart?: number;
  /** Frontmatter keywords. The body list is linked when it matches these. */
  keywords?: string[];
}

interface ClickableAnchor {
  getAttribute(name: string): string | null;
  closest(selector: string): ClickableAnchor | null;
}

/**
 * Reading view and live preview call this on each rendered block.
 * A plain "Keywords" line becomes anchors. Markdown links already in the
 * note are only marked for styling. The file is not rewritten.
 */
export function linkKeywordSection(root: ParentNode, context: KeywordPreviewContext = {}): void {
  decorateSearchAnchors(root);
  if (linkAfterKeywordHeadings(root)) return;

  const underHeading =
    context.noteText !== undefined && context.lineStart !== undefined
      ? isUnderKeywordHeading(context.noteText, context.lineStart)
      : false;
  const keywords = context.keywords ?? [];
  for (const block of candidateBlocks(root)) {
    if (underHeading) {
      linkPlainBlock(block);
      continue;
    }
    if (keywords.length > 0 && blockMatchesKeywords(block.textContent ?? "", keywords)) {
      linkPlainBlock(block);
    }
  }
}

export function followKeywordLink(href: string, openSearch: (keyword: string) => void): boolean {
  const keyword = keywordFromSearchHref(href);
  if (!keyword) return false;
  openSearch(keyword);
  return true;
}

/** Click handler shared by reading view and live preview. */
export function followKeywordClick(target: EventTarget | null, openSearch: (keyword: string) => void): boolean {
  const anchor = closestAnchor(target);
  if (!anchor) return false;
  const href = anchor.getAttribute("href");
  if (!href) return false;
  return followKeywordLink(href, openSearch);
}

function closestAnchor(target: EventTarget | null): ClickableAnchor | null {
  if (!target || typeof target !== "object") return null;
  const node = target as { closest?: unknown; parentElement?: unknown; getAttribute?: unknown };
  if (typeof node.closest === "function" && typeof node.getAttribute === "function") {
    const found = (node as ClickableAnchor).closest("a");
    return found;
  }
  const parent = node.parentElement;
  if (parent && typeof parent === "object" && typeof (parent as { closest?: unknown }).closest === "function") {
    return (parent as ClickableAnchor).closest("a");
  }
  return null;
}

function decorateSearchAnchors(root: ParentNode): void {
  root.querySelectorAll("a").forEach((anchor) => {
    const href = anchor.getAttribute("href") ?? "";
    if (!keywordFromSearchHref(href)) return;
    anchor.classList.add("u2utube-keyword");
  });
}

function linkAfterKeywordHeadings(root: ParentNode): boolean {
  let linked = false;
  root.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading) => {
    if ((heading.textContent ?? "").trim().toLowerCase() !== "keywords") return;
    const block = heading.nextElementSibling;
    if (!block) return;
    if (block.tagName === "UL" || block.tagName === "OL") {
      for (const child of Array.from(block.children)) {
        if (child.tagName !== "LI") continue;
        if (linkPlainBlock(child)) linked = true;
      }
      return;
    }
    if (linkPlainBlock(block)) linked = true;
  });
  return linked;
}

function candidateBlocks(root: ParentNode): Element[] {
  const blocks: Element[] = [];
  root.querySelectorAll("p, li").forEach((el) => {
    if (el.querySelector("p, li")) return;
    blocks.push(el);
  });
  if (blocks.length === 0 && isElement(root) && /^(P|LI|DIV)$/.test(root.tagName) && !root.querySelector("p, li, h1, h2, h3, h4, h5, h6")) {
    blocks.push(root);
  }
  return blocks;
}

function isElement(node: ParentNode): node is Element {
  return "tagName" in node;
}

function linkPlainBlock(block: Element): boolean {
  if (block.querySelector("a")) {
    decorateSearchAnchors(block);
    return false;
  }
  const text = block.textContent ?? "";
  if (!text.trim() || text.length > 500) return false;
  const keywords = splitPlainKeywords(text);
  if (keywords.length === 0 || keywords.length > 20) return false;
  const doc = block.ownerDocument;
  if (!doc) return false;
  while (block.firstChild) block.removeChild(block.firstChild);
  keywords.forEach((keyword, index) => {
    if (index > 0) block.appendChild(doc.createTextNode(", "));
    block.appendChild(keywordAnchor(doc, keyword));
  });
  return true;
}

function keywordAnchor(doc: Document, keyword: string): HTMLAnchorElement {
  const anchor = doc.createElement("a");
  anchor.setAttribute("href", keywordSearchHref(keyword));
  anchor.setAttribute("data-keyword", keyword);
  anchor.className = "u2utube-keyword";
  anchor.textContent = keyword;
  return anchor;
}

function blockMatchesKeywords(text: string, keywords: string[]): boolean {
  const parts = splitPlainKeywords(text);
  if (parts.length === 0 || parts.length !== keywords.length) return false;
  const wanted = new Map<string, number>();
  for (const keyword of keywords) {
    const id = keyword.trim().toLowerCase();
    wanted.set(id, (wanted.get(id) ?? 0) + 1);
  }
  for (const part of parts) {
    const id = part.toLowerCase();
    const count = wanted.get(id) ?? 0;
    if (count === 0) return false;
    wanted.set(id, count - 1);
  }
  for (const count of wanted.values()) {
    if (count !== 0) return false;
  }
  return true;
}

function isUnderKeywordHeading(noteText: string, lineStart: number): boolean {
  const lines = noteText.split(/\r?\n/);
  for (let i = Math.min(lineStart, lines.length) - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    return /^#{1,6}\s+keywords\s*$/i.test(line);
  }
  return false;
}
