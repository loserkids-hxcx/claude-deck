"use strict";

/**
 * Instala e remove os hooks do Claude Deck em ~/.claude/settings.json.
 *
 * Regras (AGENTS.md): backup antes de gravar; só acrescentar (os hooks do Orca e de outros ficam
 * intactos); os nossos são reconhecidos pela URL ".../claude-deck/hook".
 *
 * - SessionStart e SessionEnd: "command" (SessionStart não aceita http; no SessionEnd o http
 *   imprime ECONNREFUSED com o Studio fechado). Passam por cmd.exe para expandir %CLAUDE_PID%,
 *   que o Claude só define para processos filhos: é assim que o plugin sabe quando a sessão morre.
 * - Demais eventos: "http" (sem processo novo a cada ferramenta). Os cabeçalhos levam variáveis do
 *   Claude: CLAUDE_DECK (tecla que abriu), CLAUDE_CODE_ENTRYPOINT e ORCA_APP_VERSION (filtro do Orca).
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SETTINGS_FILE = path.join(os.homedir(), ".claude", "settings.json");
const MARK = "/claude-deck/hook";
const ENV_VARS = ["CLAUDE_DECK", "CLAUDE_CODE_ENTRYPOINT", "ORCA_APP_VERSION"];

const COMMAND_EVENTS = ["SessionStart", "SessionEnd"];
const HTTP_EVENTS = {
  UserPromptSubmit: { timeout: 3 },
  PreToolUse: { matcher: "*", timeout: 3 },
  PostToolUse: { matcher: "*", timeout: 3 },
  PostToolUseFailure: { matcher: "*", timeout: 3 },
  // Fica esperando o toque na tecla (o diálogo do terminal continua valendo em paralelo).
  PermissionRequest: { matcher: "*", timeout: 600 },
  Stop: { timeout: 3 },
  StopFailure: { timeout: 3 },
};
const EVENTS = [...COMMAND_EVENTS, ...Object.keys(HTTP_EVENTS)];

function ourEntries({ port, token }) {
  const url = `http://127.0.0.1:${port}${MARK}`;
  const cmd = {
    type: "command",
    command: process.env.ComSpec || "C:\\WINDOWS\\System32\\cmd.exe",
    // um argumento por pedaço e sem espaços: aspas não sobrevivem à passagem para o cmd
    args: [
      "/d", "/c", "curl.exe", "-s", "-o", "nul", "-m", "2",
      "-H", "Content-Type:application/json",
      "-H", `X-Claude-Deck-Token:${token}`,
      "-H", "X-Deck-Pid:%CLAUDE_PID%",
      "-H", "X-Deck-Key:%CLAUDE_DECK%",
      "-H", "X-Deck-Entry:%CLAUDE_CODE_ENTRYPOINT%",
      "-H", "X-Deck-Orca:%ORCA_APP_VERSION%",
      "--data-binary", "@-", url, "2>nul", "&", "exit", "/b", "0",
    ],
    timeout: 5,
  };
  const http = (timeout) => ({
    type: "http",
    url,
    timeout,
    headers: {
      "X-Claude-Deck-Token": token,
      "X-Deck-Key": "$CLAUDE_DECK",
      "X-Deck-Entry": "$CLAUDE_CODE_ENTRYPOINT",
      "X-Deck-Orca": "$ORCA_APP_VERSION",
    },
    allowedEnvVars: ENV_VARS,
  });
  const out = {};
  for (const ev of COMMAND_EVENTS) out[ev] = { hooks: [cmd] };
  for (const [ev, o] of Object.entries(HTTP_EVENTS)) out[ev] = { ...(o.matcher ? { matcher: o.matcher } : {}), hooks: [http(o.timeout)] };
  return out;
}

const isOurs = (hook) => JSON.stringify(hook || {}).includes(MARK);

function readSettings(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, "utf8");
  const s = JSON.parse(text); // erro de JSON: não mexer no arquivo
  if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error("settings.json não é um objeto JSON");
  if (s.hooks && (typeof s.hooks !== "object" || Array.isArray(s.hooks))) throw new Error('"hooks" do settings.json não é um objeto');
  return s;
}

/** Tira os nossos hooks de todos os eventos (os dos outros ficam). */
function stripOurs(settings) {
  const hooks = settings.hooks || {};
  for (const ev of Object.keys(hooks)) {
    if (!Array.isArray(hooks[ev])) continue;
    const groups = hooks[ev].map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) })).filter((g) => g.hooks.length);
    if (groups.length) hooks[ev] = groups;
    else delete hooks[ev];
  }
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  return settings;
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function write(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backup = null;
  if (fs.existsSync(file)) {
    backup = `${file}.claude-deck-${stamp()}.bak`;
    fs.copyFileSync(file, backup);
  }
  const tmp = `${file}.claude-deck-tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n");
  fs.renameSync(tmp, file);
  return backup;
}

/** Instala (ou atualiza) os nossos hooks. Retorna { backup }. */
function install(cfg, file = SETTINGS_FILE) {
  const settings = stripOurs(readSettings(file));
  settings.hooks = settings.hooks || {};
  for (const [ev, group] of Object.entries(ourEntries(cfg))) {
    settings.hooks[ev] = [...(Array.isArray(settings.hooks[ev]) ? settings.hooks[ev] : []), group];
  }
  return { backup: write(file, settings) };
}

/** Remove os nossos hooks. Retorna { backup } (null se não havia nada nosso). */
function uninstall(file = SETTINGS_FILE) {
  const before = readSettings(file);
  if (status({ port: 0, token: "" }, file).found === 0) return { backup: null };
  return { backup: write(file, stripOurs(before)) };
}

/**
 * "ok": todos os eventos com o nosso hook e na porta/token atuais; "outdated": há hooks nossos,
 * mas diferentes; "missing": nenhum; "error": settings.json ilegível.
 */
function status(cfg, file = SETTINGS_FILE) {
  let settings;
  try {
    settings = readSettings(file);
  } catch (err) {
    return { state: "error", error: err.message, found: 0 };
  }
  const want = ourEntries(cfg);
  let found = 0;
  let exact = 0;
  for (const ev of EVENTS) {
    const mine = (settings.hooks?.[ev] || []).flatMap((g) => (g.hooks || []).filter(isOurs));
    if (mine.length) found++;
    if (mine.length === 1 && JSON.stringify(mine[0]) === JSON.stringify(want[ev].hooks[0])) exact++;
  }
  return { state: exact === EVENTS.length ? "ok" : found ? "outdated" : "missing", found, total: EVENTS.length };
}

module.exports = { SETTINGS_FILE, EVENTS, MARK, ourEntries, install, uninstall, status, isOurs };
