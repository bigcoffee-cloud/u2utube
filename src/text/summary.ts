function sentencesOf(text: string): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/(?<=[.!?。！？])\s+/);
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/**
 * Extractive summary used when no LLM is configured, or when the LLM call fails.
 * Always returns a non-empty string when `fallback` is non-empty.
 */
export function extractiveSummary(text: string, keywords: string[], fallback: string, maxChars = 480): string {
  const sentences = sentencesOf(text);
  if (sentences.length === 0) return fallback.trim();
  const keys = new Set(keywords.map((keyword) => keyword.toLowerCase()));
  const ranked = sentences.map((sentence, index) => {
    const tokens = sentence.toLowerCase().match(/[a-z0-9\u3400-\u9fff'+-]+/g) ?? [];
    const hits = tokens.reduce((sum, token) => sum + (keys.has(token) ? 1 : 0), 0);
    const lead = index < 2 ? 0.5 : 0;
    return { sentence, index, score: hits + lead };
  });
  const picked = [...ranked]
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence);
  let summary = picked.join(" ");
  if (summary.length > maxChars) summary = `${summary.slice(0, maxChars - 1).trim()}…`;
  return summary || fallback.trim();
}
