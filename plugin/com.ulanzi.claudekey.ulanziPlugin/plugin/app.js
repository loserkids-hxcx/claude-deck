"use strict";

/**
 * Claude Deck — serviço do plugin (Node do Ulanzi Studio).
 * Fase 1: o toque abre o Claude Code CLI na pasta escolhida no painel.
 * Fase 2: hooks do Claude Code -> estado de cada sessão -> animação na tecla.
 * Fase 3: aprovar pedidos de permissão pela tecla.
 *
 * A tecla:
 *   sem sessão ............ toque/segurar: abre o claude
 *   precisa de você ....... toque: aprova uma vez · segurar: aprova para a sessão
 *   ociosa (pronto) ....... toque: troca o modo (Shift+Tab) · segurar: troca o modelo   (configurável)
 *   trabalhando ........... toque: traz a janela · segurar: abre outra sessão
 */

const fs = require("node:fs");
const path = require("node:path");
const { DeckApp, BaseAction } = require("../libs/core/ulanzi-app");
const { ArtEngine } = require("../libs/core/art-engine");
const { InspectorBridge } = require("./inspector-bridge");
const launcher = require("./launcher");
const hooks = require("./hooks-config");
const { loadConfig, saveConfig } = require("./config");
const { resolveLang, setLang, getLang, L } = require("./i18n");
const { HookServer } = require("./hook-server");
const { Sessions } = require("./sessions");
const { focusProcess } = require("./focus");
const { Mascot } = require("./mascot");
const { downloadMascots, buildThemeClips, clipsDir, MASCOT_DIR } = require("./mascot-import");
const art = require("./art");

const PLUGIN_UUID = "com.loserkids.deck.claude";
const ACTION_LAUNCH = `${PLUGIN_UUID}.launch`;
const PLUGIN_ROOT = path.resolve(__dirname, "..");

/** Built-in art (no mascot): 10 frames of 0.1 s (cursor blink, "thinking" dots, approve pulse). */
const GLYPH_FRAMES = 10;
const GLYPH_CS = 10;

const MIN_CLIP_MS = 6000; // tempo mínimo de cada animação antes de sortear outra do mesmo estado
const MIN_SWITCH_MS = 1200; // intervalo mínimo entre trocas de estado na tecla (o aparelho é lento)
const LONG_PRESS_MS = 1000; // padrão do "segurar"; cada tecla pode mudar (600 a 3000 ms)

/** Teclas mandadas ao claude na tecla ociosa. */
const KEYS_MODE = ["shift+tab"];
const KEYS_MODEL = ["alt+p", "wait600", "down", "wait150", "s"];

/** Clipes grandes do "chamar o Claude" (mascote opcional, gerados por plugin/mascot-import.js). */
function loadLauncherClips(theme, mascotInstalled, log = () => {}) {
  const dir = clipsDir(theme);
  if (mascotInstalled && !fs.existsSync(path.join(dir, "clips.json"))) {
    try {
      buildThemeClips(theme, (m) => log("info", `mascote: ${m}`)); // imported before themes existed
    } catch (err) {
      log("warn", `mascote: ${err.message}`);
    }
  }
  try {
    const index = JSON.parse(fs.readFileSync(path.join(dir, "clips.json"), "utf8"));
    return (index.launcher || []).filter((c) => c && c.file && fs.existsSync(path.join(dir, c.file))).map((c) => ({ ...c, path: path.join(dir, c.file) }));
  } catch {
    return [];
  }
}

/** Configurações da tecla (salvas pelo Studio, por tecla). */
const DEFAULTS = {
  abrirEm: "wt", // wt | cmd  (app: Fase 5)
  pasta: "", // vazio = raiz do disco
  sessoes: "tecla", // tecla = só as que esta tecla abriu | auto = todas, menos as do Orca
  toqueOcioso: "modo", // modo = Shift+Tab | janela = só trazer a janela
  segurarOcioso: "modelo", // modelo = próximo modelo | nova = abrir outra sessão
  segurarMs: LONG_PRESS_MS, // tempo para contar como "segurar"
};

