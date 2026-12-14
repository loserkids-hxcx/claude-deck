"use strict";

/**
 * Small GIF toolkit (no dependencies besides the vendored omggif):
 * decode + composite frames, cover-crop resize, adaptive-palette GIF encode, PNG encode.
 */

const zlib = require("node:zlib");
const { GifReader, GifWriter } = require("../libs/core/vendor/omggif");

function gifSize(buf) {
  if (!buf || buf.length < 10 || buf.subarray(0, 3).toString("latin1") !== "GIF") return null;
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
}

/** Total loop length in ms (reads frame headers only, no pixel decoding). */
function gifDurationMs(buf) {
  const r = new GifReader(buf);
  let cs = 0;
  for (let f = 0; f < r.numFrames(); f++) cs += r.frameInfo(f).delay || 4;
  return cs * 10;
}

/** Decode every frame into full-canvas RGBA (disposal handled). Optionally keep only every Nth frame. */
function decodeFrames(buf, { maxFrames = 0 } = {}) {
  const r = new GifReader(buf);
  const w = r.width;
  const h = r.height;
  const total = r.numFrames();
  const step = maxFrames > 0 && total > maxFrames ? total / maxFrames : 1;
  const keep = new Set();
  for (let i = 0; i < total; i += step) keep.add(Math.floor(i));
  const canvas = new Uint8Array(w * h * 4);
  const frames = [];
  let pendingDelay = 0;
  for (let f = 0; f < total; f++) {
    const info = r.frameInfo(f);
    const prev = info.disposal === 3 ? canvas.slice() : null;
    r.decodeAndBlitFrameRGBA(f, canvas);
    pendingDelay += info.delay || 4;
    if (keep.has(f)) {
      frames.push({ rgba: canvas.slice(), delayCs: pendingDelay });
      pendingDelay = 0;
    } else if (frames.length) {
      frames[frames.length - 1].delayCs += info.delay || 4;
      pendingDelay = 0;
    }
    if (info.disposal === 2) {
      for (let y = info.y; y < info.y + info.height; y++) canvas.fill(0, (y * w + info.x) * 4, (y * w + info.x + info.width) * 4);
    } else if (prev) canvas.set(prev);
  }
  return { width: w, height: h, frames };
}

