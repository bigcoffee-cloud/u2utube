/** Markdown image for a remote thumbnail. Empty when YouTube did not provide a URL. */
export function thumbnailMarkdown(url: string | undefined): string {
  const trimmed = (url ?? "").trim();
  if (!/^https?:\/\//i.test(trimmed)) return "";
  const dest = /[\s()]/.test(trimmed) ? `<${trimmed}>` : trimmed;
  return `![thumbnail](${dest})`;
}

/**
 * Put the picture in the note body. Frontmatter still keeps the raw URL.
 * A template that already embeds the URL is left as it is.
 */
export function ensureThumbnailImage(body: string, url: string | undefined): string {
  const image = thumbnailMarkdown(url);
  if (!image) return body.replace(/!\[[^\]]*\]\(\s*\)\n*/g, "");
  const trimmed = (url ?? "").trim();
  if (body.includes(image) || body.includes(`](${trimmed})`) || body.includes(`](<${trimmed}>)`)) return body;
  const lines = body.split("\n");
  const heading = lines.findIndex((line) => /^#{1,6}\s+\S/.test(line));
  if (heading >= 0) lines.splice(heading + 1, 0, "", image, "");
  else lines.unshift(image, "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

/**
 * Reading view and live preview. Notes that only store the thumbnail in
 * frontmatter get an img without the file being rewritten. Source mode still
 * shows the raw markdown, so those older notes do not show the picture there.
 */
export function showFrontmatterThumbnail(el: HTMLElement, thumbnail: unknown, noteText?: string): void {
  if (typeof thumbnail !== "string") return;
  const url = thumbnail.trim();
  if (!/^https?:\/\//i.test(url)) return;
  if (noteText?.includes("![") && noteText.includes(url)) return;
  const parent = el.parentElement;
  const scope: ParentNode = parent ?? el;
  const already = Array.from(scope.querySelectorAll("img")).some((img) => (img.getAttribute("src") ?? "").includes(url));
  if (already) return;
  if (el.previousElementSibling) return;
  const doc = el.ownerDocument;
  if (!doc) return;
  const img = doc.createElement("img");
  img.className = "u2utube-thumbnail";
  img.alt = "thumbnail";
  img.setAttribute("src", url);
  if (parent) parent.insertBefore(img, el);
  else el.insertBefore(img, el.firstChild);
}
