"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Separate data folder: the importer writes to %APPDATA%\ClaudeDeck\mascot (read at require time).
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "claude-deck-mascot-"));
process.env.APPDATA = path.join(TMP, "appdata");
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const { plugin } = require("./helpers");
const T = plugin("gif-tools.js");
const { importMascots, removeMascots, MASCOT_DIR, clipsDir } = plugin("mascot-import.js");
const { Mascot } = plugin("mascot.js");

/** A tiny animated GIF drawn here (a moving square), standing in for a mascot animation. */
function fakeGif(n = 4) {
  const W = 40;
  const frames = Array.from({ length: n }, (_, i) => {
    const rgba = new Uint8Array(W * W * 4);
    for (let y = 10; y < 30; y++) for (let x = 5 + i; x < 25 + i; x++) rgba.set([200, 120, 80, 255], (y * W + x) * 4);
    return { rgba, delayCs: 10 };
  });
  return T.encodeGif(frames, W, W, { transparent: true });
}

function mascotStudioCopy(names) {
  const src = path.join(TMP, `mascot-studio-${Math.random().toString(36).slice(2)}`);
  const dir = path.join(src, "public", "mascot", "gifs");
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) fs.writeFileSync(path.join(dir, `${n}.gif`), fakeGif());
  fs.writeFileSync(path.join(dir, "not-used.gif"), fakeGif());
  fs.writeFileSync(path.join(dir, "idle.gif.txt"), "x");
  return src;
}

test("imports only the animations it uses, builds the launcher clips", () => {
  const src = mascotStudioCopy(["idle", "thinking", "greeting", "walking", "waiting-for-you"]);
  const r = importMascots([src]);
  assert.equal(r.copied, 5);
  assert.equal(r.clips, 2);
  assert.ok(fs.existsSync(path.join(MASCOT_DIR, "idle.gif")));
  assert.ok(!fs.existsSync(path.join(MASCOT_DIR, "not-used.gif")));
  assert.ok(fs.existsSync(path.join(MASCOT_DIR, "SOURCE.txt")));
  for (const [theme, corner] of [["dark", [0x14, 0x14, 0x13]], ["light", [0xf4, 0xf3, 0xee]]]) {
    const dir = clipsDir(theme);
    const index = JSON.parse(fs.readFileSync(path.join(dir, "clips.json"), "utf8"));
    assert.deepEqual(index.launcher.map((c) => c.name).sort(), ["greeting", "walking"]);
    for (const c of index.launcher) {
      const gif = T.decodeFrames(fs.readFileSync(path.join(dir, c.file)));
      assert.equal(gif.width, 196);
      assert.ok(gif.frames.length <= 36);
      const px = [...gif.frames[0].rgba.slice(0, 3)]; // corner = theme background (5-bit palette)
      px.forEach((v, i) => assert.ok(Math.abs(v - corner[i]) <= 8, `${theme} ${px}`));
    }
  }
  assert.ok(r.missing.includes("error"));
  assert.ok(!r.missing.includes("thinking"));

  const m = new Mascot();
  assert.equal(m.installed, true);
  assert.deepEqual(m.variants("thinking"), ["thinking"]);
  const frames = m.keyFrames("thinking");
  assert.ok(frames.length > 0 && frames[0].png.startsWith("data:image/png;base64,"));
});

test("a folder with no usable GIF keeps the current mascot", () => {
  importMascots([mascotStudioCopy(["idle"])]);
  const empty = path.join(TMP, "empty");
  fs.mkdirSync(empty, { recursive: true });
  assert.throws(() => importMascots([empty]), /No mascot GIFs/);
  assert.ok(fs.existsSync(path.join(MASCOT_DIR, "idle.gif")));
});

test("remove goes back to the built-in art", () => {
  importMascots([mascotStudioCopy(["idle"])]);
  assert.equal(removeMascots(), true);
  assert.equal(new Mascot().installed, false);
  assert.equal(removeMascots(), false);
});