const IDLE = new Set(["ready", "done"]);

class ClaudeAction extends BaseAction {
  get conf() {
    return { ...DEFAULTS, ...this.settings };
  }

  /** Identificador desta tecla, repassado ao claude em CLAUDE_DECK. */
  get keyId() {
    return String(this.actionid || this.key || "tecla").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "tecla";
  }

  get longPressMs() {
    const ms = Number(this.conf.segurarMs);
    return Number.isFinite(ms) ? Math.min(3000, Math.max(600, ms)) : LONG_PRESS_MS;
  }

  onActivated() {
    this.sig = null;
    this.update(true);
  }

  onSettings() {
    if (this.app && this.app.sessions) this.update();
  }

  setActive(active) {
    super.setActive(active);
    if (!this.active) this.stopTimers();
  }

  destroy() {
    this.stopTimers();
  }

  stopTimers() {
    clearTimeout(this._rotTimer);
    clearTimeout(this._switchTimer);
    this._switchTimer = null;
  }

  sessions() {
    return this.app.sessions.forKey(this.keyId, this.conf.sessoes);
  }

  current() {
    return Sessions.pick(this.sessions());
  }

  /** Recalcula o que a tecla mostra (no máximo uma troca de estado a cada MIN_SWITCH_MS). */
  update(now = false) {
    if (!this.active) return;
    const list = this.sessions();
    const v = Sessions.view(Sessions.pick(list));
    const state = v ? v.state : "launcher";
    if (state !== this.state) {
      const wait = now ? 0 : Math.max(0, (this._switchedAt || 0) + MIN_SWITCH_MS - Date.now());
      if (wait > 0) {
        if (!this._switchTimer) this._switchTimer = setTimeout(() => {
          this._switchTimer = null;
          this.update(true);
        }, wait);
        return;
      }
      this.app.log("info", `tecla ${this.keyId.slice(0, 8)}: ${this.state || "-"} -> ${state}${v ? ` (sessão ${v.id.slice(0, 8)}${v.tool ? `, ${v.tool}` : ""})` : ""}`);
      this.state = state;
      this._switchedAt = Date.now();
      this.variant = null;
    }
    this.view = v;
    this.extra = Math.max(0, list.length - 1);
    this.pendingCount = list.reduce((n, s) => n + s.pending.length, 0);
    this.render();
  }

  /** Desenha o estado atual; troca a variação da animação de tempos em tempos. */
  render(rotate = false) {
    if (!this.active) return;
    const m = this.app.mascot;
    if (this.state === "launcher") return this.renderLauncher(rotate);
    const variants = this.app.mascotOn ? m.variants(this.state) : [];
    if (!variants.length) return this.renderGlyph();
    if (!this.variant || !variants.includes(this.variant) || rotate) {
      const others = variants.length > 1 ? variants.filter((n) => n !== this.variant) : variants;
      this.variant = rotate ? others[Math.floor(Math.random() * others.length)] : this.variant && variants.includes(this.variant) ? this.variant : variants[0];
    }
    const v = this.view;
    const sig = `${this.variant}|${v.state}|${v.tool}|${v.mode}|${this.extra}|${this.pendingCount}`;
    if (sig !== this.sig) {
      this.sig = sig;
      const frames = m.keyFrames(this.variant);
      const list = frames.map((f, i) => ({ svg: art.stateKeySvg(f.png, v, { extra: this.extra, pending: this.pendingCount, frame: i }), delayCs: f.delayCs }));
      this.drawFrames(list, `${v.state}-${this.variant}`);
    }
    this.scheduleRotation(variants.length > 1 ? Math.max(MIN_CLIP_MS, m.loopMs(this.variant)) : 0);
  }

