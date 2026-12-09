export interface FrontmatterInput {
  title: string;
  videoId: string;
  url: string;
  channel: string;
  channelId?: string;
  published?: string;
  durationSeconds?: number;
  keywords: string[];
  summary: string;
  created: string;
  source: string;
  hasTranscript: boolean;
  thumbnailUrl?: string;
}

function yamlString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ").trim()}"`;
}

/**
 * Dataview reads these keys as properties. Every required field is always
 * present, using an empty string when YouTube did not provide a value.
 * Keywords are a YAML list, not a single comma-separated string.
 */
export function buildFrontmatter(input: FrontmatterInput): string {
  const lines = [
    "---",
    `title: ${yamlString(input.title)}`,
    `videoId: ${yamlString(input.videoId)}`,
    `url: ${yamlString(input.url)}`,
    `channel: ${yamlString(input.channel)}`,
    `channelId: ${yamlString(input.channelId ?? "")}`,
    `published: ${yamlString(input.published ?? "")}`,
    `duration: ${input.durationSeconds === undefined ? '""' : String(input.durationSeconds)}`,
    ...(input.keywords.length > 0
      ? ["keywords:", ...input.keywords.map((keyword) => `  - ${yamlString(keyword)}`)]
      : ["keywords: []"]),
    `summary: ${yamlString(input.summary)}`,
    `created: ${yamlString(input.created)}`,
    `source: ${yamlString(input.source)}`,
    `hasTranscript: ${input.hasTranscript ? "true" : "false"}`,
    `thumbnail: ${yamlString(input.thumbnailUrl ?? "")}`,
    "tags:",
    "  - youtube",
    "---",
    "",
  ];
  return lines.join("\n");
}

export function oneLine(text: string, max = 240): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trim()}…`;
}
