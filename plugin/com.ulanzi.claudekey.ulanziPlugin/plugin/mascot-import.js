"use strict";

/**
 * Optional mascot: copies the animations from YOUR copy of Mascot Studio
 * (https://github.com/Harriszed/mascot-studio) into %APPDATA%\ClaudeDeck\mascot and builds the
 * short "call Claude" clips there.
 *
 * The Claude character belongs to Anthropic and no redistribution license is granted for the
 * artwork, so Claude Deck never ships it: it stays on your computer, outside the plugin folder
 * (plugin updates keep it). Nothing from the source folder is executed; GIFs are validated.
 */

const fs = require("node:fs");
const path = require("node:path");
const T = require("./gif-tools");
const { CONFIG_DIR } = require("./config");
const { ALL, VARIANTS, MASCOT_DIR } = require("./mascot");

const CLIPS_DIR = path.join(MASCOT_DIR, "clips");
/** Background of the "call Claude" clips per theme (the clips are pre-rendered, one set each). */
const CLIP_BG = { dark: "#141413", light: "#F4F3EE" };
const clipsDir = (theme) => path.join(CLIPS_DIR, CLIP_BG[theme] ? theme : "dark");
const SIZE = 196;
const PAD = 6;
const MIN_CS = 300; // short loops repeat until they last at least this long
const MAX_FRAMES = 36; // the D200X shows a yellow "?" instead of long GIFs

/** "Call Claude" key (no session): calm animations only, or an idle key looks busy. */
const LAUNCHER = ["greeting", "greeting-crown", "idle-breathe", "idle-look-around", "idle-wizard-hat", "walking"];
const SLOW = { walking: 4 }; // the source walk cycle lasts 0.2 s, too frantic for a key

const WANTED = new Set([...ALL, ...LAUNCHER]);

const hasGifs = (d) => {
  try {
    return fs.statSync(d).isDirectory() && fs.readdirSync(d).some((f) => f.endsWith(".gif"));
  } catch {
    return false;
  }
};

/** Folders with GIFs inside a source: a Mascot Studio clone/download, or a folder of GIFs. */
function gifDirs(src) {
  return [path.join(src, "public", "mascot", "gifs"), path.join(src, "mascot", "gifs"), path.join(src, "gifs"), src].filter(hasGifs);
}

/** Keep at most max frames; a dropped frame gives its time to the previous kept one. */
function thin(frames, max) {
  if (frames.length <= max) return frames;
  const out = [];
  const step = frames.length / max;
  for (let i = 0; i < frames.length; i++) {
    if (Math.floor(i / step) === out.length && out.length < max) out.push({ ...frames[i] });
    else out[out.length - 1].delayCs += frames[i].delayCs;
  }
  return out;
}

/** Each animation as 196x196 frames on bg, all with the same crop (same size and floor line). */
function renderClips(names, bg = "#141413") {
  const [br, bgc, bb] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  const clips = names.map((name) => ({ name, ...T.decodeFrames(fs.readFileSync(path.join(MASCOT_DIR, `${name}.gif`))) }));
  const boxes = clips.map((c) => T.opaqueBox(c)).filter(Boolean);
  const box = {
    x0: Math.min(...boxes.map((b) => b.x0)),
    y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)),
    y1: Math.max(...boxes.map((b) => b.y1)),
  };
  const inner = SIZE - PAD * 2;
  return clips.map((clip) => {
    const d = T.trimFrames(clip, box, 0);
    const cycle = d.frames.map((f) => {
      const fit = T.resizeContain(f.rgba, d.width, d.height, inner, inner);
      const layer = new Uint8Array(SIZE * SIZE * 4);
      for (let y = 0; y < inner; y++) layer.set(fit.subarray(y * inner * 4, (y + 1) * inner * 4), ((y + PAD) * SIZE + PAD) * 4);
      const base = new Uint8Array(SIZE * SIZE * 4);
      for (let i = 0; i < base.length; i += 4) base.set([br, bgc, bb, 255], i);
      return { rgba: T.compositeOver(base, layer), delayCs: (f.delayCs || 10) * (SLOW[clip.name] || 1) };
    });
    const length = cycle.reduce((s, f) => s + f.delayCs, 0);
    const frames = [];
    for (let i = 0; i < Math.max(1, Math.ceil(MIN_CS / length)); i++) frames.push(...cycle);
    return { name: clip.name, frames: thin(frames, MAX_FRAMES) };
  });
}

