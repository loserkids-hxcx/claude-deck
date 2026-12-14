"use strict";

/**
 * Porta e token do servidor de hooks. Ficam fora do plugin (em %APPDATA%\ClaudeDeck\config.json)
 * porque os hooks instalados em ~/.claude/settings.json apontam para eles.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const DIR = path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "ClaudeDeck");
const FILE = path.join(DIR, "config.json");
const DEFAULT_PORT = 47620;

function loadConfig() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(FILE, "utf8")) || {};
  } catch {
    /* primeira vez */
  }
  let changed = false;
  if (!Number.isInteger(cfg.port) || cfg.port < 1024 || cfg.port > 65535) {
    cfg.port = DEFAULT_PORT;
    changed = true;
  }
  if (typeof cfg.token !== "string" || !/^[a-f0-9]{32}$/.test(cfg.token)) {
    cfg.token = crypto.randomBytes(16).toString("hex");
    changed = true;
  }
  if (changed) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2) + "\n");
  }
  return cfg;
}

/** Grava campos no config.json (mantém porta e token). */
function saveConfig(patch) {
  const cfg = { ...loadConfig(), ...patch };
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2) + "\n");
  return cfg;
}

module.exports = { loadConfig, saveConfig, CONFIG_FILE: FILE, CONFIG_DIR: DIR };
