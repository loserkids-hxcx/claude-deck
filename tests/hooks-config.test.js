"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { plugin } = require("./helpers");
const hooks = plugin("hooks-config.js");

const CFG = { port: 47620, token: "0123456789abcdef0123456789abcdef" };

/** settings.json de mentira com hooks "do Orca" nos mesmos eventos e outras chaves. */
const ORIGINAL = {
  model: "opus",
  permissions: { allow: ["Bash(git status)"] },
  hooks: {
    SessionStart: [{ hooks: [{ type: "command", command: "orca-hook session-start" }] }],
    PermissionRequest: [{ matcher: "*", hooks: [{ type: "http", url: "http://127.0.0.1:9999/orca/hook" }] }],
    Notification: [{ hooks: [{ type: "command", command: "orca-hook notify" }] }],
  },
};

function tmpSettings(content = ORIGINAL) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-deck-test-"));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "settings.json");
  if (content !== null) fs.writeFileSync(file, JSON.stringify(content, null, 2));
  return file;
}

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

test("install acrescenta os nossos hooks sem tirar os dos outros", () => {
  const file = tmpSettings();
  assert.equal(hooks.status(CFG, file).state, "missing");
  const { backup } = hooks.install(CFG, file);
  assert.ok(backup && fs.existsSync(backup));
  assert.deepEqual(read(backup), ORIGINAL);

  const s = read(file);
  assert.equal(s.model, "opus");
  assert.deepEqual(s.permissions, ORIGINAL.permissions);
  assert.deepEqual(s.hooks.Notification, ORIGINAL.hooks.Notification);
  assert.deepEqual(s.hooks.SessionStart[0], ORIGINAL.hooks.SessionStart[0]);
  assert.deepEqual(s.hooks.PermissionRequest[0], ORIGINAL.hooks.PermissionRequest[0]);
  for (const ev of hooks.EVENTS) {
    const mine = s.hooks[ev].flatMap((g) => g.hooks).filter(hooks.isOurs);
    assert.equal(mine.length, 1, ev);
  }
  assert.equal(hooks.status(CFG, file).state, "ok");
});

test("install duas vezes não duplica; porta nova deixa 'outdated' até reinstalar", () => {
  const file = tmpSettings();
  hooks.install(CFG, file);
  hooks.install(CFG, file);
  const s = read(file);
  for (const ev of hooks.EVENTS) assert.equal(s.hooks[ev].flatMap((g) => g.hooks).filter(hooks.isOurs).length, 1, ev);
  const other = { ...CFG, port: 47999 };
  assert.equal(hooks.status(other, file).state, "outdated");
  hooks.install(other, file);
  assert.equal(hooks.status(other, file).state, "ok");
});

test("uninstall volta ao original", () => {
  const file = tmpSettings();
  hooks.install(CFG, file);
  const { backup } = hooks.uninstall(file);
  assert.ok(backup);
  assert.deepEqual(read(file), ORIGINAL);
  assert.equal(hooks.status(CFG, file).state, "missing");
});

test("uninstall sem hooks nossos não grava nada", () => {
  const file = tmpSettings();
  const before = fs.readFileSync(file, "utf8");
  assert.equal(hooks.uninstall(file).backup, null);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("sem settings.json: install cria o arquivo; uninstall deixa só o que não é nosso", () => {
  const file = tmpSettings(null);
  const { backup } = hooks.install(CFG, file);
  assert.equal(backup, null);
  assert.equal(hooks.status(CFG, file).state, "ok");
  hooks.uninstall(file);
  assert.deepEqual(read(file), {});
});

test("settings.json inválido: status 'error' e install não mexe no arquivo", () => {
  const file = tmpSettings(null);
  fs.writeFileSync(file, "{ isto não é json");
  assert.equal(hooks.status(CFG, file).state, "error");
  assert.throws(() => hooks.install(CFG, file));
  assert.equal(fs.readFileSync(file, "utf8"), "{ isto não é json");
});

test("PermissionRequest espera até 600 s; SessionStart é command", () => {
  const e = hooks.ourEntries(CFG);
  assert.equal(e.PermissionRequest.hooks[0].type, "http");
  assert.equal(e.PermissionRequest.hooks[0].timeout, 600);
  assert.equal(e.SessionStart.hooks[0].type, "command");
  assert.equal(e.SessionEnd.hooks[0].type, "command");
  assert.ok(JSON.stringify(e).includes(CFG.token));
});
