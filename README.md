# u2utube

Obsidian community plugin that builds a structured note from a YouTube link or a keyword search. It runs on desktop and Android with the same commands. No API key, no yt-dlp, and no ffmpeg.

The phone build is not a reduced mode. `manifest.json` sets `isDesktopOnly` to `false`. Every network call goes through Obsidian `requestUrl`. Notes are written only through the vault API.

## Zero config

Leave the YouTube key and the LLM fields empty. The plugin then:

1. Tries [youtubei.js](https://github.com/LuanRT/YouTube.js) through a `fetch` function that calls `requestUrl` (browser build only, player JavaScript disabled).
2. If that throws, uses a small InnerTube client that posts to `youtubei/v1/player` and `youtubei/v1/search` with the ANDROID client context and downloads timedtext captions.
3. If both fail, uses YouTube oEmbed and shows a Notice. oEmbed notes have a title and channel only.

Keywords come from the video title and the prose of the description. URLs, domains, affiliate parameters, and repeated link lists are ignored. When an LLM is configured it proposes those keywords; if it is not configured or the call fails, the plugin extracts significant words and phrases from that prose. The summary still uses the transcript when captions exist. Each keyword in the note body is a link that runs YouTube search. Frontmatter `keywords` stays a YAML list. The YouTube thumbnail is shown as an image in the note, and the frontmatter `thumbnail` field keeps the URL for Dataview. If there are no captions, the note is still created.

An optional YouTube Data API v3 key is used first for search and video metadata. Caption download needs OAuth, which this plugin does not use, so transcripts still come from InnerTube.

An optional OpenAI-compatible LLM (base URL, model, API key) can replace the local summary. The base URL must be reachable from the phone. A desktop `localhost` address is not.

## Install

**Desktop:** Settings → Community plugins → load this folder, or copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/u2utube/`.

**Android:** The same three files. Unzip `u2utube-release.zip` (also at `release/u2utube-1.0.0.zip`) into the vault’s plugin folder, then enable the plugin. Obsidian Android has no Node and cannot install yt-dlp. This plugin does not ask you to.

From the share sheet: copy the YouTube link, open Obsidian, run **YouTube Note: Generate from URL**, and paste. There is no separate share-target.

## Commands

| Command | What it does |
|---|---|
| YouTube Note: Generate from URL | Modal. Paste a link or video id. Writes one note. |
| YouTube Note: Search YouTube | Modal list. Tap a result to generate. |
| YouTube Note: Search local index | Search notes this plugin has created. |
| YouTube Note: Follow up keywords in current note | Pick a frontmatter keyword and search YouTube. |
| YouTube Note: Test Connection | Data API if a key is set, plus InnerTube. Shows Desktop / Android / Mobile. |
| YouTube Note: Test Transcript | Asks for a video id and fetches captions. |
| YouTube Note: Validate LLM | Sends a one-word check, or tells you LLM is off. |
| YouTube Note: Dry Run Generate | Runs the pipeline and shows the preview. Writes no note. |
| YouTube Note: Platform Info | Platform and capability checklist. |

Search and generate use a Modal. Errors use a Notice and leave the dialog open so you can tap the button again. That is the retry control. Settings use a normal plugin settings tab.

The same video id is not created twice. The plugin checks frontmatter `videoId` across the vault and its local index.

## Note shape

Frontmatter always includes `title`, `videoId`, `url`, `channel`, `published`, `keywords`, `created`, plus `channelId`, `duration`, `summary`, `source`, `hasTranscript`, `thumbnail`, and `tags`. Keywords are a YAML list so Dataview can query them. The body template is separate and cannot see API keys.

## Cache

Same limits on desktop and Android:

| Data | TTL |
|---|---|
| Video metadata | 24 hours |
| Search results | 1 hour |
| Transcripts | 7 days |

Empty **Cache folder** keeps this in plugin data. A vault folder stores one JSON file per entry. oEmbed results are not cached. Failed transcript calls are not cached.

## Logging

Lines start with `[YouTubeNote]` and include the platform, client id, duration, and downgrade reason. API keys and LLM keys are redacted and are never written into notes.

## Desktop vs Android time

Dry Run prints `durationMs`. Run it on the same video, on desktop and on Android, on a similar network. The plugin uses one timeout (20s per request, one retry only after a failure) on both, so a successful run does the same number of requests. Android should stay within about 1.5× the desktop time. The plugin does not add mobile-only requests.

## Known limits

- No audio, no video file, no yt-dlp, no ffmpeg.
- YouTube sometimes answers InnerTube with “Sign in to confirm you’re not a bot”, especially from datacenter IPs. The plugin then recovers the title from search, and if that fails it uses oEmbed and says so.
- youtubei.js 18.3.0’s ANDROID search parser throws on current responses (`SearchMobileHeader`). The shipping youtubei.js session uses the WEB client, with `retrieve_player: false` so it does not eval YouTube’s player script. The pure ANDROID InnerTube client is the fallback. See the comments in `src/youtube/innertubeClient.ts`.
- Official captions cannot be downloaded with an API key alone.
- oEmbed cannot search and has no transcript.
- Keyword extraction is a local frequency list (English tokens plus CJK bigrams), not a full NLP model.
- LLM hosts must be reachable from the device that runs Obsidian.
- This repository’s automated tests do not launch the Obsidian Android app. See `TEST-REPORT.md`.

## Build

```bash
npm install
npm run typecheck
npm test
npm run build
npm run audit
npm run package
```

`npm run package` writes `u2utube-release.zip` containing `main.js`, `manifest.json`, and `styles.css`.

---

# u2utube（简体中文）

这是一个 Obsidian 社区插件：从 YouTube 链接或关键词搜索生成结构化笔记，桌面和 Android 使用同一套命令。不需要 API key，也不需要在手机上安装 yt-dlp 或 ffmpeg。

`manifest.json` 里 `isDesktopOnly` 为 `false`。所有网络请求都走 Obsidian 的 `requestUrl`。笔记只通过库（vault）API 写入。

## 零配置

YouTube key 和 LLM 都留空即可：

1. 先用 youtubei.js 的**浏览器构建**。它的 `fetch` 被换成 `requestUrl`，并且关闭了播放器脚本（不执行 YouTube 的 player JS）。
2. 失败则使用纯 InnerTube 客户端：以 ANDROID 客户端身份请求 `youtubei/v1/player` 和 `search`，字幕走 timedtext。
3. 两者都失败则使用 oEmbed，并弹出 Notice。这种笔记只有标题和频道。

关键词只来自视频标题和简介里的正文。网址、域名、联盟参数和重复的链接列表不会计入关键词。配置了 LLM 时由它生成；没配置或调用失败时，从标题和简介正文里提取词和短语。正文里的每个关键词都是链接，点开会用「Search YouTube」搜索这个词。Frontmatter 里的 `keywords` 仍是 YAML 列表。缩略图在笔记正文里显示为图片，frontmatter 的 `thumbnail` 仍保存 URL。没有字幕时，仍会生成笔记；摘要在有字幕时会用到字幕。

填写 YouTube Data API v3 key 后，搜索和视频信息优先走官方 API。官方字幕下载需要 OAuth，本插件不用 OAuth，字幕仍然走 InnerTube。

LLM 是可选的 OpenAI 兼容接口（base URL、模型、key）。手机必须能访问这个地址，电脑上的 `localhost` 不行。

## 安装

**桌面：** 把本目录作为插件加载，或把 `main.js`、`manifest.json`、`styles.css` 放进 `.obsidian/plugins/u2utube/`。

**Android：** 同样这三个文件。把 `u2utube-release.zip`（`release/u2utube-1.0.0.zip` 是同一份）解压到库的插件目录，然后启用。不要在手机上装额外软件。

分享菜单：复制 YouTube 链接，打开 Obsidian，运行 **YouTube Note: Generate from URL** 并粘贴。插件没有单独的系统分享入口。

## 命令

- **Generate from URL**：粘贴链接或视频 id，生成一篇笔记。
- **Search YouTube**：搜索结果以按钮列出，点一条即生成。
- **Search local index**：在本插件生成过的笔记里搜。
- **Follow up keywords in current note**：用当前笔记 frontmatter 里的关键词再搜 YouTube。
- **Test Connection**：测 Data API（如果填了 key）和 InnerTube，并显示当前是 Desktop、Android 还是 Mobile。
- **Test Transcript**：输入 video id，拉取字幕。
- **Validate LLM**：发一次最短请求；没配置就说明将使用本地摘要。
- **Dry Run Generate**：走完整流程并展示中间结果，不写文件。
- **Platform Info**：平台和能力检查。

界面是 Modal、Notice 和设置页，没有多窗口。失败时 Notice 写明原因，对话框保持打开，再点一次按钮即可重试。相同 `videoId` 不会建第二篇笔记。

## 笔记与缓存

Frontmatter 始终包含 `title`、`videoId`、`url`、`channel`、`published`、`keywords`、`created` 等字段，Dataview 可直接查询。`keywords` 是 YAML 列表。模板只渲染正文，接触不到 API key。

缓存时间桌面和手机相同：视频信息 24 小时，搜索 1 小时，字幕 7 天。缓存目录留空则存在插件数据里，也可以指定库内文件夹。

日志前缀是 `[YouTubeNote]`，包含平台、客户端、耗时和降级原因。key 会被打码，也不会写进笔记。

## 如何对比耗时

对同一个视频在桌面和 Android 上各跑一次 Dry Run，比较输出里的 `durationMs`。两边超时都是每次请求 20 秒，只有失败才自动重试一次，成功路径的请求次数相同。正常网络下 Android 应不超过桌面的约 1.5 倍。

## 已知限制

- 不下载音视频，没有 yt-dlp / ffmpeg。
- YouTube 可能对 InnerTube 返回 “Sign in to confirm you’re not a bot”（数据中心 IP 更常见）。插件会改从搜索结果补标题，仍失败再走 oEmbed，并提示你。
- youtubei.js 18.3.0 的 ANDROID 搜索解析会报 `SearchMobileHeader`。因此 youtubei.js 使用 WEB 客户端，纯 InnerTube 备用客户端使用 ANDROID。说明写在 `src/youtube/innertubeClient.ts`。
- 只有 API key、没有 OAuth 时，不能下载官方字幕轨。
- oEmbed 不能搜索，也没有字幕和简介。
- 关键词是本地词频（英文词加中文双字），不是完整的 NLP。
- LLM 地址必须从运行 Obsidian 的那台设备能访问。
- 自动化测试没有启动官方 Obsidian Android 应用。验收步骤见 `TEST-REPORT.md`。
