import { UserFacingError } from "../errors";
import type { Logger } from "../logger";
import { assertOk, resilientHttp } from "../http/retry";
import { decodeBody, type HttpClient } from "../http/types";
import {
  captionTracks,
  collectSearchResults,
  parsePlayerMetadata,
  parseTimedText,
  playabilityStatus,
  preferCaption,
  searchHitToMetadata,
} from "./parse";
import type { SearchOptions, SearchResult, Transcript, VideoMetadata, YouTubeClient } from "./types";

/**
 * Compatibility decision (Android / youtubei.js), verified 2026-12-07:
 *
 * youtubei.js 18.3.0 is bundled from its browser entry (`youtubei.js/web`) and
 * is called with a fetch function that delegates to Obsidian `requestUrl`.
 * That is not sufficient on its own:
 *
 * 1. Its ANDROID search parser throws `Cannot cast SearchMobileHeader to one
 *    of SearchHeader` against current YouTube responses. ANDROID is the client
 *    name closest to Obsidian Android, so this is a real mobile compatibility
 *    bug in the library, not a desktop-only quirk.
 * 2. Its transcript endpoint (`youtubei/v1/get_transcript`) returned HTTP 400.
 * 3. The library deciphers media URLs by evaluating YouTube's player JavaScript
 *    (`new Function` / eval) and can use IndexedDB. Player eval is unnecessary
 *    for notes and is the fragile part on a mobile webview. Session creation
 *    in the youtubei adapter therefore sets `retrieve_player: false`.
 * 4. The Node entry of youtubei.js pulls a Node platform shim. It is never
 *    imported. esbuild is configured with `platform: "browser"` so the web
 *    export is the one that ships. The web bundle was checked for
 *    `child_process`, Node `fs`, and Electron before this client was added.
 *
 * This pure client is the fallback InnerTube implementation. It posts JSON to
 * `youtubei/v1/player` and `youtubei/v1/search` through `requestUrl` and parses
 * `videoRenderer` nodes without the youtubei.js parser. Caption tracks are
 * downloaded from the timedtext `baseUrl` (XML). No yt-dlp, ffmpeg, or player
 * JavaScript.
 *
 * Client choice, from the same check: WEB and TVHTML5 returned
 * `LOGIN_REQUIRED` ("Sign in to confirm you're not a bot") for ordinary videos
 * on a datacenter IP. ANDROID 21.03.36 (the version pinned by youtubei.js
 * 18.3.0) returned search results and, for videos the player would serve,
 * timedtext. When the player itself is `LOGIN_REQUIRED` but search still lists
 * the video id, metadata is recovered from that search hit and the downgrade
 * is logged. oEmbed remains the composite client's last step if this throws.
 *
 * The ANDROID user-agent is a YouTube app identity sent so InnerTube accepts
 * the context. It does not spawn a process and it does not require the user
 * to install the YouTube app.
 */
const ANDROID_VERSION = "21.03.36";
const ANDROID_UA =
  "com.google.android.youtube/21.03.36 (Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip";

interface InnerTubeContext {
  client: {
    clientName: "ANDROID";
    clientVersion: string;
    androidSdkVersion: number;
    hl: string;
    gl: string;
  };
}

function androidContext(): InnerTubeContext {
  return {
    client: {
      clientName: "ANDROID",
      clientVersion: ANDROID_VERSION,
      androidSdkVersion: 36,
      hl: "en",
      gl: "US",
    },
  };
}

export class InnertubeClient implements YouTubeClient {
  readonly id = "innertube" as const;
  readonly capabilities = { search: true, video: true, transcript: true };
  readonly definitiveTranscript = true;
  private readonly http: HttpClient;

  constructor(
    http: HttpClient,
    private readonly log?: Logger,
  ) {
    this.http = resilientHttp(http);
  }

  async search(query: string, options?: SearchOptions): Promise<SearchResult[]> {
    const limit = options?.limit ?? 10;
    const payload = await this.post("search", { query });
    return collectSearchResults(payload, limit);
  }

  async getVideo(videoId: string): Promise<VideoMetadata> {
    const started = Date.now();
    const player = await this.post("player", {
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    });
    const parsed = parsePlayerMetadata(player, videoId);
    if (parsed) return parsed;

    const status = playabilityStatus(player);
    this.log?.warn("innertube-player-downgrade", {
      client: this.id,
      videoId,
      durationMs: Date.now() - started,
      reason: status,
      downgrade: true,
    });
    const recovered = (await this.search(videoId, { limit: 5 })).find((hit) => hit.videoId === videoId);
    if (!recovered) {
      throw new UserFacingError(
        `InnerTube could not read video ${videoId} (player status ${status}).`,
        { retryable: status === "LOGIN_REQUIRED" },
      );
    }
    return searchHitToMetadata(recovered);
  }

  async getTranscript(videoId: string): Promise<Transcript | null> {
    const player = await this.post("player", {
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    });
    if (!parsePlayerMetadata(player, videoId)) {
      throw new UserFacingError(
        `InnerTube player did not include captions for ${videoId} (status ${playabilityStatus(player)}).`,
        { retryable: playabilityStatus(player) === "LOGIN_REQUIRED" },
      );
    }
    const tracks = captionTracks(player);
    const track = preferCaption(tracks);
    if (!track) return null;
    const url = track.baseUrl.includes("fmt=") ? track.baseUrl : `${track.baseUrl}&fmt=json3`;
    const response = await this.http({
      url,
      method: "GET",
      headers: { "User-Agent": ANDROID_UA, Accept: "*/*" },
    });
    assertOk(response, "Caption track");
    const segments = parseTimedText(decodeBody(response.body));
    if (segments.length === 0) return null;
    return {
      videoId,
      language: track.languageCode,
      segments,
      text: segments.map((segment) => segment.text).join("\n"),
    };
  }

  private async post(endpoint: "player" | "search", body: Record<string, unknown>): Promise<unknown> {
    const response = await this.http({
      url: `https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": ANDROID_UA,
        "X-YouTube-Client-Name": "3",
        "X-YouTube-Client-Version": ANDROID_VERSION,
      },
      body: JSON.stringify({ context: androidContext(), ...body }),
    });
    assertOk(response, `InnerTube ${endpoint}`);
    const text = decodeBody(response.body);
    if (text.trim().startsWith("<")) {
      throw new UserFacingError(`InnerTube ${endpoint} returned HTML instead of JSON.`, { retryable: true });
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new UserFacingError(`InnerTube ${endpoint} returned invalid JSON.`);
    }
  }
}
