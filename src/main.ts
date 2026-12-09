import { Notice, Platform, Plugin, TFile } from "obsidian";
import { MemoryCache, VaultFolderCache, type CacheStore } from "./cache/store";
import type { CacheRecord } from "./cache/ttl";
import { buildCommands, registerCommands } from "./commands";
import { errorMessage, friendlyError } from "./errors";
import { createObsidianHttp } from "./http/obsidianHttp";
import { normalizeKeywordValue, searchIndex, upsertIndex, type IndexEntry } from "./index/localIndex";
import { Logger } from "./logger";
import { validateLlm } from "./llm/client";
import { KEYWORD_SEARCH_ACTION, followKeywordClick, linkKeywordSection } from "./notes/keywordLinks";
import { showFrontmatterThumbnail } from "./notes/thumbnail";
import { runPipeline, type PipelineResult } from "./notes/pipeline";
import { findDuplicatePath, safeVaultFolder, type NoteFileRef } from "./notes/render";
import { ensureFolder } from "./notes/vault";
import { capabilityReport, platformLabel, type PlatformFlags } from "./platform";
import { DEFAULT_SETTINGS, secretValues, type PluginSettings } from "./settings";
import { YouTubeSettingTab } from "./ui/settingsTab";
import { ChoiceModal, ReportModal, ResultModal, TextPromptModal } from "./ui/modals";
import { CachedYouTubeClient } from "./youtube/cachedClient";
import { CompositeYouTubeClient } from "./youtube/composite";
import { DataApiClient } from "./youtube/dataApi";
import { InnertubeClient } from "./youtube/innertubeClient";
import { OEmbedClient } from "./youtube/oembed";
import type { YouTubeClient } from "./youtube/types";
import { YoutubeiClient } from "./youtube/youtubeiClient";

interface PersistedData {
  settings: PluginSettings;
  cache: Record<string, CacheRecord<unknown>>;
  index: IndexEntry[];
}

export default class YouTubeNotePlugin extends Plugin {
  settings: PluginSettings = { ...DEFAULT_SETTINGS };
  private persisted: PersistedData = { settings: this.settings, cache: {}, index: [] };
  private readonly memoryCache = new MemoryCache(async (records) => {
    this.persisted.cache = records;
    await this.saveData(this.persisted);
  });
  private readonly logger = new Logger(
    () => this.platformName(),
    () => secretValues(this.settings),
  );

  async onload(): Promise<void> {
    await this.loadPersisted();
    this.addSettingTab(new YouTubeSettingTab(this.app, this));
    this.addRibbonIcon("video", "u2utube", () => this.openGenerate());
    registerCommands(
      (command) => this.addCommand(command),
      buildCommands({
        generate: () => this.openGenerate(),
        search: () => this.openSearch(),
        searchIndex: () => this.openIndexSearch(),
        followUp: () => this.openFollowUp(),
        testConnection: () => void this.testConnection(),
        testTranscript: () => this.openTranscriptTest(),
        validateLlm: () => void this.validateLlm(),
        dryRun: () => this.openDryRun(),
        platformInfo: () => this.showPlatformInfo(),
      }),
      (message) => this.logger.warn("commands", { reason: message }),
    );
    this.registerObsidianProtocolHandler(KEYWORD_SEARCH_ACTION, (params) => {
      const keyword = typeof params.keyword === "string" ? params.keyword.trim() : "";
      if (keyword) this.openSearch(keyword);
    });
    this.registerMarkdownPostProcessor((el, ctx) => {
      const info = ctx.getSectionInfo(el);
      linkKeywordSection(el, {
        noteText: info?.text,
        lineStart: info?.lineStart,
        keywords: normalizeKeywordValue(ctx.frontmatter?.keywords),
      });
      showFrontmatterThumbnail(el, ctx.frontmatter?.thumbnail, info?.text);
    });
    this.registerDomEvent(
      document,
      "click",
      (evt) => {
        if (followKeywordClick(evt.target, (keyword) => this.openSearch(keyword))) {
          evt.preventDefault();
          evt.stopPropagation();
        }
      },
      { capture: true },
    );
    this.logger.info("load", { client: "none" });
  }

  async saveSettings(): Promise<void> {
    this.persisted.settings = this.settings;
    await this.saveData(this.persisted);
  }

  private async loadPersisted(): Promise<void> {
    const raw = (await this.loadData()) as Partial<PersistedData> | null;
    const stored = raw && typeof raw === "object" ? raw.settings : undefined;
    this.settings = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
    this.persisted = {
      settings: this.settings,
      cache: raw?.cache && typeof raw.cache === "object" ? raw.cache : {},
      index: Array.isArray(raw?.index) ? raw.index : [],
    };
    this.memoryCache.load(this.persisted.cache);
  }

