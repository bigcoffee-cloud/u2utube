import { PluginSettingTab, Setting, type App } from "obsidian";
import type YouTubeNotePlugin from "../main";
import { DEFAULT_SETTINGS } from "../settings";

export class YouTubeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: YouTubeNotePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "u2utube" });
    containerEl.createEl("p", {
      text: "Leave the API keys empty to use InnerTube. Keywords come from the video title and description: a configured LLM proposes them, otherwise they are extracted from that text. Each keyword in the note is a link that searches YouTube. Keys stay in plugin data and are never written into notes or logs.",
    });

    new Setting(containerEl)
      .setName("YouTube Data API key")
      .setDesc("Optional. When set, search and video metadata use YouTube Data API v3 first. Captions still come from InnerTube.")
      .addText((text) => {
        text.inputEl.type = "password";
        text.setPlaceholder("Optional")
          .setValue(this.plugin.settings.youtubeApiKey)
          .onChange(async (value) => {
            this.plugin.settings.youtubeApiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("LLM base URL")
      .setDesc("Optional OpenAI-compatible base URL reachable from this device. On Android, use a public or LAN address, not the computer's localhost.")
      .addText((text) =>
        text
          .setPlaceholder("https://api.openai.com/v1")
          .setValue(this.plugin.settings.llmBaseUrl)
          .onChange(async (value) => {
            this.plugin.settings.llmBaseUrl = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("LLM model")
      .setDesc("Model name sent to the base URL. Ignored until a base URL and key are both set.")
      .addText((text) =>
        text.setPlaceholder("gpt-4o-mini").setValue(this.plugin.settings.llmModel).onChange(async (value) => {
          this.plugin.settings.llmModel = value.trim();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("LLM API key")
      .setDesc("Optional. Sent only as an Authorization header to the base URL above.")
      .addText((text) => {
        text.inputEl.type = "password";
        text.setPlaceholder("Optional")
          .setValue(this.plugin.settings.llmApiKey)
          .onChange(async (value) => {
            this.plugin.settings.llmApiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Notes folder")
      .setDesc("Vault folder for generated notes. Created if it does not exist.")
      .addText((text) =>
        text.setValue(this.plugin.settings.notesFolder).onChange(async (value) => {
          this.plugin.settings.notesFolder = value.trim() || DEFAULT_SETTINGS.notesFolder;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Cache folder")
      .setDesc("Leave empty to keep the cache in plugin data. Or set a vault folder. Metadata 24h, search 1h, transcripts 7d, on desktop and Android.")
      .addText((text) =>
        text.setPlaceholder("plugin data").setValue(this.plugin.settings.cacheFolder).onChange(async (value) => {
          this.plugin.settings.cacheFolder = value.trim();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Search result limit")
      .setDesc("How many YouTube results to show.")
      .addText((text) =>
        text.setValue(String(this.plugin.settings.searchLimit)).onChange(async (value) => {
          const parsed = Number(value);
          this.plugin.settings.searchLimit = Number.isFinite(parsed) ? Math.min(25, Math.max(1, Math.round(parsed))) : 10;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Open note after create")
      .setDesc("Opens the note in the current tab. Does not open a new window.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.openNoteAfterCreate).onChange(async (value) => {
          this.plugin.settings.openNoteAfterCreate = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Note template")
      .setDesc("Body only. Frontmatter is always added. {{keywords}} becomes YouTube search links. {{thumbnail}} is the image URL; the note also shows that picture. Placeholders: {{title}} {{videoId}} {{url}} {{channel}} {{published}} {{duration}} {{keywords}} {{summary}} {{description}} {{transcript}} {{thumbnail}} {{created}}.")
      .addTextArea((text) => {
        text.inputEl.addClass("ytn-textarea");
        text.setValue(this.plugin.settings.noteTemplate).onChange(async (value) => {
          this.plugin.settings.noteTemplate = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.rows = 12;
      });

    new Setting(containerEl).setName("Restore default template").addButton((button) =>
      button.setButtonText("Restore").onClick(async () => {
        this.plugin.settings.noteTemplate = DEFAULT_SETTINGS.noteTemplate;
        await this.plugin.saveSettings();
        this.display();
      }),
    );
  }
}
