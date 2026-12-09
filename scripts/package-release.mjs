/**
 * Developer-only packager. It uses Node fs and the zip CLI on the machine
 * that builds the plugin. The plugin bundle itself does not include this file.
 */
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const stage = join(root, "release/stage");
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const file of ["main.js", "manifest.json", "styles.css"]) {
  copyFileSync(join(root, file), join(stage, file));
}
const zipName = "youtube-note-generator-release.zip";
const versioned = join(root, "release/youtube-note-generator-1.0.0.zip");
const named = join(root, zipName);
rmSync(versioned, { force: true });
rmSync(named, { force: true });
execFileSync("zip", ["-j", versioned, ...["main.js", "manifest.json", "styles.css"].map((file) => join(stage, file))], {
  stdio: "inherit",
});
copyFileSync(versioned, named);
rmSync(stage, { recursive: true, force: true });
console.log(named);
console.log(versioned);
