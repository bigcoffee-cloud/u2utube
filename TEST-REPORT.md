# TEST-REPORT

u2utube `1.0.0`. Run on this Linux cloud VM on 2026-12-07. The official Obsidian desktop app and the official Obsidian Android app were not launched here. The VM has no Android emulator and no Obsidian binary.

## Build

| Check | Result |
|---|---|
| `npm install` | succeeded |
| `npx tsc --noEmit` | succeeded, no errors |
| `npm run build` (esbuild production, target ES2018, browser platform) | succeeded |
| `main.js` | 799,137 bytes (esbuild reported 780.4kb) |
| `manifest.json` `isDesktopOnly` | `false` |
| Release zip | `u2utube-release.zip` and `release/u2utube-1.0.0.zip` |

Zip contents, flat (what Obsidian expects in the plugin folder):

- `main.js`
- `manifest.json`
- `styles.css`

## Automated tests

`npx vitest run` — **26 passed, 0 failed**, 4 files, about 2.7s.

Covered:

- `requestUrl` adapter (`toFetch`): the injected HTTP client receives the call; a stubbed global `fetch` is not called
- Fallback order: Data API, then youtubei.js, then pure InnerTube, then oEmbed with a Notice
- Data API is skipped when no key is configured
- Data API errors do not include the API key (`key=` is redacted)
- Keywords come from the title and description prose. URLs, domains, affiliate parameters, and repeated link lists are not keywords. An LLM proposes keywords when configured; a failed or unconfigured LLM falls back to words and phrases in that prose. Channel-only and transcript-only tokens are not keywords.
- The note body shows the YouTube thumbnail as a Markdown image. Frontmatter `thumbnail` keeps the URL. A note that only has the frontmatter URL shows the picture in reading view and live preview without rewriting the file.
- Each keyword in the note body is an `obsidian://u2utube-search` link. A click runs the YouTube search for that keyword. Frontmatter `keywords` stays a YAML list. Existing notes are linked in reading view and live preview without rewriting the file.
- Missing transcript still produces keywords and a summary; the note does not contain a settings key
- Frontmatter includes `title`, `videoId`, `url`, `channel`, `published`, `keywords`, `created`
- Dedup by `videoId`; local index upsert keeps one row per video
- Cache TTLs: metadata 24h, search 1h, transcript 7d; oEmbed metadata is not cached
- Log prefix `[YouTubeNote]`, platform field, client, duration, and redaction of Bearer tokens, `key=`, `AIza…`, and `sk-…` secrets
- All five self-check command names are in the command list. Registration still succeeds when `addCommand` prefixes id and name. A command that was never registered is logged and does not throw.
- Platform labels: Android, other Mobile, Desktop
- Friendly timeout copy adds a retry sentence on Android and Mobile only

## Live network

All three live tests passed from this VM (public internet, not an Android device):

| Call | Video or query | Result |
|---|---|---|
| oEmbed | `jNQXAC9IVRw` | title `Me at the zoo`, channel contains `jawed` |
| InnerTube `getVideo` | `jNQXAC9IVRw` | title `Me at the zoo` (player is often `LOGIN_REQUIRED` here; search-by-id recovery supplied the title) |
| InnerTube `getVideo` | `dQw4w9WgXcQ` | title contains `never gonna give you up` |
| InnerTube `search` | `obsidian notes` | at least one 11-character video id |
| InnerTube `getTranscript` | `dQw4w9WgXcQ` | more than 3 caption segments; text matches stranger / love / gonna |
| youtubei.js WEB `search` | `obsidian` | at least one titled result (about 0.5s) |

The InnerTube block took about 1.5s. Live tests call the same client classes as the plugin. The test file supplies a `fetch` HTTP double. Plugin runtime code does not call `fetch`; `src/http/obsidianHttp.ts` calls `requestUrl`, and `toFetch` is what youtubei.js receives.

Earlier probing on this VM (not part of the assertion suite, used to choose the client):

