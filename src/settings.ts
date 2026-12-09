export interface PluginSettings {
  youtubeApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
  llmApiKey: string;
  notesFolder: string;
  noteTemplate: string;
  /** Empty string stores cache entries in plugin data. A vault path stores JSON files there. */
  cacheFolder: string;
  searchLimit: number;
  openNoteAfterCreate: boolean;
}

export const DEFAULT_TEMPLATE = `# {{title}}

![thumbnail]({{thumbnail}})

**Channel:** {{channel}}
**Published:** {{published}}
**URL:** {{url}}

## Summary
{{summary}}

## Keywords
{{keywords}}

## Description
{{description}}

## Transcript
{{transcript}}
`;

export const DEFAULT_SETTINGS: PluginSettings = {
  youtubeApiKey: "",
  llmBaseUrl: "",
  llmModel: "",
  llmApiKey: "",
  notesFolder: "YouTube Notes",
  noteTemplate: DEFAULT_TEMPLATE,
  cacheFolder: "",
  searchLimit: 10,
  openNoteAfterCreate: true,
};

export function secretValues(settings: PluginSettings): string[] {
  return [settings.youtubeApiKey, settings.llmApiKey];
}

export function llmConfigured(settings: PluginSettings): boolean {
  return Boolean(settings.llmBaseUrl.trim() && settings.llmModel.trim() && settings.llmApiKey.trim());
}
