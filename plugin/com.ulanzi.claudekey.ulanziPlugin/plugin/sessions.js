"use strict";

/**
 * Sessões do Claude Code vistas pelos hooks, uma por session_id, com o estado para a tecla.
 *
 * Estados (docs/PLANO.md): ready, thinking, reading, writing, running, searchCode, searchWeb,
 * directing, tool, waiting (precisa de você), done, error.
 *
 * Pedidos de permissão (Fase 3): o hook PermissionRequest fica esperando; a tecla responde
 * (approve). O Claude não avisa quando o pedido é respondido no terminal (docs/FASE0.md), então o
 * pedido expira com PostToolUse/PostToolUseFailure da mesma ferramenta, Stop, StopFailure,
 * UserPromptSubmit, SessionEnd, ou o processo do claude morrendo.
 *
 * Fim de sessão: SessionEnd, ou o processo do claude morrer (PID vindo do SessionStart). Sem PID
 * (plugin iniciado com a sessão já aberta), a sessão parada some depois de IDLE_EXPIRE_MS.
 */

const { EventEmitter } = require("node:events");

const DONE_MS = 5000;
const ERROR_MS = 10000;
const IDLE_EXPIRE_MS = 30 * 60 * 1000;
const CHECK_MS = 5000;

const TOOL_STATE = {
  Read: "reading", NotebookRead: "reading",
  Edit: "writing", Write: "writing", MultiEdit: "writing", NotebookEdit: "writing",
  Bash: "running", PowerShell: "running",
  Grep: "searchCode", Glob: "searchCode", LS: "searchCode",
  WebSearch: "searchWeb", WebFetch: "searchWeb",
  Agent: "directing", Task: "directing",
};

const WORKING = new Set(["thinking", "reading", "writing", "running", "searchCode", "searchWeb", "directing", "tool"]);

/** Estado mostrado: com pedido pendente é sempre "waiting". */
const shown = (s) => (s.pending.length ? "waiting" : s.state);

/** Prioridade para escolher a sessão mostrada: maior primeiro. */
function rank(s) {
  const st = typeof s === "string" ? s : shown(s);
  if (st === "waiting") return 5;
  if (st === "error") return 4;
  if (WORKING.has(st)) return 3;
  if (st === "done") return 2;
  return 1;
}

/** Valor de cabeçalho com variável de ambiente: vazio quando não definida ("%VAR%" do cmd). */
function envHeader(v) {
  const s = String(v || "").trim();
  return !s || /^%[A-Z0-9_]+%$/i.test(s) ? "" : s;
}

const sameCall = (a, b) => a.tool_name === b.tool_name && JSON.stringify(a.tool_input || {}) === JSON.stringify(b.tool_input || {});

/** Corpo da resposta ao PermissionRequest. kind: once | session. */
function decision(ev, kind) {
  const d = { behavior: "allow" };
  let applied = "once";
  if (kind === "session") {
    // Só regras (addRules) e só na memória da sessão; trocas de modo (setMode) e pastas ficam de
    // fora: a tecla nunca muda o modo da sessão sem você ver (docs/FASE0.md). Sem regra: uma vez.
    const rules = (Array.isArray(ev.permission_suggestions) ? ev.permission_suggestions : [])
      .filter((x) => x && x.type === "addRules" && x.behavior === "allow")
      .map((x) => ({ ...x, destination: "session" }));
    if (rules.length) {
      d.updatedPermissions = rules;
      applied = "session";
    }
  }
  return { body: { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: d } }, applied };
}

class Sessions extends EventEmitter {
  constructor({ logger = () => {} } = {}) {
    super();
    this.logger = logger;
    this.map = new Map();
    this.seq = 0;
    this.timer = setInterval(() => this.sweep(), CHECK_MS);
    this.timer.unref?.();
  }