- ANDROID `21.03.36` search and timedtext worked.
- WEB / TVHTML5 player often returned `LOGIN_REQUIRED` (“Sign in to confirm you’re not a bot”).
- youtubei.js ANDROID search threw `Cannot cast SearchMobileHeader to one of SearchHeader`.
- youtubei.js `get_transcript` returned HTTP 400.
- Those two results are why youtubei.js is created with `client_type: WEB`, `retrieve_player: false`, and why `InnertubeClient` is the ANDROID `requestUrl` fallback. Comments are in `src/youtube/innertubeClient.ts` and `src/youtube/youtubeiClient.ts`.

## Static audit

`node scripts/audit-forbidden.mjs` printed:

`audit ok: 31 source files, manifest mobile, main.js clean`

Checked:

- `src/` has no import of `fs`, `fs/promises`, `child_process`, `electron`, `http`, `https`, `net`, or `tls`
- `src/` has no `fetch(` call and no `BrowserWindow(` / `spawn(` / `execFile(` / `execSync(`
- `main.js` has none of those Node or Electron imports or calls
- `src/http/obsidianHttp.ts` references `requestUrl`
- UI code references `Modal`, `Notice`, and `PluginSettingTab`
- `isDesktopOnly` is false

`youtubei.js` is bundled from the browser entry (`youtubei.js/web`). Its own `fetch` calls stay inside `main.js` and are the function passed into `Innertube.create({ fetch })`, which is `toFetch(requestUrl)`. The Node entry of youtubei.js is not imported. esbuild `platform` is `browser`.

`scripts/package-release.mjs` uses Node `fs` and `zip` on the build machine. It is not imported by `src/` and is not in the release zip.

UI paths are Modal, Notice, and the settings tab. Generate and search do not open another window (`workspace.getLeaf(false)` reuses the current leaf). There is no `BrowserWindow`.

## What a real device still has to prove

This VM cannot install or start Obsidian, and it cannot run the Play Store Android app. Not verified on a device:

- Obsidian actually loads `main.js` on Android (webview parse of the 798KB bundle, including youtubei.js `new Function` parser fallbacks)
- `requestUrl` from the mobile app reaches YouTube and an LLM host the same way `fetch` did from this VM
- Vault create, folder create, and plugin-data `saveData` on Android storage
- Touch layout of the modals on a phone width
- The 1.5× timing budget (see below)
- Paste-from-share-sheet behavior

A datacenter IP is more likely to get InnerTube `LOGIN_REQUIRED` than a phone. On a phone the player request may succeed and include the description and captions directly. The search-recovery and oEmbed paths are what this VM exercised for videos the player refused.

## How to accept it

Desktop:

1. Unzip `u2utube-release.zip` into `<vault>/.obsidian/plugins/u2utube/` (the three files sit directly in that folder).
2. Enable community plugins and this plugin. Reload if Obsidian asks.
3. Run **YouTube Note: Platform Info**. It should say Desktop, `isDesktopOnly: false`, network `requestUrl`.
4. Run **YouTube Note: Test Connection** with no API key. InnerTube should report ok.
5. Run **YouTube Note: Generate from URL** with `https://www.youtube.com/watch?v=dQw4w9WgXcQ`. Confirm frontmatter (`title`, `videoId`, `url`, `channel`, `published`, `keywords`, `created`) and a summary. Run it again and confirm the second note is not created.
6. Run **YouTube Note: Search YouTube**, generate from one result, then **Follow up keywords in current note**.
7. Run **YouTube Note: Dry Run Generate** and note `durationMs`.
8. Confirm the developer console lines start with `[YouTubeNote]` and that no API key appears if you later add one.

Android (same zip, same vault plugin folder — sync the folder or copy it with the file manager):

1. Enable the plugin. Platform Info should say **Android**.
2. Repeat Test Connection, Generate, Search, and Dry Run. No step should ask you to install another app.
3. Compare Dry Run `durationMs` with the desktop number for the same video on a similar network. Expect Android ≤ about 1.5× desktop. Both sides use a 20s request timeout and retry only after a failure.
4. Turn on airplane mode, run Generate, and confirm a Notice explains the failure and tells you to tap Generate again. Turn the network back on and tap Generate.

Optional: set a YouTube Data API key and an LLM base URL that the phone can reach (not the computer’s `localhost`), then run Test Connection and Validate LLM. Keys should not show up in the note or in `[YouTubeNote]` log lines.