/** Box-filter resize that fills W x H and crops the overflow (like CSS object-fit: cover). */
function resizeCover(rgba, sw, sh, W, H, { bg = [0, 0, 0] } = {}) {
  const scale = Math.max(W / sw, H / sh);
  const offX = (sw * scale - W) / 2;
  const offY = (sh * scale - H) / 2;
  const step = 1 / scale;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy0 = (y + offY) * step;
    const sy1 = sy0 + step;
    for (let x = 0; x < W; x++) {
      const sx0 = (x + offX) * step;
      const sx1 = sx0 + step;
      let R = 0, G = 0, B = 0, n = 0;
      for (let yy = Math.max(0, Math.floor(sy0)); yy < Math.ceil(sy1) && yy < sh; yy++) {
        for (let xx = Math.max(0, Math.floor(sx0)); xx < Math.ceil(sx1) && xx < sw; xx++) {
          const o = (yy * sw + xx) * 4;
          const a = rgba[o + 3] / 255;
          R += rgba[o] * a + bg[0] * (1 - a);
          G += rgba[o + 1] * a + bg[1] * (1 - a);
          B += rgba[o + 2] * a + bg[2] * (1 - a);
          n++;
        }
      }
      const o = (y * W + x) * 4;
      out[o] = n ? R / n : bg[0];
      out[o + 1] = n ? G / n : bg[1];
      out[o + 2] = n ? B / n : bg[2];
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Bounding box {x0,y0,x1,y1} of opaque pixels across all frames, or null. */
function opaqueBox(d) {
  let x0 = d.width, y0 = d.height, x1 = -1, y1 = -1;
  for (const f of d.frames) {
    for (let y = 0; y < d.height; y++) {
      for (let x = 0; x < d.width; x++) {
        if (f.rgba[(y * d.width + x) * 4 + 3] > 16) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Crop every frame to a box (default: their own opaque box) plus pad. Returns a new decoded object. */
function trimFrames(d, box = opaqueBox(d), pad = 2) {
  if (!box) return d;
  let { x0, y0, x1, y1 } = box;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(d.width - 1, x1 + pad); y1 = Math.min(d.height - 1, y1 + pad);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const frames = d.frames.map((f) => {
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(f.rgba.subarray(((y + y0) * d.width + x0) * 4, ((y + y0) * d.width + x0 + w) * 4), y * w * 4);
    return { rgba: out, delayCs: f.delayCs };
  });
  return { width: w, height: h, frames };
}

/** Box-filter resize that fits inside W x H keeping aspect; transparent padding, premultiplied alpha. */
function resizeContain(rgba, sw, sh, W, H, { align = "center" } = {}) {
  const scale = Math.min(W / sw, H / sh);
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const ox = align === "bottom-right" ? W - dw : Math.floor((W - dw) / 2);
  const oy = align === "bottom-right" ? H - dh : Math.floor((H - dh) / 2);
  const step = 1 / scale;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < dh; y++) {
    const sy0 = y * step;
    const sy1 = sy0 + step;
    for (let x = 0; x < dw; x++) {
      const sx0 = x * step;
      const sx1 = sx0 + step;
      let R = 0, G = 0, B = 0, A = 0, n = 0;
      for (let yy = Math.floor(sy0); yy < Math.ceil(sy1) && yy < sh; yy++) {
        for (let xx = Math.floor(sx0); xx < Math.ceil(sx1) && xx < sw; xx++) {
          const o = (yy * sw + xx) * 4;
          const a = rgba[o + 3];
          R += rgba[o] * a; G += rgba[o + 1] * a; B += rgba[o + 2] * a; A += a; n++;
        }
      }
      const o = ((y + oy) * W + (x + ox)) * 4;
      if (A > 0) {
        out[o] = R / A; out[o + 1] = G / A; out[o + 2] = B / A;
      }
      out[o + 3] = n ? A / n : 0;
    }
  }
  return out;
}

/** Alpha-composite src (W x H, same size) over dst in place; returns dst. */
function compositeOver(dst, src) {
  for (let i = 0; i < dst.length; i += 4) {
    const a = src[i + 3] / 255;
    if (a <= 0) continue;
    dst[i] = src[i] * a + dst[i] * (1 - a);
    dst[i + 1] = src[i + 1] * a + dst[i + 1] * (1 - a);
    dst[i + 2] = src[i + 2] * a + dst[i + 2] * (1 - a);
    dst[i + 3] = 255;
  }
  return dst;
}

/**
 * Background GIF (kept at its size) + a transparent mascot GIF fitted into a box.
 * The mascot drives the timeline; the background frame shown is the one active at that time.
 * box = { x, y, w, h } in background pixels.
 */
function composeMascot(bgBuf, mascotBuf, box, { maxFrames = 48, crop = undefined } = {}) {
  const bg = decodeFrames(bgBuf, { maxFrames: 60 });
  const m = trimFrames(decodeFrames(mascotBuf, { maxFrames }), crop);
  const W = bg.width;
  const H = bg.height;
  const bgTotal = bg.frames.reduce((s, f) => s + (f.delayCs || 4), 0) || 1;
  const bgAt = (t) => {
    let acc = 0;
    const tt = t % bgTotal;
    for (const f of bg.frames) {
      acc += f.delayCs || 4;
      if (tt < acc) return f.rgba;
    }
    return bg.frames[0].rgba;
  };
  const frames = [];
  let t = 0;
  for (const f of m.frames) {
    const fitted = resizeContain(f.rgba, m.width, m.height, box.w, box.h, { align: "bottom-right" });
    const layer = new Uint8Array(W * H * 4);
    for (let y = 0; y < box.h; y++) {
      const dy = box.y + y;
      if (dy < 0 || dy >= H) continue;
      for (let x = 0; x < box.w; x++) {
        const dx = box.x + x;
        if (dx < 0 || dx >= W) continue;
        const so = (y * box.w + x) * 4;
        const doff = (dy * W + dx) * 4;
        layer[doff] = fitted[so]; layer[doff + 1] = fitted[so + 1]; layer[doff + 2] = fitted[so + 2]; layer[doff + 3] = fitted[so + 3];
      }
    }
    const base = Uint8Array.from(bgAt(t));
    frames.push({ rgba: compositeOver(base, layer), delayCs: f.delayCs });
    t += f.delayCs || 4;
  }
  return encodeGif(frames, W, H);
}

const key15 = (r, g, b) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

/**
 * Popularity palette (256 most frequent 15-bit colors) + nearest-color mapping.
 * transparent: pixels with alpha < 128 map to index 255 (palette keeps 255 real colors).
 */
function quantize(rgba, transparent = false) {
  const hist = new Map();
  const n = transparent ? 255 : 256;
  for (let i = 0; i < rgba.length; i += 4) {
    if (transparent && rgba[i + 3] < 128) continue;
    const k = key15(rgba[i], rgba[i + 1], rgba[i + 2]);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => e[0]);
  const pal = top.map((k) => [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4]);
  while (pal.length < 256) pal.push([0, 0, 0]);
  const cache = new Map();
  const idx = new Uint8Array(rgba.length / 4);
  for (let p = 0, i = 0; i < rgba.length; i += 4, p++) {
    if (transparent && rgba[i + 3] < 128) {
      idx[p] = 255;
      continue;
    }
    const k = key15(rgba[i], rgba[i + 1], rgba[i + 2]);
    let c = cache.get(k);
    if (c === undefined) {
      let best = Infinity;
      for (let j = 0; j < n; j++) {
        const d = (pal[j][0] - rgba[i]) ** 2 + (pal[j][1] - rgba[i + 1]) ** 2 + (pal[j][2] - rgba[i + 2]) ** 2;
        if (d < best) {
          best = d;
          c = j;
        }
      }
      cache.set(k, c);
    }
    idx[p] = c;
  }
  return { palette: pal.map(([a, b, c]) => (a << 16) | (b << 8) | c), idx };
}

function encodeGif(frames, W, H, { transparent = false } = {}) {
  const buf = Buffer.alloc(W * H * frames.length * 2 + 1024 * 1024);
  const gw = new GifWriter(buf, W, H, { loop: 0 });
  for (const f of frames) {
    const q = quantize(f.rgba, transparent);
    const opts = { palette: q.palette, delay: f.delayCs || 4 };
    if (transparent) Object.assign(opts, { transparent: 255, disposal: 2 });
    gw.addFrame(0, 0, W, H, q.idx, opts);
  }
  return Buffer.from(buf.subarray(0, gw.end()));
}

/** Resize a whole GIF to W x H (cover crop). */
function convertGif(buf, W, H, opts = {}) {
  const d = decodeFrames(buf, opts);
  const frames = d.frames.map((f) => ({ rgba: resizeCover(f.rgba, d.width, d.height, W, H), delayCs: f.delayCs }));
  return encodeGif(frames, W, H);
}

let CRC_TABLE = null;
function crc32(b) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = ~0;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

function encodePng(rgba, W, H) {
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * W * 4, W * 4).copy(raw, y * (W * 4 + 1) + 1);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

module.exports = { gifSize, gifDurationMs, decodeFrames, opaqueBox, trimFrames, resizeCover, resizeContain, compositeOver, composeMascot, encodeGif, convertGif, encodePng };