  /** Desenha uma lista de quadros SVG como GIF na tecla (descarta resultados antigos). */
  drawFrames(list, hint) {
    const seq = (this._seq = (this._seq || 0) + 1);
    this.app.art
      .renderGifFile(list, { fileNameHint: `${art.getTheme()}-${hint}`, palette: art.palette() })
      .then((gif) => {
        if (this.active && seq === this._seq) this.app.setGifPathIcon(this, gif);
      })
      .catch((err) => this.app.log("error", `desenho da tecla: ${err.message}`));
  }

  /** Estado sem mascote: a arte própria (terminal), na cor do estado. */
  renderGlyph() {
    const v = this.view;
    const sig = `glyph|${v.state}|${v.tool}|${v.mode}|${this.extra}|${this.pendingCount}`;
    this.scheduleRotation(0);
    if (sig === this.sig) return;
    this.sig = sig;
    const list = Array.from({ length: GLYPH_FRAMES }, (_, i) => ({ svg: art.stateKeySvg(null, v, { extra: this.extra, pending: this.pendingCount, frame: i }), delayCs: GLYPH_CS }));
    this.drawFrames(list, `glyph-${v.state}`);
  }

  /** Sem sessão: o GIF grande do mascote, sorteando os clipes; sem mascote, a arte própria. */
  renderLauncher(rotate) {
    const clips = this.app.mascotOn ? this.app.launcherClips : [];
    if (!clips.length) {
      this.scheduleRotation(0);
      if (this.sig === "launcher-glyph") return;
      this.sig = "launcher-glyph";
      return this.drawFrames([{ svg: art.launcherKeySvg(), delayCs: 100 }], "launcher");
    }
    let clip = clips.find((c) => c.name === this._launcherClip);
    if (!clip || rotate || this.sig !== "launcher") {
      const others = clips.length > 1 ? clips.filter((c) => c.name !== this._launcherClip) : clips;
      clip = others[Math.floor(Math.random() * others.length)];
      this._launcherClip = clip.name;
      this.sig = "launcher";
      this._seq = (this._seq || 0) + 1;
      this.app.setGifPathIcon(this, clip.path);
    }
    this.scheduleRotation(clips.length > 1 ? clip.ms * Math.max(1, Math.ceil(MIN_CLIP_MS / clip.ms)) : 0);
  }

  scheduleRotation(ms) {
    clearTimeout(this._rotTimer);
    if (!ms) return;
    this._rotTimer = setTimeout(() => {
      this.sig = this.state === "launcher" ? "launcher" : null;
      this.render(true);
    }, ms);
    this._rotTimer.unref?.();
  }

  // ------------------------------------------------------------------ toques

  async invoke() {
    const v = Sessions.view(this.current());
    if (!v) return this.launch();
    if (v.state === "waiting") return this.approve("once");
    if (IDLE.has(v.state) && this.conf.toqueOcioso === "modo") return this.send(v, KEYS_MODE, "modo");
    return this.send(v, [], "janela");
  }

  onLongPress() {
    const v = Sessions.view(this.current());
    if (!v) return this.launch();
    if (v.state === "waiting") return this.approve("session");
    if (IDLE.has(v.state) && this.conf.segurarOcioso === "modelo") return this.send(v, KEYS_MODEL, "modelo");
    return this.launch();
  }

  approve(kind) {
    const r = this.app.sessions.approve(this.sessions(), kind);
    if (r.ok) {
      if (kind === "session" && r.applied !== "session") this.app.toast(L(`Claude Deck: ${r.tool} aprovado só desta vez (não havia regra para a sessão).`, `Claude Deck: ${r.tool} approved once (no rule for the session).`));
      return;
    }
    this.app.log("info", `toque ignorado: ${r.reason}`);
  }

  /** Traz a janela da sessão e, se houver, manda teclas. */
  async send(v, keys, what) {
    const r = await focusProcess(v.pid, keys);
    this.app.log("info", `${what} na sessão ${v.id.slice(0, 8)} (pid ${v.pid || "?"}): ${r}`);
    if (r === "ok") return;
    this.app.toast(v.pid
      ? L("Claude Deck: não consegui trazer a janela dessa sessão.", "Claude Deck: could not bring that session's window to the front.")
      : L("Claude Deck: sessão aberta antes do plugin; não sei qual é a janela.", "Claude Deck: session opened before the plugin; its window is unknown."));
    this.app.showAlert(this);
  }

