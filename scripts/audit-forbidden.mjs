/**
 * Static audit of the plugin runtime. Developer scripts in scripts/ may use
 * Node (they never ship inside the mobile bundle).
 *
 * src/ must not import Node fs, child_process, Electron, or call fetch().
 * main.js is the browser bundle of youtubei.js plus this plugin. youtubei.js
 * calls the fetch function we pass it, so fetch( in main.js is expected.
 * main.js must still not reference Node fs, child_process, or Electron.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const importPattern =
  /(?:import\s[\s\S]{0,200}?from\s*|require\(\s*)['"](?:node:)?(?:fs|fs\/promises|child_process|electron|http|https|net|tls)['"]/;
const forbiddenCall = /\b(?:BrowserWindow|execFile|execSync|spawn|spawnSync)\s*\(/;
const fetchCall = /\bfetch\s*\(/;

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else if (path.endsWith(".ts") || path.endsWith(".css")) files.push(path);
  }
  return files;
}

const failures = [];
const srcFiles = walk(join(root, "src"));
for (const file of srcFiles) {
  const text = readFileSync(file, "utf8");
  const relative = file.slice(root.length);
  if (importPattern.test(text)) failures.push(`${relative}: forbidden import`);
  if (forbiddenCall.test(text)) failures.push(`${relative}: forbidden API`);
  if (fetchCall.test(text)) failures.push(`${relative}: fetch() call (use requestUrl)`);
}

const http = readFileSync(join(root, "src/http/obsidianHttp.ts"), "utf8");
if (!http.includes("requestUrl")) failures.push("src/http/obsidianHttp.ts: missing requestUrl");

const ui = srcFiles.filter((file) => file.includes(`${join("src", "ui")}`)).map((file) => readFileSync(file, "utf8")).join("\n");
for (const token of ["Modal", "Notice"]) {
  const allUiAndMain = ui + readFileSync(join(root, "src/main.ts"), "utf8");
  if (!allUiAndMain.includes(token)) failures.push(`UI missing ${token}`);
}
if (!readFileSync(join(root, "src/ui/settingsTab.ts"), "utf8").includes("PluginSettingTab")) {
  failures.push("settings tab is not a PluginSettingTab");
}

const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
if (manifest.isDesktopOnly !== false) failures.push("manifest.json isDesktopOnly must be false");

const bundlePath = join(root, "main.js");
try {
  const bundle = readFileSync(bundlePath, "utf8");
  if (importPattern.test(bundle)) failures.push("main.js: forbidden import");
  if (forbiddenCall.test(bundle)) failures.push("main.js: forbidden API");
} catch {
  failures.push("main.js missing — run npm run build before the audit");
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`audit ok: ${srcFiles.length} source files, manifest mobile, main.js clean`);
