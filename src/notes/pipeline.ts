import type { Logger } from "../logger";
import { errorMessage, friendlyError } from "../errors";
import { llmConfigured, type PluginSettings } from "../settings";
import { extractKeywords } from "../text/keywords";
import { extractiveSummary } from "../text/summary";
import { oneLine } from "../text/frontmatter";
import type { Transcript, VideoMetadata, YouTubeClient } from "../youtube/types";
import { parseVideoId } from "../youtube/videoId";
import { renderNote, type NoteDraft } from "./render";
import { completeChat, llmEndpoint, type LlmResult } from "../llm/client";
import type { HttpClient } from "../http/types";

export interface PipelineResult {
  videoId: string;
  metadata: VideoMetadata;
  transcript: Transcript | null;
  transcriptNotice: string;
  keywords: string[];
  summary: string;
  llmUsed: boolean;
  draft: NoteDraft;
  durationMs: number;
}

export interface PipelineDeps {
  client: YouTubeClient;
  http: HttpClient;
  settings: PluginSettings;
  platform: string;
  log: Logger;
  now?: () => Date;
}

export async function runPipeline(
  deps: PipelineDeps,
  input: string,
  options?: { videoId?: string },
): Promise<PipelineResult> {
  const started = Date.now();
  const videoId = options?.videoId ?? parseVideoId(input);
  if (!videoId) {
    throw new Error("That is not a YouTube video link or an 11-character video id.");
  }
  const metadata = await deps.client.getVideo(videoId);
  let transcript: Transcript | null = null;
  let transcriptNotice = "";
  try {
    transcript = await deps.client.getTranscript(videoId);
    if (!transcript) {
      transcriptNotice =
        "No captions are available for this video. Keywords and the summary use the title and description.";
    }
  } catch (err) {
    transcriptNotice = `Transcript could not be fetched (${errorMessage(err)}). Keywords and the summary use the title and description.`;
    deps.log.warn("transcript-missing", {
      client: "composite",
      videoId,
      downgrade: true,
      reason: errorMessage(err),
    });
  }

  const local = localSummary(metadata, transcript);
  let keywords = local.keywords;
  let summary = local.summary;
  let llmUsed = false;
  if (llmConfigured(deps.settings)) {
    try {
      const llm = await summarizeWithLlm(deps, metadata, transcript);
      if (llm.summary.trim()) summary = llm.summary.trim();
      if (llm.keywords.length > 0) keywords = llm.keywords.slice(0, 12);
      llmUsed = true;
      deps.log.info("llm-summary", { client: "llm", videoId, durationMs: Date.now() - started });
    } catch (err) {
      deps.log.warn("llm-downgrade", {
        client: "llm",
        videoId,
        downgrade: true,
        reason: errorMessage(err),
      });
      transcriptNotice = [transcriptNotice, `LLM summary failed (${friendlyError(err, deps.platform)}). Used local extraction.`]
        .filter(Boolean)
        .join(" ");
    }
  }

  const created = (deps.now ?? (() => new Date()))().toISOString();
  const draft = renderNote(
    {
      title: metadata.title,
      videoId: metadata.videoId,
      url: metadata.url,
      channel: metadata.channel,
      channelId: metadata.channelId,
      published: metadata.published ?? "",
      durationSeconds: metadata.durationSeconds,
      keywords,
      summary,
      created,
      source: metadata.source,
      hasTranscript: Boolean(transcript && transcript.segments.length > 0),
      thumbnailUrl: metadata.thumbnailUrl,
    },
    deps.settings.noteTemplate,
    transcript?.text ?? "",
    metadata.description ?? "",
  );

  const durationMs = Date.now() - started;
  deps.log.info("pipeline", {
    client: metadata.source,
    videoId,
    durationMs,
    llmUsed,
    hasTranscript: Boolean(transcript),
  });

  return { videoId, metadata, transcript, transcriptNotice, keywords, summary, llmUsed, draft, durationMs };
}

function localSummary(metadata: VideoMetadata, transcript: Transcript | null): { keywords: string[]; summary: string } {
  const keywords = extractKeywords(
    [
      { text: metadata.title, weight: 3 },
      { text: metadata.channel, weight: 2 },
      { text: metadata.description ?? "", weight: 2 },
      { text: transcript?.text ?? "", weight: 1 },
    ],
    8,
  );
  const sourceText = transcript?.text || metadata.description || "";
  const fallback = metadata.channel ? `${metadata.title} by ${metadata.channel}.` : metadata.title;
  const summary = extractiveSummary(sourceText, keywords, fallback);
  return { keywords, summary: oneLine(summary, 600) };
}

async function summarizeWithLlm(
  deps: PipelineDeps,
  metadata: VideoMetadata,
  transcript: Transcript | null,
): Promise<LlmResult> {
  const source = (transcript?.text || metadata.description || metadata.title).slice(0, 6000);
  const user = [
    `Title: ${metadata.title}`,
    `Channel: ${metadata.channel}`,
    `Description and transcript:`,
    source,
    `Return JSON with keys summary (plain text, under 80 words) and keywords (array of 5 to 8 short strings).`,
  ].join("\n");
  return completeChat(deps.http, {
    endpoint: llmEndpoint(deps.settings.llmBaseUrl),
    model: deps.settings.llmModel.trim(),
    apiKey: deps.settings.llmApiKey.trim(),
    messages: [
      {
        role: "system",
        content: "You write Obsidian notes. Reply with JSON only, no markdown fence: {\"summary\": string, \"keywords\": string[]}.",
      },
      { role: "user", content: user },
    ],
  });
}