  /** Origem da sessão: "orca" (ignorada), "deck" (aberta por uma tecla), "app" ou "cli". */
  static origin({ key, entry, orca }) {
    if (orca || entry === "orca") return "orca";
    if (key) return "deck";
    if (/desktop|app/i.test(entry)) return "app";
    return "cli";
  }

  /**
   * ev: corpo do hook; meta: { key, entry, orca, pid } dos cabeçalhos.
   * reply(body|null): só no PermissionRequest; responde o hook (null = sem decisão).
   */
  handle(ev, meta = {}, reply = null) {
    const id = ev && ev.session_id;
    const name = ev && ev.hook_event_name;
    const m = { key: envHeader(meta.key), entry: envHeader(meta.entry), orca: envHeader(meta.orca), pid: Number(envHeader(meta.pid)) || 0 };
    const origin = Sessions.origin(m);
    if (!id || !name || origin === "orca") {
      if (reply) reply(null);
      return;
    }

    if (name === "SessionEnd") {
      const s = this.map.get(id);
      if (s) {
        this.expire(s, () => true, "fim da sessão");
        this.map.delete(id);
        this.changed(`fim ${id.slice(0, 8)} (${ev.reason || "?"})`);
      }
      return;
    }

    let s = this.map.get(id);
    if (!s) {
      s = { id, origin, key: m.key, entry: m.entry, pid: 0, cwd: "", mode: "", state: "ready", tool: "", since: Date.now(), until: 0, seen: Date.now(), pending: [] };
      this.map.set(id, s);
      this.changed(`sessão ${id.slice(0, 8)} origem=${origin} tecla=${m.key || "-"} entry=${m.entry || "-"}`);
    }
    if (m.pid) s.pid = m.pid;
    if (m.key && !s.key) s.key = m.key;
    if (m.entry && !s.entry) s.entry = m.entry;
    if (ev.cwd) s.cwd = ev.cwd;
    if (ev.permission_mode && ev.permission_mode !== s.mode) {
      s.mode = ev.permission_mode;
      this.changed();
    }
    s.seen = Date.now();

    const tool = ev.tool_name || "";
    switch (name) {
      case "SessionStart":
        this.set(s, "ready");
        break;
      case "UserPromptSubmit":
        this.expire(s, () => true, "novo pedido do usuário");
        this.set(s, "thinking");
        break;
      case "PostToolUse":
      case "PostToolUseFailure":
        this.expire(s, (p) => sameCall(p.ev, ev), "respondido no terminal");
        this.set(s, "thinking");
        break;
      case "PreToolUse":
        this.set(s, TOOL_STATE[tool] || "tool", tool);
        break;
      case "PermissionRequest":
        if (reply) {
          const p = { n: ++this.seq, ev, reply, at: Date.now() };
          s.pending.push(p);
          this.logger("info", `pedido #${p.n} ${tool} na sessão ${id.slice(0, 8)}`);
        }
        this.set(s, "waiting", tool);
        this.changed();
        break;
      case "Stop":
        this.expire(s, () => true, "fim da vez");
        this.set(s, "done", "", DONE_MS);
        break;
      case "StopFailure":
        this.expire(s, () => true, "erro");
        this.set(s, "error", ev.error || "", ERROR_MS);
        break;
      default:
        break;
    }
  }

  /** Tira pedidos pendentes (respondidos no terminal etc.), devolvendo resposta vazia ao hook. */
  expire(s, match, why) {
    const keep = [];
    for (const p of s.pending) {
      if (match(p)) {
        p.reply(null);
        this.logger("info", `pedido #${p.n} expirado (${why})`);
      } else keep.push(p);
    }
    if (keep.length !== s.pending.length) {
      s.pending = keep;
      this.changed();
    }
  }

  /** O Claude desistiu do hook (conexão fechada, tempo limite): tira o pedido da fila. */
  dropped(sessionId, reply) {
    const s = this.map.get(sessionId);
    if (!s) return;
    const before = s.pending.length;
    s.pending = s.pending.filter((p) => p.reply !== reply);
    if (s.pending.length !== before) this.changed("pedido abandonado pelo Claude");
  }

