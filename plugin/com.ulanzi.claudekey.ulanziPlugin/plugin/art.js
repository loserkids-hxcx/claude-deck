"use strict";

/**
 * Key art: mascot (optional) or the built-in terminal art on top, colored state bar below, lit
 * border. Adapted from Orca Deck (plugin/orca-art.js, MIT, same author). Key: 196 x 196.
 *
 * Two themes in Claude's brand colors: Crail #C15F3C / #D97757, Pampas #F4F3EE, Light #FAF9F5,
 * Light Gray #E8E6DC, Cloudy #B1ADA1, Mid Gray #B0AEA5, Dark #141413, blue #6A9BCC, green #788C5D.
 * The palette has no red: errors use an earthy red. Pure white is never used.
 */

const { L } = require("./i18n");
const { claudeSymbol } = require("./claude-logo");

const THEMES = {
  dark: {
    bg: "#141413", // Dark
    surface: "#1F1E1B",
    line: "#3D3B36",
    text: "#F4F3EE", // Pampas
    sub: "#B1ADA1", // Cloudy
    dim: "#6F6C64",
    thinking: "#D97757", // Crail (guidelines)
    executing: "#6A9BCC", // blue
    needs: "#D97757",
    approve: "#788C5D", // green
    done: "#B1ADA1", // Cloudy
    danger: "#E0674F",
    brand: "#D97757",
    logoBg: "#D97757", // "call Claude": Crail background, Pampas symbol
    logo: "#F4F3EE",
  },
  light: {
    bg: "#E8E6DC", // Light Gray
    surface: "#FAF9F5", // Light
    line: "#B0AEA5", // Mid Gray
    text: "#141413", // Dark
    sub: "#5E5B53",
    dim: "#B1ADA1", // Cloudy
    thinking: "#C15F3C", // Crail
    executing: "#6A9BCC",
    needs: "#C15F3C",
    approve: "#788C5D",
    done: "#8A877D", // darker Cloudy, readable on Light
    danger: "#B5412F",
    brand: "#C15F3C",
    logoBg: "#F4F3EE", // "call Claude": Pampas background, Crail symbol
    logo: "#D97757",
  },
};

/** Current colors (mutated by setTheme, so every function sees the active theme). */
const C = { ...THEMES.dark };
let theme = "dark";

function setTheme(name) {
  theme = THEMES[name] ? name : "dark";
  Object.assign(C, THEMES[theme]);
  return theme;
}

const getTheme = () => theme;

/** Exact colors of the active theme, so the GIF encoder keeps them (no white, no color shift). */
function palette() {
  return [...new Set(Object.values(THEMES[theme]).map((c) => c.toUpperCase()))];
}

const KEY = 196;

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[ch]));
}

function clip(text, max) {
  const s = String(text ?? "");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function txt(x, y, s, { size = 14, weight = 600, fill = C.text, anchor = "middle", ls = 0 } = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}"${ls ? ` letter-spacing="${ls}"` : ""}>${esc(s)}</text>`;
}

/** Fundo escuro com borda (acesa na cor do estado) e brilho opcional. */
function keyShell(inner, { accent = null, glow = 0 } = {}) {
  const edge = accent
    ? `<rect x="5" y="5" width="186" height="186" rx="30" fill="none" stroke="${accent}" stroke-width="3" stroke-opacity="0.95"/>`
    : `<rect x="5" y="5" width="186" height="186" rx="30" fill="none" stroke="${C.line}" stroke-width="2"/>`;
  const halo = glow > 0 && accent
    ? `<rect x="1.5" y="1.5" width="193" height="193" rx="33" fill="none" stroke="${accent}" stroke-width="3" stroke-opacity="${(0.15 + glow * 0.45).toFixed(2)}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY}" height="${KEY}" viewBox="0 0 ${KEY} ${KEY}">
  <rect width="${KEY}" height="${KEY}" rx="34" fill="${C.bg}"/>
  <rect x="5" y="5" width="186" height="186" rx="30" fill="${C.surface}"/>
  ${halo}${edge}
  ${inner}
</svg>`;
}

/**
 * Built-in art (no mascot): a terminal window with a ">_" prompt, drawn in the box (x, y, w, h).
 * frame (0-9) animates it: the cursor blinks; with dots = true the cursor becomes "thinking" dots.
 */
function terminalGlyph(x, y, w, h, { color = C.brand, frame = 0, dots = false } = {}) {
  const s = Math.min(w / 140, h / 100);
  const ox = x + (w - 140 * s) / 2;
  const oy = y + (h - 100 * s) / 2;
  const f = frame % 10;
  const tail = dots
    ? [0, 1, 2].map((i) => `<circle cx="${66 + i * 18}" cy="72" r="6" fill="${color}" fill-opacity="${Math.floor(f / 3) % 3 === i ? 1 : 0.3}"/>`).join("")
    : f < 5 ? `<rect x="60" y="68" width="40" height="10" rx="3" fill="${color}"/>` : "";
  return (
    `<g transform="translate(${ox.toFixed(1)} ${oy.toFixed(1)}) scale(${s.toFixed(4)})">` +
    `<rect x="3" y="3" width="134" height="94" rx="14" fill="${C.bg}" stroke="${color}" stroke-width="6"/>` +
    `<line x1="3" y1="26" x2="137" y2="26" stroke="${color}" stroke-width="4" stroke-opacity="0.6"/>` +
    [18, 32, 46].map((cx) => `<circle cx="${cx}" cy="15" r="4.5" fill="${color}" fill-opacity="0.75"/>`).join("") +
    `<polyline points="26,44 44,58 26,72" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>` +
    tail +
    `</g>`
  );
}

