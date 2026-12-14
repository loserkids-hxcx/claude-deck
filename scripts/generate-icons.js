"use strict";

/**
 * Plugin icons (manifest) from the built-in key art (plugin/art.js): repo-owned, safe to publish.
 *
 *   node scripts/generate-icons.js
 */

const fs = require("node:fs");
const path = require("node:path");
const { PLUGIN_ROOT, PLUGIN_CODE } = require("./paths");
const { ArtEngine } = require(path.join(PLUGIN_ROOT, "libs", "core", "art-engine"));
const art = require(path.join(PLUGIN_CODE, "art"));

const ICONS = ["assets/icons/plugin.png", "assets/icons/category.png", "assets/icons/claude.png", "assets/states/claude.png"];

(async () => {
  const engine = new ArtEngine();
  try {
    const uri = await engine.renderPngBase64(art.launcherKeySvg({ frame: 0 }));
    const png = Buffer.from(String(uri).replace(/^data:image\/png;base64,/, ""), "base64");
    for (const rel of ICONS) {
      const file = path.join(PLUGIN_ROOT, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, png);
      console.log(`${rel}  ${png.length} bytes`);
    }
  } finally {
    engine.stop();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
