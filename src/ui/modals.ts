import { Modal, type App } from "obsidian";

export class TextPromptModal extends Modal {
  private readonly titleText: string;
  private readonly placeholder: string;
  private readonly buttonLabel: string;
  private readonly onSubmit: (value: string) => void;
  private statusEl: HTMLElement | null = null;

  constructor(
    app: App,
    options: {
      title: string;
      placeholder: string;
      buttonLabel?: string;
      onSubmit: (value: string) => void;
    },
  ) {
    super(app);
    this.titleText = options.title;
    this.placeholder = options.placeholder;
    this.buttonLabel = options.buttonLabel ?? "Continue";
    this.onSubmit = options.onSubmit;
  }

  onOpen(): void {
    this.modalEl.addClass("ytn-modal");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: this.titleText });
    const input = contentEl.createEl("input", { type: "text" });
    input.addClass("ytn-input");
    input.placeholder = this.placeholder;
    const button = contentEl.createEl("button", { text: this.buttonLabel });
    button.addClass("ytn-button");
    this.statusEl = contentEl.createEl("p");
    this.statusEl.addClass("ytn-status");
    const submit = () => {
      const value = input.value.trim();
      if (!value) {
        this.setStatus("Enter a value first.");
        return;
      }
      this.onSubmit(value);
    };
    button.addEventListener("click", submit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
    });
  }

  setStatus(text: string): void {
    if (this.statusEl) this.statusEl.setText(text);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class ReportModal extends Modal {
  constructor(
    app: App,
    private readonly titleText: string,
    private readonly body: string,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ytn-modal");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: this.titleText });
    const pre = contentEl.createEl("pre");
    pre.addClass("ytn-pre");
    pre.setText(this.body);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export interface ResultRow {
  title: string;
  meta: string;
  onChoose: () => void;
}

export class ResultModal extends Modal {
  private listEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly titleText: string,
    private readonly placeholder: string,
    private readonly onSearch: (query: string, modal: ResultModal) => void,
    private readonly initialQuery = "",
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ytn-modal");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: this.titleText });
    const input = contentEl.createEl("input", { type: "text" });
    input.addClass("ytn-input");
    input.placeholder = this.placeholder;
    input.value = this.initialQuery;
    const button = contentEl.createEl("button", { text: "Search" });
    button.addClass("ytn-button");
    this.statusEl = contentEl.createEl("p");
    this.statusEl.addClass("ytn-status");
    this.listEl = contentEl.createDiv();
    const run = () => this.onSearch(input.value.trim(), this);
    button.addEventListener("click", run);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") run();
    });
    if (this.initialQuery.trim()) run();
  }

  setStatus(text: string): void {
    if (this.statusEl) this.statusEl.setText(text);
  }

  setResults(rows: ResultRow[]): void {
    if (!this.listEl) return;
    this.listEl.empty();
    if (rows.length === 0) {
      this.listEl.createEl("p", { text: "No results." });
      return;
    }
    for (const row of rows) {
      const button = this.listEl.createEl("button");
      button.addClass("ytn-result");
      button.createEl("strong", { text: row.title });
      const meta = button.createEl("span", { text: row.meta });
      meta.addClass("ytn-meta");
      button.addEventListener("click", () => row.onChoose());
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class ChoiceModal extends Modal {
  constructor(
    app: App,
    private readonly titleText: string,
    private readonly choices: { label: string; meta?: string; onChoose: () => void }[],
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ytn-modal");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: this.titleText });
    for (const choice of this.choices) {
      const button = contentEl.createEl("button");
      button.addClass("ytn-result");
      button.createEl("strong", { text: choice.label });
      if (choice.meta) {
        const meta = button.createEl("span", { text: choice.meta });
        meta.addClass("ytn-meta");
      }
      button.addEventListener("click", () => {
        this.close();
        choice.onChoose();
      });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