/** Builds the launcher clips + clips.json of one theme from the imported GIFs. */
function buildThemeClips(theme, log = () => {}) {
  const dir = clipsDir(theme);
  fs.rmSync(dir, { recursive: true, force: true });
  const names = LAUNCHER.filter((n) => fs.existsSync(path.join(MASCOT_DIR, `${n}.gif`)));
  const index = { launcher: [] };
  if (!names.length) return index;
  fs.mkdirSync(dir, { recursive: true });
  for (const clip of renderClips(names, CLIP_BG[theme] || CLIP_BG.dark)) {
    const file = `launcher--${clip.name}.gif`;
    fs.writeFileSync(path.join(dir, file), T.encodeGif(clip.frames, SIZE, SIZE));
    const ms = clip.frames.reduce((s, f) => s + f.delayCs, 0) * 10;
    index.launcher.push({ name: clip.name, file, ms });
    log(`${theme}/${file}: ${clip.frames.length} frames, ${(ms / 1000).toFixed(1)} s`);
  }
  fs.writeFileSync(path.join(dir, "clips.json"), JSON.stringify(index, null, 2) + "\n");
  return index;
}

/** Builds the clips of every theme. */
function buildClips(log = () => {}) {
  fs.rmSync(CLIPS_DIR, { recursive: true, force: true });
  let index = { launcher: [] };
  for (const theme of Object.keys(CLIP_BG)) index = buildThemeClips(theme, log);
  return index;
}

/**
 * Imports the mascot from one or more folders. Returns { copied, clips, missing, dest }.
 * Throws when no usable GIF is found (the current mascot is kept).
 */
function importMascots(sources, log = () => {}) {
  const found = new Map();
  for (const src of sources) {
    for (const dir of gifDirs(path.resolve(src))) {
      for (const f of fs.readdirSync(dir)) {
        const m = /^([a-z0-9-]+)\.gif$/.exec(f);
        if (!m || !WANTED.has(m[1]) || found.has(m[1])) continue;
        const buf = fs.readFileSync(path.join(dir, f));
        if (T.gifSize(buf)) found.set(m[1], buf);
      }
    }
  }
  if (!found.size) throw new Error(`No mascot GIFs found in: ${sources.join(", ")}`);

  fs.rmSync(MASCOT_DIR, { recursive: true, force: true });
  fs.mkdirSync(MASCOT_DIR, { recursive: true });
  for (const [name, buf] of found) fs.writeFileSync(path.join(MASCOT_DIR, `${name}.gif`), buf);
  fs.writeFileSync(
    path.join(MASCOT_DIR, "SOURCE.txt"),
    "Copied from a local copy of Mascot Studio (https://github.com/Harriszed/mascot-studio).\n" +
      "Unofficial community project; the Claude character belongs to Anthropic. Not for redistribution.\n",
  );
  log(`${found.size} GIFs -> ${MASCOT_DIR}`);
  const index = buildClips(log);
  const missing = Object.keys(VARIANTS).filter((s) => !VARIANTS[s].some((n) => found.has(n)));
  return { copied: found.size, clips: index.launcher.length, missing, dest: MASCOT_DIR };
}

/** Mascot Studio's public GIFs (downloaded on the user's computer, never redistributed). */
const SOURCE_URL = "https://raw.githubusercontent.com/Harriszed/mascot-studio/main/public/mascot/gifs/";

async function fetchGif(name, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(SOURCE_URL + encodeURIComponent(name) + ".gif", { signal: ctrl.signal, headers: { "User-Agent": "claude-deck" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    return T.gifSize(buf) ? buf : null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads the animations Claude Deck uses straight from Mascot Studio's GitHub repository and
 * imports them (same as importMascots). Only GIFs are fetched; nothing is sent about the user.
 */
async function downloadMascots(log = () => {}) {
  const tmp = fs.mkdtempSync(path.join(CONFIG_DIR, "download-"));
  try {
    const names = [...WANTED];
    let got = 0;
    for (let i = 0; i < names.length; i += 6) {
      const batch = names.slice(i, i + 6);
      const bufs = await Promise.all(batch.map((n) => fetchGif(n)));
      bufs.forEach((buf, k) => {
        if (!buf) return;
        fs.writeFileSync(path.join(tmp, `${batch[k]}.gif`), buf);
        got++;
      });
    }
    log(`${got} GIFs downloaded from Mascot Studio`);
    if (!got) throw new Error("Mascot Studio download returned no GIFs");
    return importMascots([tmp], log);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Removes the imported mascot (the keys go back to the built-in art). */
function removeMascots() {
  const had = fs.existsSync(MASCOT_DIR);
  fs.rmSync(MASCOT_DIR, { recursive: true, force: true });
  return had;
}

module.exports = { importMascots, downloadMascots, removeMascots, SOURCE_URL, buildClips, buildThemeClips, clipsDir, CLIPS_DIR, MASCOT_DIR, LAUNCHER, CONFIG_DIR };
