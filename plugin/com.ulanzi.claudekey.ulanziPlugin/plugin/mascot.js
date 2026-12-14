"use strict";

/**
 * Mascot frames for the state keys (optional; same scheme as Orca Deck's plugin/mascots.js):
 * GIFs in %APPDATA%\ClaudeDeck\mascot (imported by plugin/mascot-import.js), one crop for every
 * state (the mascot keeps its size), at most 36 frames (the D200X does not show long GIFs).
 * Without the mascot the keys use the built-in art (plugin/art.js).
 */

const fs = require("node:fs");
const path = require("node:path");
const { decodeFrames, opaqueBox, trimFrames, resizeContain, encodePng } = require("./gif-tools");
const { CONFIG_DIR } = require("./config");

const MASCOT_DIR = path.join(CONFIG_DIR, "mascot");
const DIR = MASCOT_DIR;
const MAX_FRAMES = 36;

/** Animações de cada estado da tecla; o plugin alterna entre elas. */
const VARIANTS = {
  ready: ["idle-fluid", "idle", "idle-breathe", "idle-look-around", "idle-wizard-hat"],
  thinking: ["thinking-fluid", "thinking", "thinking-wizard-hat"],
  reading: ["reading-fluid", "reading", "reading-wizard-hat"],
  writing: ["writing-fluid", "writing", "typing-fluid", "typing", "writing-sunglasses"],
  running: ["running-commands-fluid", "running-commands", "running-commands-sunglasses"],
  searchCode: ["searching-code-fluid", "searching-code"],
  searchWeb: ["searching-web-fluid", "searching-web"],
  directing: ["directing-helpers-fluid", "directing-helpers"],
  tool: ["using-tool-fluid", "using-tool"],
  waiting: ["waiting-for-you-fluid", "waiting-for-you"],
  done: ["done-fluid", "done"],
  error: ["error-propeller-cap"],
};

const ALL = [...new Set(Object.values(VARIANTS).flat())];

const exists = (name) => {
  try {
    return fs.statSync(path.join(DIR, `${name}.gif`)).isFile();
  } catch {
    return false;
  }
};

/** Mantém no máximo max quadros; o tempo dos descartados vai para o anterior. */
function thinFrames(frames, max) {
  if (frames.length <= max) return frames;
  const out = [];
  for (let i = 0; i < frames.length; i++) {
    const slot = Math.floor((i * max) / frames.length);
    if (out.length <= slot) out.push({ ...frames[i], delayCs: frames[i].delayCs || 10 });
    else out[out.length - 1].delayCs += frames[i].delayCs || 10;
  }
  return out;
}

class Mascot {
  constructor() {
    this._crop = undefined;
    this._keys = new Map();
  }

  get installed() {
    return exists("idle") || exists("thinking");
  }

  /** Variações disponíveis de um estado. */
  variants(state) {
    return (VARIANTS[state] || []).filter(exists);
  }

  /** Corte único: mediana das bordas de todas as animações + margem (como o Orca Deck). */
  cropBox() {
    if (this._crop !== undefined) return this._crop;
    const boxes = ALL.filter(exists).map((n) => opaqueBox(decodeFrames(fs.readFileSync(path.join(DIR, `${n}.gif`)), { maxFrames: 16 }))).filter(Boolean);
    if (!boxes.length) return (this._crop = null);
    const med = (k) => boxes.map((b) => b[k]).sort((a, b) => a - b)[Math.floor(boxes.length / 2)];
    const m = 14;
    this._crop = { x0: med("x0") - m, y0: med("y0") - m, x1: med("x1") + m, y1: med("y1") + m };
    return this._crop;
  }

  /** Quadros PNG (data URI, fundo transparente) de W x H; cache por animação. */
  keyFrames(name, W = 176, H = 136) {
    const key = `${name}|${W}x${H}`;
    if (this._keys.has(key)) return this._keys.get(key);
    if (!exists(name)) return null;
    const d = trimFrames(decodeFrames(fs.readFileSync(path.join(DIR, `${name}.gif`)), { maxFrames: 120 }), this.cropBox());
    const list = thinFrames(d.frames, MAX_FRAMES).map((f) => ({
      png: "data:image/png;base64," + encodePng(resizeContain(f.rgba, d.width, d.height, W, H), W, H).toString("base64"),
      delayCs: f.delayCs || 10,
    }));
    this._keys.set(key, list);
    while (this._keys.size > 40) this._keys.delete(this._keys.keys().next().value);
    return list;
  }

  /** Duração (ms) de uma animação na tecla. */
  loopMs(name) {
    const f = this.keyFrames(name);
    return f ? f.reduce((s, x) => s + x.delayCs, 0) * 10 : 0;
  }
}

module.exports = { Mascot, VARIANTS, ALL, thinFrames, MASCOT_DIR };
