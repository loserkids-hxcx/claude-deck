"use strict";

/**
 * Claude Deck hooks in ~/.claude/settings.json, without Ulanzi Studio.
 *
 *   node scripts/hooks.js status
 *   node scripts/hooks.js install      (backs up first; only adds)
 *   node scripts/hooks.js uninstall    (backs up first; removes only Claude Deck's hooks)
 *   node scripts/hooks.js print        (shows the hooks that would be installed)
 *   --file <settings.json>             use another file (tests)
 */

const path = require("node:path");
const { PLUGIN_CODE } = require("./paths");
const hooks = require(path.join(PLUGIN_CODE, "hooks-config"));
const { loadConfig, CONFIG_FILE } = require(path.join(PLUGIN_CODE, "config"));

const cmd = process.argv[2] || "status";
const i = process.argv.indexOf("--file");
const file = i > 0 ? path.resolve(process.argv[i + 1]) : hooks.SETTINGS_FILE;
const cfg = loadConfig();

switch (cmd) {
  case "status":
    console.log(`${file}\nport ${cfg.port} (config: ${CONFIG_FILE})`);
    console.log(hooks.status(cfg, file));
    break;
  case "install":
    console.log(hooks.install(cfg, file));
    console.log(hooks.status(cfg, file));
    break;
  case "uninstall":
    console.log(hooks.uninstall(file));
    console.log(hooks.status(cfg, file));
    break;
  case "print":
    console.log(JSON.stringify(hooks.ourEntries(cfg), null, 2));
    break;
  default:
    console.error("usage: node scripts/hooks.js status|install|uninstall|print [--file settings.json]");
    process.exit(1);
}