  async launch() {
    const { pasta, abrirEm } = this.conf;
    try {
      const r = await launcher.launchClaude({ pasta, abrirEm, keyId: this.keyId });
      this.lastLaunch = { at: Date.now(), ...r };
      this.app.log("info", `Claude aberto via ${r.via} em ${r.folder} (tecla ${this.keyId})`);
    } catch (err) {
      this.app.log("warn", `Falha ao abrir o Claude: ${err.message}`);
      this.app.toast(`Claude Deck: ${err.message}`);
      this.app.showAlert(this);
    }
  }

  inspectorStatus() {
    const folder = launcher.resolveFolder(this.conf.pasta);
    const v = Sessions.view(this.current());
    return {
      folder,
      folderOk: launcher.folderExists(folder),
      root: launcher.rootFolder(),
      keyId: this.keyId,
      showing: v ? { id: v.id.slice(0, 8), state: v.state, tool: v.tool, mode: v.mode, pending: v.pending } : null,
      count: this.sessions().length,
      lastLaunch: this.lastLaunch || null,
    };
  }
}

class ClaudeDeckApp extends DeckApp {
  constructor() {
    super({
      pluginUuid: PLUGIN_UUID,
      pluginRoot: PLUGIN_ROOT,
      createAction: (app, event) => (event.uuid === ACTION_LAUNCH ? new ClaudeAction(app, event) : null),
    });
    this.mascot = new Mascot();
    this.art = new ArtEngine();
    this.config = loadConfig();
    this.applyLang();
    art.setTheme(this.config.theme);
    this.launcherClips = loadLauncherClips(art.getTheme(), this.mascot.installed, (l, m) => this.log(l, m));
    this.sessions =new Sessions({ logger: (l, m) => this.log(l, m) });
    this.sessions.on("change", () => this.broadcast((a) => a.update()));
    this.hookServer = new HookServer({
      port: this.config.port,
      token: this.config.token,
      logger: (l, m) => this.log(l, m),
      onEvent: (ev, meta, reply) => this.sessions.handle(ev, meta, reply),
      onDropped: (sessionId, reply) => this.sessions.dropped(sessionId, reply),
    });
    this.bridge = new InspectorBridge({
      pluginRoot: PLUGIN_ROOT,
      logger: (l, m) => this.log(l, m),
      statusProvider: (actionid) => this.inspectorStatus(this.actions.get(actionid)),
      actionHandler: (body) => this.handleInspectorAction(body, this.actions.get(body.actionid)),
    });
  }

  async start() {
    try {
      await this.bridge.start();
    } catch (err) {
      this.log("warn", `Canal do painel indisponível: ${err.message}`);
    }
    await this.hookServer.start();
    this.connect();
  }

  /** Idioma: preferência do config.json ("auto" = idioma do Studio). Redesenha as teclas se mudar. */
  applyLang() {
    const before = getLang();
    const lang = setLang(resolveLang(this.config.lang || "auto", this.language));
    if (lang !== before && this.actions) {
      this.broadcast((a) => {
        a.sig = null;
        a.render();
      });
    }
    return lang;
  }

  /** Mascote em uso: importado e ligado no painel ("Mascote: Com"). Desligado, as teclas usam a arte própria. */
  get mascotOn() {
    return this.config.mascot !== false && this.mascot.installed;
  }

