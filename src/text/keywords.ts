const STOPWORDS = new Set(
  `a an the and or but if then else of to for in on at by from with as is are was were be been being it this that these those i you we they he she them his her their our your not no yes do does did doing done can could should would will just than too very into over under about after before up down out so such own same other more most some any each few both because while during without within again further once here there when where why how what which who whom whose all also only own not nor so than too very s t don now d ll m o re ve y ain aren couldn didn doesn hadn hasn haven isn ma mightn mustn needn shan shouldn wasn weren won wouldn video youtube watch https http www com`.split(
    /\s+/,
  ),
);

const CJK = /[\u3400-\u9fff]/;

/** Tokens that come from URLs and affiliate parameters, not from the video topic. */
const LINK_JUNK = new Set(["youtu", "youtube", "bittly", "aff", "affiliate", "utm", "html", "htm", "php", "id", "cc"]);

const CALL_TO_ACTION = new Set([
  "下载",
  "下载器",
  "推荐",
  "订阅",
  "点赞",
  "转发",
  "分享",
  "链接",
  "点击",
  "官网",
  "主页",
  "subscribe",
  "download",
]);

const URL_PATTERN = /https?:\/\/[^\s<>()[\]]+/gi;
const SCHEMELESS_URL = /(?:^|[\s(])((?:www\.|youtu\.be\/|youtube\.com\/|m\.youtube\.com\/)[^\s<>()[\]]+)/gi;
const DOMAIN =
  /\b[a-z0-9][-a-z0-9]{0,62}\.(?:cc|com|net|org|io|ly|be|me|tv|cn|info|xyz|app|link|gg)\b(?:\/[^\s<>()[\]]*)?/gi;
const AFFILIATE_ASSIGN = /\b(?:aff_c|aff_id|aff_sub\d*|offer_id|offerid|utm_[a-z0-9_]+)\s*=\s*[^\s&#]*/gi;
const AFFILIATE_KEY = /\b(?:aff_c|aff_id|aff_sub\d*|offer_id|offerid|utm_[a-z0-9_]+)\b/gi;

/**
 * Drop URLs, domains, affiliate query parameters, and repeated link-list lines
 * so keyword scoring sees the title and the description's prose.
 */
export function keywordProse(text: string, channel = ""): string {
  const channelName = channel.trim();
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (isLinkLine(rawLine)) continue;
    let line = stripLinkNoise(rawLine);
    if (channelName.length >= 2) line = line.split(channelName).join(" ");
    line = line.replace(/[|｜]/g, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (CALL_TO_ACTION.has(line) || CALL_TO_ACTION.has(line.toLowerCase())) continue;
    const id = line.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(line);
  }
  return kept.join("\n");
}

function isLinkLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (!/https?:\/\/|youtu\.be\b|[a-z0-9][-a-z0-9]{0,62}\.(?:cc|com|ly|be)\b|aff_c|aff_id|offer_id/i.test(trimmed)) {
    return false;
  }
  return stripLinkNoise(trimmed).replace(/\s+/g, "").length < 8;
}

function stripLinkNoise(line: string): string {
  return line
    .replace(URL_PATTERN, " ")
    .replace(SCHEMELESS_URL, " ")
    .replace(DOMAIN, " ")
    .replace(AFFILIATE_ASSIGN, " ")
    .replace(AFFILIATE_KEY, " ")
    .replace(/[?&][a-z0-9_]+=[^\s&#]*/gi, " ");
}

export interface WeightedText {
  text: string;
  weight: number;
}

export function extractKeywords(parts: WeightedText[], limit = 8): string[] {
  const scores = new Map<string, number>();
  const phrases = new Map<string, number>();
  const add = (bucket: Map<string, number>, token: string, weight: number, hits: Map<string, number>) => {
    const key = token.toLowerCase().replace(/\s+/g, " ").trim();
    if (key.length < 2 || STOPWORDS.has(key) || LINK_JUNK.has(key)) return;
    if (/^\d+$/.test(key)) return;
    const hitKey = `${bucket === phrases ? "p:" : "w:"}${key}`;
    const seen = hits.get(hitKey) ?? 0;
    if (seen >= 2) return;
    hits.set(hitKey, seen + 1);
    bucket.set(key, (bucket.get(key) ?? 0) + weight);
  };

  for (const part of parts) {
    const text = part.text || "";
    const hits = new Map<string, number>();
    const accepted: string[] = [];
    for (const token of text.toLowerCase().match(/[a-z0-9][a-z0-9'+-]{1,}/g) ?? []) {
      const cleaned = token.replace(/^'+|'+$/g, "");
      add(scores, cleaned, part.weight, hits);
      if (cleaned.length >= 2 && !STOPWORDS.has(cleaned) && !LINK_JUNK.has(cleaned) && !/^\d+$/.test(cleaned)) {
        accepted.push(cleaned);
      } else accepted.push("");
    }
    let previous = "";
    for (const token of accepted) {
      if (!token) {
        previous = "";
        continue;
      }
      if (previous) add(phrases, `${previous} ${token}`, part.weight, hits);
      previous = token;
    }
    addVersionPhrases(text, part.weight, (token, weight) => add(scores, token, weight, hits));
    for (const chunk of text.split(/[^\u3400-\u9fff]+/)) {
      if (chunk.length >= 2 && chunk.length <= 8) add(scores, chunk, part.weight, hits);
      if (chunk.length > 8) {
        for (let i = 0; i < chunk.length - 1; i++) add(phrases, chunk.slice(i, i + 2), part.weight, hits);
      }
    }
  }

  const ranked = (bucket: Map<string, number>) =>
    [...bucket.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([token]) => token);
  const words = withoutBareVersionNames(ranked(scores)).slice(0, limit);
  if (words.length >= limit) return words;
  const used = new Set(words);
  for (const phrase of ranked(phrases)) {
    if (used.has(phrase)) continue;
    words.push(phrase);
    if (words.length >= limit) break;
  }
  return words;
}

function withoutBareVersionNames(keywords: string[]): string[] {
  const covered = new Set(
    keywords.filter((keyword) => / \d+$/.test(keyword)).map((keyword) => keyword.replace(/ \d+$/, "")),
  );
  return keywords.filter((keyword) => !covered.has(keyword));
}

function addVersionPhrases(text: string, weight: number, add: (token: string, weight: number) => void): void {
  const pattern = /([a-z][a-z0-9'+-]{1,})[\s]*(\d{1,4}(?:[\s]*[/,][\s]*\d{1,4})*)/gi;
  for (const match of text.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    if (STOPWORDS.has(name) || LINK_JUNK.has(name)) continue;
    const numbers = match[2].match(/\d{1,4}/g) ?? [];
    for (const num of numbers) add(`${name} ${num}`, weight + 3);
  }
}

/** Significant words and phrases from the title and description prose. */
export function keywordsFromTitleAndDescription(
  title: string,
  description: string,
  limit = 8,
  channel = "",
): string[] {
  return extractKeywords(
    [
      { text: keywordProse(title, channel), weight: 4 },
      { text: keywordProse(description, channel), weight: 2 },
    ],
    limit,
  );
}

/**
 * Keep LLM keywords whose significant words all occur in the title or
 * description. Channel-only and transcript-only phrases are dropped.
 */
export function keywordsGroundedInTitleAndDescription(
  keywords: string[],
  title: string,
  description: string,
): string[] {
  const haystack = keywordProse(`${title}\n${description}`).toLowerCase();
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const raw of keywords) {
    const keyword = raw.trim().replace(/\s+/g, " ");
    if (!keyword || keyword.length > 80) continue;
    const tokens = keyword.toLowerCase().match(/[a-z0-9][a-z0-9'+-]{1,}|[\u3400-\u9fff]{2,}/g) ?? [];
    const significant = tokens.filter((token) => !STOPWORDS.has(token) && !LINK_JUNK.has(token) && !/^\d+$/.test(token));
    if (significant.length === 0) continue;
    if (!significant.every((token) => haystack.includes(token))) continue;
    const id = keyword.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(keyword);
  }
  return kept;
}
