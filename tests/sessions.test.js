"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { plugin } = require("./helpers");
const { Sessions, decision } = plugin("sessions.js");

const ev = (name, extra = {}) => ({ session_id: "s1", hook_event_name: name, cwd: "C:\\proj", ...extra });
const DECK = { key: "tecla1", entry: "cli" };

function make() {
  const s = new Sessions();
  test.after(() => s.stop());
  return s;
}

/** Hook de permissão falso: guarda o que a tecla respondeu. */
function fakeReply() {
  const r = (body) => {
    r.calls.push(body);
  };
  r.calls = [];
  return r;
}

test("estados seguem os hooks: pensar, ferramenta, concluído", () => {
  const s = make();
  s.handle(ev("SessionStart"), DECK);
  assert.equal(Sessions.view(Sessions.pick(s.forKey("tecla1", "tecla"))).state, "ready");
  s.handle(ev("UserPromptSubmit"), DECK);
  assert.equal(s.map.get("s1").state, "thinking");
  s.handle(ev("PreToolUse", { tool_name: "Read" }), DECK);
  assert.equal(s.map.get("s1").state, "reading");
  s.handle(ev("PreToolUse", { tool_name: "PowerShell" }), DECK);
  assert.equal(s.map.get("s1").state, "running");
  s.handle(ev("PreToolUse", { tool_name: "mcp__x__y" }), DECK);
  assert.equal(s.map.get("s1").state, "tool");
  s.handle(ev("PostToolUse", { tool_name: "mcp__x__y" }), DECK);
  assert.equal(s.map.get("s1").state, "thinking");
  s.handle(ev("Stop"), DECK);
  assert.equal(s.map.get("s1").state, "done");
  s.handle(ev("SessionEnd", { reason: "exit" }), DECK);
  assert.equal(s.map.size, 0);
});

test("sessões do Orca são ignoradas e o pedido delas volta vazio", () => {
  const s = make();
  const r = fakeReply();
  s.handle(ev("PermissionRequest", { tool_name: "Bash" }), { entry: "orca" }, r);
  assert.equal(s.map.size, 0);
  assert.deepEqual(r.calls, [null]);
  s.handle(ev("SessionStart"), { orca: "1.2.3" });
  assert.equal(s.map.size, 0);
});

test("cabeçalho com %VAR% literal do cmd conta como vazio", () => {
  const s = make();
  s.handle(ev("SessionStart"), { key: "%CLAUDE_DECK%", entry: "cli", pid: "%CLAUDE_PID%" });
  const x = s.map.get("s1");
  assert.equal(x.origin, "cli");
  assert.equal(x.key, "");
  assert.equal(x.pid, 0);
});

test("forKey: 'tecla' só as sessões da tecla, 'auto' todas", () => {
  const s = make();
  s.handle(ev("SessionStart"), DECK);
  s.handle({ ...ev("SessionStart"), session_id: "s2" }, { entry: "cli" });
  assert.equal(s.forKey("tecla1", "tecla").length, 1);
  assert.equal(s.forKey("outra", "tecla").length, 0);
  assert.equal(s.forKey("outra", "auto").length, 2);
});

test("pedido pendente mostra 'waiting' e ganha na escolha da sessão", () => {
  const s = make();
  s.handle(ev("UserPromptSubmit"), DECK);
  s.handle({ ...ev("PreToolUse", { tool_name: "Read" }), session_id: "s2" }, DECK);
  s.handle(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "ls" } }), DECK, fakeReply());
  const v = Sessions.view(Sessions.pick(s.forKey("tecla1", "tecla")));
  assert.equal(v.id, "s1");
  assert.equal(v.state, "waiting");
  assert.equal(v.tool, "Bash");
  assert.equal(v.pending, 1);
});

test("aprovar: ignora pedido recém-chegado e depois responde allow", () => {
  const s = make();
  const r = fakeReply();
  s.handle(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "ls" } }), DECK, r);
  const list = s.forKey("tecla1", "tecla");
  assert.equal(s.approve(list, "once").ok, false); // menos de 500 ms
  const res = s.approve(list, "once", { minAgeMs: 0 });
  assert.equal(res.ok, true);
  assert.equal(res.applied, "once");
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].hookSpecificOutput.decision.behavior, "allow");
  assert.equal(r.calls[0].hookSpecificOutput.decision.updatedPermissions, undefined);
  assert.equal(s.map.get("s1").pending.length, 0);
  assert.equal(s.map.get("s1").state, "running");
  assert.equal(s.approve(list, "once", { minAgeMs: 0 }).ok, false);
});

test("aprovar o mais antigo primeiro", () => {
  const s = make();
  const a = fakeReply();
  const b = fakeReply();
  s.handle(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "a" } }), DECK, a);
  s.handle(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "b" } }), DECK, b);
  s.map.get("s1").pending[0].at -= 10; // garante a ordem mesmo no mesmo milissegundo
  s.approve(s.forKey("tecla1", "tecla"), "once", { minAgeMs: 0 });
  assert.equal(a.calls.length, 1);
  assert.equal(b.calls.length, 0);
});

test("pedido respondido no terminal expira pelo PostToolUse da mesma chamada", () => {
  const s = make();
  const a = fakeReply();
  const b = fakeReply();
  const call = { tool_name: "Bash", tool_input: { command: "ls" } };
  s.handle(ev("PermissionRequest", call), DECK, a);
  s.handle(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "pwd" } }), DECK, b);
  s.handle(ev("PostToolUse", call), DECK);
  assert.deepEqual(a.calls, [null]);
  assert.equal(b.calls.length, 0);
  s.handle(ev("Stop"), DECK);
  assert.deepEqual(b.calls, [null]);
  assert.equal(s.map.get("s1").pending.length, 0);
});

test("dropped tira o pedido abandonado pelo Claude", () => {
  const s = make();
  const r = fakeReply();
  s.handle(ev("PermissionRequest", { tool_name: "Bash" }), DECK, r);
  s.dropped("s1", r);
  assert.equal(s.map.get("s1").pending.length, 0);
  assert.equal(r.calls.length, 0);
});

test("stop devolve todos os pedidos ao terminal", () => {
  const s = new Sessions();
  const r = fakeReply();
  s.handle(ev("PermissionRequest", { tool_name: "Bash" }), DECK, r);
  s.stop();
  assert.deepEqual(r.calls, [null]);
});

test("decision 'session' aplica só addRules/allow, sempre na sessão", () => {
  const req = {
    tool_name: "Bash",
    permission_suggestions: [
      { type: "addRules", behavior: "allow", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "curl:*" }] },
      { type: "setMode", mode: "acceptEdits", destination: "session" },
      { type: "addDirectories", directories: ["C:\\x"], destination: "session" },
    ],
  };
  const { body, applied } = decision(req, "session");
  assert.equal(applied, "session");
  const ups = body.hookSpecificOutput.decision.updatedPermissions;
  assert.equal(ups.length, 1);
  assert.equal(ups[0].type, "addRules");
  assert.equal(ups[0].destination, "session");
});

test("decision 'session' sem regra aprova uma vez (nunca setMode)", () => {
  const req = { tool_name: "PowerShell", permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] };
  const { body, applied } = decision(req, "session");
  assert.equal(applied, "once");
  assert.equal(body.hookSpecificOutput.decision.updatedPermissions, undefined);
  assert.equal(body.hookSpecificOutput.hookEventName, "PermissionRequest");
});