  private flags(): PlatformFlags {
    return {
      isDesktop: Platform.isDesktopApp,
      isMobile: Platform.isMobile,
      isAndroid: Platform.isAndroidApp,
      isIos: Platform.isIosApp,
    };
  }

  private platformName(): string {
    return platformLabel(this.flags());
  }

  private notify(message: string): void {
    new Notice(message, 8000);
  }

  private cacheStore(): CacheStore {
    const folder = safeVaultFolder(this.settings.cacheFolder);
    if (!folder) return this.memoryCache;
    return new VaultFolderCache(
      {
        read: (path) => this.app.vault.adapter.read(path),
        write: async (path, data) => {
          await ensureFolder(this.app.vault, folder);
          await this.app.vault.adapter.write(path, data);
        },
      },
      folder,
    );
  }

  private makeClient(writeCache: boolean): YouTubeClient {
    const http = createObsidianHttp();
    const clients: YouTubeClient[] = [];
    if (this.settings.youtubeApiKey.trim()) {
      clients.push(new DataApiClient(http, this.settings.youtubeApiKey.trim()));
    }
    clients.push(new YoutubeiClient(http));
    clients.push(new InnertubeClient(http, this.logger));
    clients.push(new OEmbedClient(http));
    const composite = new CompositeYouTubeClient({
      clients,
      log: this.logger,
      notify: (message) => this.notify(message),
    });
    return new CachedYouTubeClient(composite, this.cacheStore(), () => Date.now(), writeCache);
  }

  private videoFiles(): NoteFileRef[] {
    return this.app.vault.getMarkdownFiles().map((file) => {
      const raw = this.app.metadataCache.getFileCache(file)?.frontmatter?.videoId;
      return { path: file.path, videoId: raw == null || raw === "" ? undefined : String(raw) };
    });
  }

  private openGenerate(): void {
    const modal = new TextPromptModal(this.app, {
      title: "Generate YouTube note",
      placeholder: "Paste a YouTube URL or video id",
      buttonLabel: "Generate",
      onSubmit: (value) => {
        modal.setStatus("Working…");
        void this.generateFromInput(value, false).then(
          () => modal.close(),
          (err: unknown) => {
            const message = `YouTube Note: ${friendlyError(err, this.platformName())}`;
            this.notify(message);
            modal.setStatus(`${message}\n\nTap Generate to retry.`);
          },
        );
      },
    });
    modal.open();
  }

  private openDryRun(): void {
    const modal = new TextPromptModal(this.app, {
      title: "Dry run generate",
      placeholder: "YouTube URL or video id",
      buttonLabel: "Run",
      onSubmit: (value) => {
        modal.setStatus("Working… nothing will be written.");
        void this.generateFromInput(value, true).then(
          (result) => {
            modal.close();
            new ReportModal(this.app, "YouTube Note: Dry Run", formatDryRun(result, this.platformName())).open();
          },
          (err: unknown) => {
            const message = `YouTube Note: ${friendlyError(err, this.platformName())}`;
            this.notify(message);
            modal.setStatus(`${message}\n\nTap Run to retry.`);
          },
        );
      },
    });
    modal.open();
  }

  private openSearch(initialQuery = ""): void {
    const modal = new ResultModal(
      this.app,
      "Search YouTube",
      "Keywords",
      (query, current) => {
        if (!query) {
          current.setStatus("Enter a search.");
          return;
        }
        current.setStatus("Searching…");
        void this.makeClient(true)
          .search(query, { limit: this.settings.searchLimit })
          .then(
            (results) => {
              current.setStatus(results.length ? `${results.length} result(s). Tap one to generate a note.` : "No results.");
              current.setResults(
                results.map((result) => ({
                  title: result.title,
                  meta: [result.channel, result.publishedText, result.videoId].filter(Boolean).join(" · "),
                  onChoose: () => {
                    current.setStatus(`Generating ${result.videoId}…`);
                    void this.generateFromInput(result.videoId, false).then(
                      () => current.close(),
                      (err: unknown) => {
                        const message = `YouTube Note: ${friendlyError(err, this.platformName())}`;
                        this.notify(message);
                        current.setStatus(`${message}\n\nTap the result to retry.`);
                      },
                    );
                  },
                })),
              );
            },
            (err: unknown) => {
              const message = `YouTube Note: ${friendlyError(err, this.platformName())}`;
              this.notify(message);
              current.setStatus(`${message}\n\nTap Search to retry.`);
            },
          );
      },
      initialQuery,
    );
    modal.open();
  }

