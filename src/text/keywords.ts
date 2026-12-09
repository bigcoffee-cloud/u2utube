const STOPWORDS = new Set(
  `a an the and or but if then else of to for in on at by from with as is are was were be been being it this that these those i you we they he she them his her their our your not no yes do does did doing done can could should would will just than too very into over under about after before up down out so such own same other more most some any each few both because while during without within again further once here there when where why how what which who whom whose all also only own not nor so than too very s t don now d ll m o re ve y ain aren couldn didn doesn hadn hasn haven isn ma mightn mustn needn shan shouldn wasn weren won wouldn video youtube watch https http www com`.split(
    /\s+/,
  ),
);

const CJK = /[\u3400-\u9fff]/;

export interface WeightedText {
  text: string;
  weight: number;
}

export function extractKeywords(parts: WeightedText[], limit = 8): string[] {
  const scores = new Map<string, number>();
  const phrases = new Map<string, number>();
  const add = (bucket: Map<string, number>, token: string, weight: number) => {
    const key = token.toLowerCase();
    if (key.length < 2 || STOPWORDS.has(key)) return;
    if (/^\d+$/.test(key)) return;
    bucket.set(key, (bucket.get(key) ?? 0) + weight);
  };

  for (const part of parts) {
    const text = part.text || "";
    const accepted: string[] = [];
    for (const token of text.toLowerCase().match(/[a-z0-9][a-z0-9'+-]{1,}/g) ?? []) {
      const cleaned = token.replace(/^'+|'+$/g, "");
      add(scores, cleaned, part.weight);
      if (cleaned.length >= 2 && !STOPWORDS.has(cleaned) && !/^\d+$/.test(cleaned)) accepted.push(cleaned);
      else accepted.push("");
    }
    let previous = "";
    for (const token of accepted) {
      if (!token) {
        previous = "";
        continue;
      }
      if (previous) add(phrases, `${previous} ${token}`, part.weight);
      previous = token;
    }
    const chars = [...text].filter((char) => CJK.test(char));
    for (let i = 0; i < chars.length - 1; i++) {
      add(scores, chars[i] + chars[i + 1], part.weight);
    }
  }

  const ranked = (bucket: Map<string, number>) =>
    [...bucket.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([token]) => token);
  const words = ranked(scores).slice(0, limit);
  if (words.length >= limit) return words;
  const used = new Set(words);
  for (const phrase of ranked(phrases)) {
    if (used.has(phrase)) continue;
    words.push(phrase);
    if (words.length >= limit) break;
  }
  return words;
}

/** Significant words and phrases from the title and description only. */
export function keywordsFromTitleAndDescription(title: string, description: string, limit = 8): string[] {
  return extractKeywords(
    [
      { text: title, weight: 3 },
      { text: description, weight: 2 },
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
  const haystack = `${title}\n${description}`.toLowerCase();
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const raw of keywords) {
    const keyword = raw.trim().replace(/\s+/g, " ");
    if (!keyword || keyword.length > 80) continue;
    const tokens = keyword.toLowerCase().match(/[a-z0-9][a-z0-9'+-]{1,}|[\u3400-\u9fff]{2,}/g) ?? [];
    const significant = tokens.filter((token) => !STOPWORDS.has(token) && !/^\d+$/.test(token));
    if (significant.length === 0) continue;
    if (!significant.every((token) => haystack.includes(token))) continue;
    const id = keyword.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(keyword);
  }
  return kept;
}