  /**
   * Baixa o mascote do repositório do Mascot Studio (só na primeira vez que se escolhe "Com mascote").
   * As teclas seguem com a arte própria até terminar; se falhar, a opção volta para "Sem".
   */
  fetchMascot() {
    if (this.mascotDownload) return this.mascotDownload;
    this.mascotError = "";
    this.log("info", "mascote: baixando do Mascot Studio");
    this.mascotDownload = downloadMascots((m) => this.log("info", `mascote: ${m}`))
      .then(() => this.reloadMascot())
      .catch((err) => {
        this.mascotError = err.message;
        this.config = saveConfig({ mascot: false });
        this.log("warn", `mascote: ${err.message}`);
        this.toast(L("Claude Deck: não consegui baixar o mascote (sem internet?).", "Claude Deck: could not download the mascot (offline?)."));
      })
      .finally(() => (this.mascotDownload = null));
    return this.mascotDownload;
  }

  /** Redesenha todas as teclas do zero. */
  redrawAll() {
    this.broadcast((a) => {
      a.sig = null;
      a.variant = null;
      a.render();
    });
  }

  /** Recarrega o mascote (depois de importar ou remover) e redesenha as teclas. */
  reloadMascot() {
    this.mascot = new Mascot();
    this.launcherClips = loadLauncherClips(art.getTheme(), this.mascot.installed, (l, m) => this.log(l, m));
    this.redrawAll();
  }

  broadcast(fn) {
    for (const a of this.actions.values()) if (a.active) this._safeCall("broadcast", () => fn(a));
  }

  inspectorStatus(action) {
    return {
      type: "status",
      claude: launcher.findClaude(),
      wt: Boolean(launcher.findWindowsTerminal()),
      mascot: { installed: this.mascot.installed, enabled: this.config.mascot !== false, downloading: Boolean(this.mascotDownload), error: this.mascotError || "", clips: this.launcherClips.length, dir: MASCOT_DIR },
      hooks: { ...hooks.status(this.config), server: this.hookServer.server ? "ok" : this.hookServer.error || "parado", port: this.config.port },
      sessions: this.sessions.list(),
      lang: getLang(),
      langPref: this.config.lang || "auto",
      theme: art.getTheme(),
      action: action ? action.inspectorStatus() : null,
    };
  }

  async handleInspectorAction(body, action) {
    switch (body?.type) {
      case "test":
        if (action) await action.invoke();
        return true;
      case "pickFolder":
        return launcher.pickFolder(action ? launcher.resolveFolder(action.conf.pasta) : launcher.rootFolder(), L("Pasta onde o Claude vai abrir", "Folder where Claude opens"));
      case "setLang": {
        const pref = ["auto", "pt", "en"].includes(body.lang) ? body.lang : "auto";
        this.config = saveConfig({ lang: pref });
        this.applyLang();
        return true;
      }
      case "setMascot": {
        const on = body.on !== false;
        this.config = saveConfig({ mascot: on });
        if (on && !this.mascot.installed) this.fetchMascot(); // first time: download, then switch
        else this.redrawAll();
        return true;
      }
      case "setTheme": {
        const name = body.theme === "light" ? "light" : "dark";
        this.config = saveConfig({ theme: name });
        if (art.getTheme() !== name) {
          art.setTheme(name);
          this.reloadMascot();
        }
        return true;
      }
      case "installHooks": {
        const r = hooks.install(this.config);
        this.log("info", `Hooks instalados (backup: ${r.backup || "nenhum"})`);
        return r;
      }
      case "uninstallHooks": {
        const r = hooks.uninstall();
        this.log("info", `Hooks removidos (backup: ${r.backup || "nenhum"})`);
        return r;
      }
      default:
        return false;
    }
  }

  stop() {
    this.sessions.stop();
    this.hookServer.stop();
    this.bridge.stop();
    this.art.stop();
  }
}

if (require.main === module) {
  const app = new ClaudeDeckApp();
  app.start().catch((err) => {
    app.log("error", `Falha ao iniciar: ${err?.stack || err}`);
    process.exit(1);
  });
  const shutdown = () => {
    app.stop();
    process.exit(0);
  };
  process.once("exit", (code) => app.log("info", `Serviço encerrado (código ${code})`));
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

module.exports = { ClaudeDeckApp, ClaudeAction, DEFAULTS };
