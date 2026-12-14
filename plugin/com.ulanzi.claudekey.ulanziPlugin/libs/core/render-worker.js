"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { parentPort } = require("node:worker_threads");
const { initWasm, Resvg } = require("./vendor/resvg");
const { GifWriter } = require("./vendor/omggif");

let fontConfigPromise = null;

async function getFontConfig() {
  if (fontConfigPromise) return fontConfigPromise;
  fontConfigPromise = (async () => {
    const wasmBytes = await fs.readFile(path.join(__dirname, "vendor/resvg/index_bg.wasm"));
    await initWasm(wasmBytes);

    const winFonts = path.join(process.env.SystemRoot || "C:\\Windows", "Fonts");
    const candidates = process.platform === "win32"
      ? [
          [path.join(winFonts, "segoeui.ttf"), "Segoe UI"],
          [path.join(winFonts, "segoeuib.ttf"), "Segoe UI"],
          [path.join(winFonts, "arialbd.ttf"), "Arial"],
          [path.join(winFonts, "arial.ttf"), "Arial"],
          [path.join(winFonts, "msyh.ttc"), "Microsoft YaHei"],
        ]
      : [
          ["/System/Library/Fonts/Supplemental/Arial.ttf", "Arial"],
          ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "Arial"],
          ["/Library/Fonts/Arial.ttf", "Arial"],
          ["/System/Library/Fonts/Helvetica.ttc", "Helvetica"],
          ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DejaVu Sans"],
          ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DejaVu Sans"],
        ];

    const fontBuffers = [];
    let defaultFontFamily = "sans-serif";
    for (const [file, family] of candidates) {
      try {
        const buf = await fs.readFile(file);
        fontBuffers.push(buf);
        if (defaultFontFamily === "sans-serif") defaultFontFamily = family;
        if (fontBuffers.length >= 2) break;
      } catch {
        /* try next candidate */
      }
    }

    return {
      fontBuffers,
      defaultFontFamily,
      sansSerifFamily: defaultFontFamily,
      loadSystemFonts: false,
    };
  })();
  return fontConfigPromise;
}

function renderSvgToRgba(svg, fontConfig) {
  const resvg = new Resvg(svg, { font: fontConfig });
  const rendered = resvg.render();
  return {
    width: rendered.width,
    height: rendered.height,
    pixels: rendered.pixels, // Uint8Array RGBA
    png: rendered.asPng(),
  };
}

/**
 * With extra colors (the theme's exact colors, "#RRGGBB"): a 6x6x6 cube (216 slots) plus up to 40
 * exact slots. Each pixel takes the nearest of its cube color and the extra colors, so flat theme
 * colors stay exact (no white, no shift) and edges still blend. Transparent pixels take the first
 * extra color (the theme background). Without extras: the fixed palette below.
 */
function quantizeWithExtras(rgba, width, height, extras) {
  const palette = new Array(256).fill(0);
  let idx = 0;
  for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) palette[idx++] = ((r * 51) << 16) | ((g * 51) << 8) | (b * 51);
  const ex = extras.slice(0, 40).map((h) => parseInt(String(h).replace("#", ""), 16)).filter((v) => Number.isFinite(v));
  const exRgb = ex.map((v) => [(v >> 16) & 255, (v >> 8) & 255, v & 255]);
  ex.forEach((v, i) => (palette[216 + i] = v));

  const cache = new Map();
  const indexed = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < indexed.length; i++, p += 4) {
    if (rgba[p + 3] < 16) {
      indexed[i] = ex.length ? 216 : 0;
      continue;
    }
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const key = (r << 16) | (g << 8) | b;
    let best = cache.get(key);
    if (best === undefined) {
      const ri = Math.round(r / 51);
      const gi = Math.round(g / 51);
      const bi = Math.round(b / 51);
      best = ri * 36 + gi * 6 + bi;
      let bestD = (r - ri * 51) ** 2 + (g - gi * 51) ** 2 + (b - bi * 51) ** 2;
      for (let k = 0; k < exRgb.length; k++) {
        const [er, eg, eb] = exRgb[k];
        const d = (r - er) ** 2 + (g - eg) ** 2 + (b - eb) ** 2;
        if (d < bestD) {
          bestD = d;
          best = 216 + k;
        }
      }
      cache.set(key, best);
    }
    indexed[i] = best;
  }
  return { palette, indexed };
}

