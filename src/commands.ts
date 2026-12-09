export const REQUIRED_COMMAND_NAMES = [
  "YouTube Note: Test Connection",
  "YouTube Note: Test Transcript",
  "YouTube Note: Validate LLM",
  "YouTube Note: Dry Run Generate",
  "YouTube Note: Platform Info",
] as const;

export interface NoteActions {
  generate(): void;
  search(): void;
  searchIndex(): void;
  followUp(): void;
  testConnection(): void;
  testTranscript(): void;
  validateLlm(): void;
  dryRun(): void;
  platformInfo(): void;
}

export interface CommandSpec {
  id: string;
  name: string;
  callback: () => void;
}

export function buildCommands(actions: NoteActions): CommandSpec[] {
  return [
    { id: "youtube-note-generate", name: "YouTube Note: Generate from URL", callback: () => actions.generate() },
    { id: "youtube-note-search", name: "YouTube Note: Search YouTube", callback: () => actions.search() },
    { id: "youtube-note-search-index", name: "YouTube Note: Search local index", callback: () => actions.searchIndex() },
    {
      id: "youtube-note-follow-up",
      name: "YouTube Note: Follow up keywords in current note",
      callback: () => actions.followUp(),
    },
    { id: "youtube-note-test-connection", name: "YouTube Note: Test Connection", callback: () => actions.testConnection() },
    { id: "youtube-note-test-transcript", name: "YouTube Note: Test Transcript", callback: () => actions.testTranscript() },
    { id: "youtube-note-validate-llm", name: "YouTube Note: Validate LLM", callback: () => actions.validateLlm() },
    { id: "youtube-note-dry-run", name: "YouTube Note: Dry Run Generate", callback: () => actions.dryRun() },
    { id: "youtube-note-platform-info", name: "YouTube Note: Platform Info", callback: () => actions.platformInfo() },
  ];
}

/**
 * Register commands, then confirm the self-check commands were included.
 *
 * Obsidian's Plugin.addCommand prefixes `id` with the plugin id and `name`
 * with the plugin name, and it mutates the object it is given. Names are
 * captured before `add` runs so that prefix does not look like a missing
 * command. A command that was never passed in is logged. This check must not
 * throw: a throw here aborts Plugin.onload and Obsidian reports
 * "Failed to load plugin".
 */
export function registerCommands(
  add: (command: CommandSpec) => void,
  commands: CommandSpec[],
  warn: (message: string) => void = (message) => {
    console.warn(message);
  },
): void {
  const names = new Set<string>();
  for (const command of commands) {
    names.add(command.name);
    add(command);
  }
  for (const required of REQUIRED_COMMAND_NAMES) {
    if (!names.has(required)) warn(`Missing command ${required}`);
  }
}