  private openIndexSearch(): void {
    const modal = new ResultModal(this.app, "Search local index", "Keyword, title, or video id", (query, current) => {
      const hits = searchIndex(this.persisted.index, query);
      current.setStatus(hits.length ? `${hits.length} note(s).` : "No indexed notes match.");
      current.setResults(
        hits.map((hit) => ({
          title: hit.title,
          meta: `${hit.channel} · ${hit.videoId}`,
          onChoose: () => void this.openPath(hit.path),
        })),
      );
    });
    modal.open();
  }

  private openFollowUp(): void {
    const file = this.app.workspace.getActiveFile();
    if (!file) {
      this.notify("YouTube Note: Open a note first.");
      return;
    }
    const keywords = normalizeKeywordValue(this.app.metadataCache.getFileCache(file)?.frontmatter?.keywords);
    if (keywords.length === 0) {
      this.notify("YouTube Note: This note has no keywords in frontmatter.");
      return;
    }
    new ChoiceModal(
      this.app,
      "Follow up a keyword",
      keywords.map((keyword) => ({
        label: keyword,
        meta: "Search YouTube",
        onChoose: () => this.openSearch(keyword),
      })),
    ).open();
  }

  private openTranscriptTest(): void {
    const modal = new TextPromptModal(this.app, {
      title: "Test transcript",
      placeholder: "Video id, for example dQw4w9WgXcQ",
      buttonLabel: "Fetch",
      onSubmit: (value) => {
        modal.setStatus("Fetching captions…");
        void this.makeClient(true)
          .getTranscript(value.trim())
          .then(
            (transcript) => {
              if (!transcript) {
                const message = "YouTube Note: No captions for that video.";
                this.notify(message);
                modal.setStatus(message);
                return;
              }
              const preview = transcript.segments
                .slice(0, 8)
                .map((segment) => segment.text)
                .join("\n");
              modal.close();
              new ReportModal(
                this.app,
                "YouTube Note: Test Transcript",
                `Platform: ${this.platformName()}\nSegments: ${transcript.segments.length}\nLanguage: ${transcript.language ?? ""}\n\n${preview}`,
              ).open();
            },
            (err: unknown) => {
              const message = `YouTube Note: ${friendlyError(err, this.platformName())}`;
              this.notify(message);
              modal.setStatus(`${message}\n\nTap Fetch to retry.`);
            },
          );
      },
    });
    modal.open();
  }

  private async testConnection(): Promise<void> {
    const lines = [`Platform: ${this.platformName()}`];
    const http = createObsidianHttp();
    if (this.settings.youtubeApiKey.trim()) {
      const started = Date.now();
      try {
        const video = await new DataApiClient(http, this.settings.youtubeApiKey.trim()).getVideo("dQw4w9WgXcQ");
        lines.push(`Data API: ok in ${Date.now() - started} ms — ${video.title}`);
        this.logger.info("test-connection", { client: "data-api", durationMs: Date.now() - started });
      } catch (err) {
        lines.push(`Data API: failed — ${friendlyError(err, this.platformName())}`);
        this.logger.warn("test-connection", {
          client: "data-api",
          durationMs: Date.now() - started,
          downgrade: true,
          reason: errorMessage(err),
        });
      }
    } else {
      lines.push("Data API: skipped (no API key). InnerTube is the zero-config path.");
    }

    const innertubeStarted = Date.now();
    try {
      const results = await new InnertubeClient(http, this.logger).search("obsidian", { limit: 1 });
      lines.push(`InnerTube: ok in ${Date.now() - innertubeStarted} ms — ${results.length} search result(s).`);
      this.logger.info("test-connection", { client: "innertube", durationMs: Date.now() - innertubeStarted });
    } catch (err) {
      lines.push(`InnerTube: failed — ${friendlyError(err, this.platformName())}`);
      this.logger.warn("test-connection", {
        client: "innertube",
        durationMs: Date.now() - innertubeStarted,
        downgrade: true,
        reason: errorMessage(err),
      });
    }
    this.notify(`YouTube Note: Test connection finished on ${this.platformName()}.`);
    new ReportModal(this.app, "YouTube Note: Test Connection", lines.join("\n")).open();
  }

  private async validateLlm(): Promise<void> {
    const { llmBaseUrl, llmModel, llmApiKey } = this.settings;
    if (!llmBaseUrl.trim() || !llmModel.trim() || !llmApiKey.trim()) {
      this.notify("YouTube Note: LLM is not configured. Local keyword and summary extraction will be used.");
      return;
    }
    const started = Date.now();
    try {
      const raw = await validateLlm(createObsidianHttp(), llmBaseUrl, llmModel, llmApiKey);
      if (!/ok/i.test(raw)) {
        throw new Error("The model replied, but the reply did not contain OK.");
      }
      this.logger.info("validate-llm", { client: "llm", durationMs: Date.now() - started });
      this.notify(`YouTube Note: LLM responded OK in ${Date.now() - started} ms.`);
    } catch (err) {
      this.logger.warn("validate-llm", {
        client: "llm",
        durationMs: Date.now() - started,
        downgrade: true,
        reason: errorMessage(err),
      });
      this.notify(`YouTube Note: LLM check failed. ${friendlyError(err, this.platformName())}`);
    }
  }