  /**
   * Aprova o pedido mais antigo entre as sessões dadas. kind: once | session.
   * minAgeMs: ignora pedidos recém-chegados (toque que já vinha a caminho).
   * Retorna { ok, applied, tool, n } ou { ok: false, reason }.
   */
  approve(list, kind, { minAgeMs = 500 } = {}) {
    let best = null;
    for (const s of list) for (const p of s.pending) if (!best || p.at < best.p.at) best = { s, p };
    if (!best) return { ok: false, reason: "nada pendente" };
    if (Date.now() - best.p.at < minAgeMs) return { ok: false, reason: "pedido acabou de chegar" };
    const { s, p } = best;
    const { body, applied } = decision(p.ev, kind);
    s.pending = s.pending.filter((x) => x !== p);
    p.reply(body);
    const tool = p.ev.tool_name || "";
    this.set(s, TOOL_STATE[tool] || "tool", tool);
    this.changed(`pedido #${p.n} ${tool} aprovado pela tecla (${applied})`);
    return { ok: true, applied, tool, n: p.n };
  }

  set(s, state, tool = "", forMs = 0) {
    const before = `${s.state}|${s.tool}`;
    s.state = state;
    s.tool = tool;
    s.since = Date.now();
    s.until = forMs ? Date.now() + forMs : 0;
    if (`${s.state}|${s.tool}` !== before) this.changed();
  }

  changed(why) {
    if (why) this.logger("info", why);
    this.emit("change");
  }

  /** done/error voltam a ready; sessões mortas ou paradas há muito tempo somem. */
  sweep() {
    const now = Date.now();
    let dirty = false;
    for (const s of this.map.values()) {
      if (s.until && now >= s.until) {
        s.state = "ready";
        s.tool = "";
        s.until = 0;
        dirty = true;
      }
      const gone = s.pid ? !alive(s.pid) : rank(s) <= 2 && now - s.seen > IDLE_EXPIRE_MS;
      if (gone) {
        this.expire(s, () => true, "sessão encerrada");
        this.map.delete(s.id);
        this.logger("info", `sessão ${s.id.slice(0, 8)} encerrada (${s.pid ? `processo ${s.pid} terminou` : "sem atividade"})`);
        dirty = true;
      }
    }
    if (dirty) this.emit("change");
  }

  /** Sessões que uma tecla acompanha: "tecla" = só as que ela abriu; "auto" = todas (sem Orca). */
  forKey(keyId, mode) {
    const all = [...this.map.values()];
    return mode === "auto" ? all : all.filter((s) => s.key === keyId);
  }

  /** A sessão mais urgente da lista (empate: a que mudou por último). */
  static pick(list) {
    return list.reduce((best, s) => (!best || rank(s) > rank(best) || (rank(s) === rank(best) && s.since > best.since) ? s : best), null);
  }

  /** Resumo para a tecla e o painel. */
  static view(s) {
    return s ? { id: s.id, state: shown(s), tool: s.pending.length ? s.pending[0].ev.tool_name || "" : s.tool, mode: s.mode, pid: s.pid, pending: s.pending.length } : null;
  }

  list() {
    return [...this.map.values()].map((s) => ({ id: s.id.slice(0, 8), origin: s.origin, key: s.key, entry: s.entry, pid: s.pid, cwd: s.cwd, mode: s.mode, state: shown(s), tool: s.tool, pending: s.pending.length }));
  }

  /** Ao encerrar o plugin: devolve todos os pedidos ao terminal. */
  stop() {
    clearInterval(this.timer);
    for (const s of this.map.values()) this.expire(s, () => true, "plugin encerrado");
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

module.exports = { Sessions, TOOL_STATE, rank, shown, decision };