/**
 * "Call Claude" key without the mascot (also the plugin icons): the Claude symbol. Dark theme =
 * Pampas symbol on Crail; light theme = Crail symbol on Pampas.
 */
function launcherKeySvg({ size = 132 } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY}" height="${KEY}" viewBox="0 0 ${KEY} ${KEY}">
  <rect width="${KEY}" height="${KEY}" rx="34" fill="${C.logoBg}"/>
  ${claudeSymbol(KEY / 2, KEY / 2, size, C.logo)}
</svg>`;
}

/** State key: mascot frame (176x136 PNG) on top, or the built-in art when png is null; state bar below. */
function mascotKeySvg(png, { label = "", color = C.sub, right = "", rightColor = null, accent = null, glow = 0, frame = 0, dots = false } = {}) {
  const top = png ? `<image x="10" y="8" width="176" height="136" href="${png}"/>` : terminalGlyph(38, 30, 120, 96, { color: accent || color, frame, dots });
  const inner =
    `<defs><clipPath id="m"><rect x="5" y="5" width="186" height="186" rx="30"/></clipPath></defs>` +
    top +
    `<rect x="5" y="146" width="186" height="45" fill="${C.bg}" clip-path="url(#m)"/>` +
    `<line x1="5" y1="146" x2="191" y2="146" stroke="${color}" stroke-opacity="0.5" stroke-width="1.5"/>` +
    `<circle cx="24" cy="168" r="5" fill="${color}"/>` +
    txt(36, 174, label, { size: label.length > 10 ? 14 : 16, weight: 800, fill: color, anchor: "start", ls: 0.6 }) +
    (right ? txt(178, 174, right, { size: 13, weight: 800, fill: rightColor || accent || C.sub, anchor: "end" }) : "");
  return keyShell(inner, { accent, glow });
}

/** Nome curto de ferramenta para o canto da faixa. */
function toolTag(tool) {
  const t = String(tool || "").replace(/^mcp__.*__/, "");
  const known = { PowerShell: "PWSH", WebFetch: "WEB", WebSearch: "WEB", MultiEdit: "EDIT", NotebookEdit: "NOTE" };
  return (known[t] || t).toUpperCase().slice(0, 6);
}

const MODE_TAG = () => ({ default: "MANUAL", acceptEdits: "EDITS", plan: L("PLANO", "PLAN"), auto: "AUTO", bypassPermissions: "BYPASS", dontAsk: "DONTASK" });

/**
 * Faixa de cada estado. s = sessão ({ state, tool, mode }), extra = outras sessões, pending = pedidos.
 * frame: índice do quadro (pulso do "precisa de você").
 */
function stateStyle(s, { extra = 0, pending = 0, frame = 0 } = {}) {
  const pulse = 0.5 + 0.5 * Math.sin(((frame % 10) / 10) * Math.PI * 2);
  const more = extra > 0 ? `+${extra}` : "";
  switch (s.state) {
    case "waiting":
      return { label: L("APROVAR", "APPROVE"), color: C.approve, accent: C.approve, glow: pulse, right: (pending > 1 ? `×${pending} ` : "") + toolTag(s.tool), rightColor: C.needs };
    case "thinking":
      return { label: L("PENSANDO", "THINKING"), color: C.thinking, accent: C.thinking, glow: 0.3, right: more };
    case "reading":
      return { label: L("LENDO", "READING"), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "writing":
      return { label: L("ESCREVENDO", "WRITING"), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "running":
      return { label: L("EXECUTANDO", "RUNNING"), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "searchCode":
      return { label: L("PESQUISANDO", "SEARCHING"), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "searchWeb":
      return { label: L("NA WEB", "ON THE WEB"), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "directing":
      return { label: L("AGENTES", "AGENTS"), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "tool":
      return { label: clip(String(s.tool || L("FERRAMENTA", "TOOL")).replace(/^mcp__.*__/, "").toUpperCase(), 13), color: C.executing, accent: C.executing, glow: 0.3, right: more };
    case "done":
      return { label: L("CONCLUÍDO", "DONE"), color: C.done, accent: C.done, glow: 0, right: more };
    case "error":
      return { label: L("ERRO", "ERROR"), color: C.danger, accent: C.danger, glow: 0.3, right: more };
    default:
      return { label: L("PRONTO", "READY"), color: C.brand, accent: null, glow: 0, right: more || MODE_TAG()[s.mode] || "", rightColor: C.sub };
  }
}

function stateKeySvg(png, s, opts = {}) {
  return mascotKeySvg(png, { ...stateStyle(s, opts), frame: opts.frame || 0, dots: s.state === "thinking" });
}

module.exports = { C, THEMES, setTheme, getTheme, palette, stateKeySvg, stateStyle, mascotKeySvg, launcherKeySvg, terminalGlyph, toolTag, MODE_TAG };