/**
 * Simple 256-color median-cut / uniform 6-8-5 + grayscale quantization for crisp GIFs.
 * Keeps 252 palette slots (6*7*6 = 252 colors) for predictable, fast encoding without flicker.
 */
function quantizeRgbaFrame(rgba, width, height, extras) {
  if (extras && extras.length) return quantizeWithExtras(rgba, width, height, extras);
  const palette = new Array(256).fill(0);
  // 6x7x6 RGB cube = 252 colors
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 7; g++) {
      for (let b = 0; b < 6; b++) {
        const rv = Math.round((r * 255) / 5);
        const gv = Math.round((g * 255) / 6);
        const bv = Math.round((b * 255) / 5);
        palette[idx++] = (rv << 16) | (gv << 8) | bv;
      }
    }
  }
  // 4 extra neutral grays (black, dark, mid, white)
  palette[252] = 0x0a0d14;
  palette[253] = 0x161b26;
  palette[254] = 0x94a3b8;
  palette[255] = 0xffffff;

  const indexed = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < indexed.length; i++, p += 4) {
    const a = rgba[p + 3];
    if (a < 16) {
      indexed[i] = 252;
      continue;
    }
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const ri = Math.min(5, Math.round((r * 5) / 255));
    const gi = Math.min(6, Math.round((g * 6) / 255));
    const bi = Math.min(5, Math.round((b * 5) / 255));
    indexed[i] = ri * 42 + gi * 6 + bi;
  }
  return { palette, indexed };
}

async function handleJob(job) {
  const fontConfig = await getFontConfig();

  if (job.type === "png") {
    const { png } = renderSvgToRgba(job.svg, fontConfig);
    const buf = Buffer.from(png);
    if (job.outPath) {
      await fs.mkdir(path.dirname(job.outPath), { recursive: true });
      await fs.writeFile(job.outPath, buf);
      return { path: job.outPath };
    }
    return { base64: "data:image/png;base64," + buf.toString("base64") };
  }

  if (job.type === "gif") {
    const frames = job.frames || [];
    if (!frames.length) throw new Error("GIF job requires at least one frame");

    const first = renderSvgToRgba(frames[0].svg, fontConfig);
    const width = first.width;
    const height = first.height;
    const outBuffer = Buffer.alloc(width * height * frames.length + 16384);
    const gif = new GifWriter(outBuffer, width, height, { loop: 0 });

    const q0 = quantizeRgbaFrame(first.pixels, width, height, job.palette);
    gif.addFrame(0, 0, width, height, q0.indexed, {
      palette: q0.palette,
      delay: frames[0].delayCs || 10,
      disposal: 2,
    });

    for (let i = 1; i < frames.length; i++) {
      const rendered = renderSvgToRgba(frames[i].svg, fontConfig);
      const q = quantizeRgbaFrame(rendered.pixels, width, height, job.palette);
      gif.addFrame(0, 0, width, height, q.indexed, {
        palette: q.palette,
        delay: frames[i].delayCs || 10,
        disposal: 2,
      });
    }

    const finalBytes = outBuffer.subarray(0, gif.end());
    if (job.outPath) {
      await fs.mkdir(path.dirname(job.outPath), { recursive: true });
      await fs.writeFile(job.outPath, finalBytes);
      return { path: job.outPath };
    }
    return { base64: "data:image/gif;base64," + finalBytes.toString("base64") };
  }

  throw new Error(`Unknown render job type: ${job.type}`);
}

parentPort.on("message", async ({ id, job }) => {
  try {
    const result = await handleJob(job);
    parentPort.postMessage({ id, result });
  } catch (err) {
    parentPort.postMessage({ id, error: err?.message || String(err) });
  }
});
