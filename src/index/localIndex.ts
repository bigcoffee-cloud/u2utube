export interface IndexEntry {
  videoId: string;
  path: string;
  title: string;
  channel: string;
  keywords: string[];
  created: string;
}

export function upsertIndex(entries: IndexEntry[], entry: IndexEntry): IndexEntry[] {
  return [entry, ...entries.filter((existing) => existing.videoId !== entry.videoId)];
}

export function searchIndex(entries: IndexEntry[], query: string): IndexEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return entries.filter((entry) => {
    if (entry.videoId.toLowerCase() === needle) return true;
    if (entry.title.toLowerCase().includes(needle)) return true;
    if (entry.channel.toLowerCase().includes(needle)) return true;
    return entry.keywords.some((keyword) => keyword.toLowerCase().includes(needle));
  });
}

export function normalizeKeywordValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "[]") return [];
    return trimmed
      .split(/[,;\n]/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}
