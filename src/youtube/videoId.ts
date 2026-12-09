const ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Accepts a bare video id or a YouTube URL (watch, short, embed, live, youtu.be,
 * m.youtube.com, music.youtube.com). Playlist-only URLs have no `v` and return null.
 */
export function parseVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (ID_PATTERN.test(trimmed)) return trimmed;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const youtubeHost =
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com" ||
    host === "youtu.be";

  if (!youtubeHost) return null;

  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return ID_PATTERN.test(id) ? id : null;
  }

  const fromQuery = url.searchParams.get("v");
  if (fromQuery && ID_PATTERN.test(fromQuery)) return fromQuery;

  const parts = url.pathname.split("/").filter(Boolean);
  const markers = new Set(["embed", "shorts", "live", "v"]);
  for (let i = 0; i < parts.length - 1; i++) {
    if (markers.has(parts[i]) && ID_PATTERN.test(parts[i + 1])) return parts[i + 1];
  }
  return null;
}
