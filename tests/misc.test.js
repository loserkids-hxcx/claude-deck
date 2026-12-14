"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { plugin } = require("./helpers");
const launcher = plugin("launcher.js");
const i18n = plugin("i18n.js");
const art = plugin("art.js");

test("resolveFolder: empty is the drive root; quotes and spaces are removed", () => {
  assert.equal(launcher.resolveFolder(""), launcher.rootFolder());
  assert.equal(launcher.resolveFolder("   "), launcher.rootFolder());
  assert.match(launcher.rootFolder(), /^[A-Z]:\\$/i);
  assert.equal(launcher.resolveFolder('"D:\\Projects"'), path.resolve("D:\\Projects"));
  assert.equal(launcher.resolveFolder("  D:\\Projects\\my-app  "), path.resolve("D:\\Projects\\my-app"));
});

test("folderExists", () => {
  assert.equal(launcher.folderExists(__dirname), true);
  assert.equal(launcher.folderExists(__filename), false);
  assert.equal(launcher.folderExists(path.join(__dirname, "does-not-exist-xyz")), false);
});

test("resolveLang: auto follows Studio; pt-PT and pt-BR become pt; anything else en", () => {
  assert.equal(i18n.resolveLang("auto", "pt-PT"), "pt");
  assert.equal(i18n.resolveLang("auto", "pt_BR"), "pt");
  assert.equal(i18n.resolveLang("auto", "en"), "en");
  assert.equal(i18n.resolveLang("auto", "zh_CN"), "en");
  assert.equal(i18n.resolveLang("en", "pt-PT"), "en");
  assert.equal(i18n.resolveLang("pt", "en"), "pt");
});

test("toolTag shortens tool names", () => {
  assert.equal(art.toolTag("PowerShell"), "PWSH");
  assert.equal(art.toolTag("WebFetch"), "WEB");
  assert.equal(art.toolTag("mcp__github__create_issue"), "CREATE");
  assert.equal(art.toolTag("Bash"), "BASH");
  assert.equal(art.toolTag(""), "");
});

test("stateStyle: labels in both languages and the mode on 'ready'", (t) => {
  t.after(() => i18n.setLang("pt"));
  i18n.setLang("pt");
  assert.equal(art.stateStyle({ state: "waiting", tool: "PowerShell" }, { pending: 2 }).label, "APROVAR");
  assert.equal(art.stateStyle({ state: "waiting", tool: "PowerShell" }, { pending: 2 }).right, "\u00d72 PWSH");
  assert.equal(art.stateStyle({ state: "ready", mode: "plan" }).right, "PLANO");
  assert.equal(art.stateStyle({ state: "ready", mode: "plan" }, { extra: 1 }).right, "+1");
  assert.equal(art.stateStyle({ state: "running", tool: "Bash" }).right, "");
  i18n.setLang("en");
  assert.equal(art.stateStyle({ state: "waiting", tool: "Bash" }).label, "APPROVE");
  assert.equal(art.stateStyle({ state: "done" }).label, "DONE");
  assert.equal(art.stateStyle({ state: "ready", mode: "plan" }).right, "PLAN");
  assert.equal(art.stateStyle({ state: "ready", mode: "acceptEdits" }).right, "EDITS");
});

test("built-in art: without the mascot the key draws the terminal; the cursor blinks", () => {
  const on = art.stateKeySvg(null, { state: "running" }, { frame: 0 });
  const off = art.stateKeySvg(null, { state: "running" }, { frame: 7 });
  assert.ok(!on.includes("<image"));
  assert.ok(on.includes("<polyline"));
  assert.notEqual(on, off);
  const thinking = art.stateKeySvg(null, { state: "thinking" }, { frame: 0 });
  assert.equal((thinking.match(/<circle cx="(66|84|102)"/g) || []).length, 3);
  assert.ok(art.stateKeySvg("data:image/png;base64,AAAA", { state: "running" }).includes("<image"));
});

test("themes: Claude colors, never pure white; the launcher is the Claude symbol", (t) => {
  t.after(() => art.setTheme("dark"));
  for (const name of ["dark", "light"]) {
    assert.equal(art.setTheme(name), name);
    const pal = art.palette();
    assert.ok(!pal.includes("#FFFFFF"), name);
    const svg = art.launcherKeySvg();
    assert.ok(svg.includes(`fill="${art.THEMES[name].logoBg}"`));
    assert.ok(svg.includes(`fill="${art.THEMES[name].logo}"`));
    assert.ok(!svg.includes("CLAUDE"));
    assert.ok(art.stateKeySvg(null, { state: "running" }).includes(art.THEMES[name].surface));
  }
  assert.equal(art.THEMES.dark.logoBg, art.THEMES.light.logo); // the two versions swap the colors
  assert.equal(art.THEMES.dark.logo, "#F4F3EE");
  assert.equal(art.THEMES.light.logoBg, "#F4F3EE");
  assert.equal(art.setTheme("nope"), "dark");
});

test("stateKeySvg makes a 196x196 SVG with escaped text", () => {
  const svg = art.stateKeySvg("data:image/png;base64,AAAA", { state: "tool", tool: "a<b>" });
  assert.match(svg, /^<svg[^>]+width="196" height="196"/);
  assert.ok(svg.includes("A&lt;B&gt;"));
  assert.ok(!svg.includes("a<b>"));
});
