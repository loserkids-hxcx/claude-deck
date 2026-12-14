"use strict";

/**
 * Release bundle (safe to upload to GitHub Releases):
 *   dist/release/com.ulanzi.claudekey.ulanziPlugin.zip   the plugin folder at the zip root: extract
 *                                                         straight into Studio's Plugins folder
 *   dist/release/SHA256SUMS.txt
 *
 * Never included: runtime files (libs/bridge-port.js with its session token, debug.log) and any
 * GIF (the mascot is third-party art; it lives in %APPDATA%\ClaudeDeck, outside the plugin).
 *
 *   node scripts/package.js
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { PLUGIN_ROOT, PLUGIN_DIR_NAME, DIST } = require("./paths");
const { buildZip, collectEntries } = require("./lib/zip");

const EXCLUDE_NAMES = new Set(["bridge-port.js", "debug.log", ".DS_Store", "Thumbs.db"]);
const EXCLUDE_DIRS = [`${PLUGIN_DIR_NAME}/assets/mascot`, `${PLUGIN_DIR_NAME}/assets/key`];

const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "manifest.json"), "utf8"));
for (const rel of [manifest.Icon, manifest.CategoryIcon, ...manifest.Actions.flatMap((a) => [a.Icon, ...a.States.map((s) => s.Image)])]) {
  if (!fs.existsSync(path.join(PLUGIN_ROOT, rel))) {
    console.error(`Missing ${rel}: run node scripts/generate-icons.js`);
    process.exit(1);
  }
}

const entries = collectEntries(PLUGIN_ROOT, PLUGIN_DIR_NAME, {
  exclude: (rel, ent) => EXCLUDE_NAMES.has(ent.name) || rel.endsWith(".log") || EXCLUDE_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`)),
});

// cmd.exe scripts always with CRLF, whatever the working copy has
for (const e of entries) if (e.data && e.name.endsWith(".cmd")) e.data = Buffer.from(e.data.toString("utf8").replace(/\r?\n/g, "\r\n"), "utf8");

const bad = entries.filter((e) => /\.(gif|bak)$/i.test(e.name) || /bridge-port\.js$/.test(e.name));
if (bad.length) {
  console.error(`Refusing to package: ${bad.map((e) => e.name).join(", ")}`);
  process.exit(1);
}

const out = path.join(DIST, "release");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const zipName = `${PLUGIN_DIR_NAME}.zip`;
const zip = buildZip(entries);
fs.writeFileSync(path.join(out, zipName), zip);
const sha = crypto.createHash("sha256").update(zip).digest("hex");
fs.writeFileSync(path.join(out, "SHA256SUMS.txt"), `${sha}  ${zipName}\n`);

console.log(`Claude Deck ${manifest.Version}`);
console.log(`${path.relative(process.cwd(), path.join(out, zipName))}  ${entries.length} entries, ${Math.round(zip.length / 1024)} KB`);
console.log(`sha256 ${sha}`);
