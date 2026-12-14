"use strict";

/**
 * Optional mascot, from YOUR copy of Mascot Studio (the same as "Import mascot…" in the key panel):
 *
 *   git clone --depth 1 https://github.com/Harriszed/mascot-studio.git
 *   node scripts/import-mascots.js path/to/mascot-studio
 *
 * The GIFs go to %APPDATA%\ClaudeDeck\mascot (never into the repository or the plugin folder).
 * Restart Ulanzi Studio afterwards, or use the panel button, which reloads the keys by itself.
 */

const path = require("node:path");
const { PLUGIN_CODE } = require("./paths");
const { importMascots } = require(path.join(PLUGIN_CODE, "mascot-import"));

const sources = process.argv.slice(2);
if (!sources.length) {
  console.error("usage: node scripts/import-mascots.js <mascot-studio folder | folder with the GIFs>");
  process.exit(2);
}

try {
  const r = importMascots(sources, (m) => console.log(`  ${m}`));
  console.log(`Imported ${r.copied} animations, ${r.clips} "call Claude" clips -> ${r.dest}`);
  if (r.missing.length) console.log(`States without an animation (built-in art): ${r.missing.join(", ")}`);
  console.log("Restart Ulanzi Studio to use them.");
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