  private showPlatformInfo(): void {
    const report = capabilityReport(this.flags());
    const lines = [
      `Platform: ${report.platform}`,
      `isDesktopOnly: ${report.isDesktopOnly}`,
      `Network: ${report.network}`,
      `Files: ${report.files}`,
      `UI: ${report.ui}`,
      `child_process: ${report.childProcess}`,
      `Node fs: ${report.nodeFs}`,
      `Electron: ${report.electron}`,
      "",
      "Commands:",
      ...buildCommands(noopActions()).map((command) => `- ${command.name}`),
      "",
      "Android and desktop run the same pipeline. Compare Dry Run durationMs on both; Android should stay within about 1.5× desktop on a similar network.",
    ];
    this.logger.info("platform-info", { client: "none", platformShown: report.platform });
    new ReportModal(this.app, "YouTube Note: Platform Info", lines.join("\n")).open();
  }

  private async generateFromInput(raw: string, dryRun: boolean): Promise<PipelineResult> {
    const result = await runPipeline(
      {
        client: this.makeClient(!dryRun),
        http: createObsidianHttp(),
        settings: this.settings,
        platform: this.platformName(),
        log: this.logger,
      },
      raw,
    );
    if (result.transcriptNotice) this.notify(`YouTube Note: ${result.transcriptNotice}`);
    if (dryRun) {
      this.logger.info("dry-run", {
        client: result.metadata.source,
        videoId: result.videoId,
        durationMs: result.durationMs,
      });
      return result;
    }

    const indexed = this.persisted.index.find((entry) => entry.videoId === result.videoId)?.path;
    const duplicate = findDuplicatePath(this.videoFiles(), result.videoId) ?? (indexed && this.pathExists(indexed) ? indexed : null);
    if (duplicate) {
      this.notify(`YouTube Note: ${result.videoId} already exists at ${duplicate}. A second note was not created.`);
      await this.openPath(duplicate);
      return result;
    }

    const folder = safeVaultFolder(this.settings.notesFolder) || "YouTube Notes";
    await ensureFolder(this.app.vault, folder);
    const path = `${folder}/${result.draft.fileName}`;
    if (this.pathExists(path)) {
      this.notify(`YouTube Note: ${path} already exists. A second note was not created.`);
      await this.openPath(path);
      return result;
    }
    const file = await this.app.vault.create(path, result.draft.markdown);
    this.persisted.index = upsertIndex(this.persisted.index, {
      videoId: result.videoId,
      path,
      title: result.metadata.title,
      channel: result.metadata.channel,
      keywords: result.keywords,
      created: result.draft.frontmatter.created,
    });
    this.persisted.settings = this.settings;
    await this.saveData(this.persisted);
    this.notify(`YouTube Note: Created ${path}.`);
    if (this.settings.openNoteAfterCreate && file instanceof TFile) {
      await this.app.workspace.getLeaf(false).openFile(file);
    }
    return result;
  }

  private pathExists(path: string): boolean {
    return this.app.vault.getAbstractFileByPath(path) != null;
  }

  private async openPath(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      this.notify(`YouTube Note: Could not open ${path}.`);
      return;
    }
    await this.app.workspace.getLeaf(false).openFile(file);
  }
}

function formatDryRun(result: PipelineResult, platform: string): string {
  return [
    `platform: ${platform}`,
    `durationMs: ${result.durationMs}`,
    "Same request budget on desktop and Android. Compare this durationMs for one video on both; expect Android ≤ 1.5× desktop on a similar network.",
    `videoId: ${result.videoId}`,
    `source: ${result.metadata.source}`,
    `title: ${result.metadata.title}`,
    `channel: ${result.metadata.channel}`,
    `published: ${result.metadata.published ?? ""}`,
    `transcriptSegments: ${result.transcript?.segments.length ?? 0}`,
    `transcriptNotice: ${result.transcriptNotice}`,
    `llmUsed: ${result.llmUsed}`,
    `keywords: ${result.keywords.join(", ")}`,
    `summary: ${result.summary}`,
    "",
    "--- note preview (not written) ---",
    result.draft.markdown.slice(0, 4000),
  ].join("\n");
}

function noopActions() {
  const noop = () => undefined;
  return {
    generate: noop,
    search: noop,
    searchIndex: noop,
    followUp: noop,
    testConnection: noop,
    testTranscript: noop,
    validateLlm: noop,
    dryRun: noop,
    platformInfo: noop,
  };
}
