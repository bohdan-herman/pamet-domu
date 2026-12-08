#!/usr/bin/env node
// Contrast check for src/styles/tokens.css — zero dependencies.
//
//   node docs/design/tools/check-contrast.mjs            # prints a Markdown table
//   node docs/design/tools/check-contrast.mjs --strict   # exit 1 on any failure
//
// Parses every `--color-*: light-dark(oklch(...), oklch(...))` token, converts
// OKLCH → sRGB (Björn Ottosson's OKLab matrices), computes WCAG 2.x relative
// luminance and contrast ratio, and checks the pairs below against WCAG 2.2 AA:
// 4.5:1 for text (1.4.3), 3:1 for large text and UI boundaries (1.4.11).
// Alpha colours (scrim) are skipped. It also reports tokens outside sRGB gamut.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const tokensPath = resolve(here, "../../../src/styles/tokens.css");
const css = readFileSync(tokensPath, "utf8");

// ── parse ────────────────────────────────────────────────────────────────────
const tokens = {};
const re = /--color-([a-z0-9-]+):\s*([^;]+);/g;
for (const m of css.matchAll(re)) tokens[m[1]] = m[2].trim();

const parseOklch = (s) => {
  const m = s.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(\/\s*[\d.]+)?\s*\)/);
  if (!m) return null;
  if (m[4]) return { alpha: true };
  return { L: +m[1], C: +m[2], H: +m[3] };
};
const resolveToken = (name, mode, depth = 0) => {
  const v = tokens[name];
  if (!v || depth > 5) return null;
  const alias = v.match(/^var\(--color-([a-z0-9-]+)\)$/);
  if (alias) return resolveToken(alias[1], mode, depth + 1);
  const ld = v.match(/^light-dark\((oklch\([^)]*\)),\s*(oklch\([^)]*\))\)$/);
  if (ld) return parseOklch(mode === "light" ? ld[1] : ld[2]);
  return parseOklch(v);
};

// ── colour maths ─────────────────────────────────────────────────────────────
const oklchToLinearSrgb = ({ L, C, H }) => {
  const h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const inGamut = (rgb) => rgb.every((c) => c >= -0.001 && c <= 1.001);
// WCAG relative luminance uses linear-light sRGB, which OKLab gives directly.
const luminance = (rgb) => 0.2126 * clamp01(rgb[0]) + 0.7152 * clamp01(rgb[1]) + 0.0722 * clamp01(rgb[2]);
const ratio = (a, b) => {
  const la = luminance(oklchToLinearSrgb(a)), lb = luminance(oklchToLinearSrgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
const toHex = (c) => {
  const enc = (x) => { x = clamp01(x); return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055; };
  return "#" + oklchToLinearSrgb(c).map((x) => Math.round(enc(x) * 255).toString(16).padStart(2, "0")).join("");
};

// ── pairs: [foreground, background, minimum, purpose] ────────────────────────
const TEXT = 4.5, UI = 3;
const pairs = [
  ["ink", "canvas", TEXT, "body text"],
  ["ink", "surface", TEXT, "text on sidebar / table header"],
  ["ink", "raised", TEXT, "text in inputs, dialogs, sheets"],
  ["ink", "subtle", TEXT, "chip / secondary button label"],
  ["ink", "hover", TEXT, "hovered row text"],
  ["ink", "pressed", TEXT, "pressed / neutral-selected text"],
  ["ink", "accent-subtle", TEXT, "selected row text"],
  ["ink", "highlight", TEXT, "cited passage on marker"],
  ["ink-muted", "canvas", TEXT, "secondary text"],
  ["ink-muted", "surface", TEXT, "secondary text on sidebar"],
  ["ink-muted", "raised", TEXT, "placeholder, helper text"],
  ["ink-muted", "subtle", TEXT, "secondary text in chips"],
  ["ink-muted", "hover", TEXT, "secondary text in hovered row"],
  ["ink-muted", "accent-subtle", TEXT, "secondary text in selected row"],
  ["accent-ink", "canvas", TEXT, "links"],
  ["accent-ink", "surface", TEXT, "links / active nav on sidebar"],
  ["accent-ink", "raised", TEXT, "links in popovers"],
  ["accent-ink", "accent-subtle", TEXT, "active nav item label"],
  ["on-accent", "accent", TEXT, "primary button label"],
  ["on-accent", "accent-hover", TEXT, "primary button hover"],
  ["success-ink", "success-subtle", TEXT, "“Ověřeno” badge"],
  ["success-ink", "canvas", TEXT, "success text"],
  ["warning-ink", "warning-subtle", TEXT, "“Ověřeno citací” badge, due soon"],
  ["warning-ink", "canvas", TEXT, "warning text"],
  ["danger-ink", "danger-subtle", TEXT, "“Neověřeno” badge, error banner"],
  ["danger-ink", "canvas", TEXT, "inline field error"],
  ["danger-ink", "raised", TEXT, "error inside input / dialog"],
  ["on-danger", "danger", TEXT, "destructive button label"],
  ["stamp", "canvas", TEXT, "SYNTETICKÝ DOKUMENT stamp"],
  ["stamp", "raised", TEXT, "stamp on viewer sheet"],
  ["line-strong", "canvas", UI, "input / checkbox border"],
  ["line-strong", "raised", UI, "input border in dialogs"],
  ["line-strong", "surface", UI, "control border on sidebar"],
  ["focus", "canvas", UI, "focus ring"],
  ["focus", "raised", UI, "focus ring in overlays"],
  ["focus", "surface", UI, "focus ring on sidebar"],
  ["accent", "canvas", UI, "primary button boundary, selected checkbox"],
  ["accent", "raised", UI, "switch on, in dialogs"],
  ["success", "canvas", UI, "verified icon"],
  ["warning", "canvas", UI, "due-soon dot / icon"],
  ["danger", "canvas", UI, "overdue dot, error icon"],
  ["danger", "raised", UI, "error border on input"],
  ["highlight-edge", "highlight", UI, "flash ring around passage"],
  ["highlight-edge", "raised", UI, "flash ring against page"],
  ["vis-hatch", "canvas", UI, "board-only hatch lines (supplementary cue)"],
  ["paper-ink", "paper", TEXT, "PDF page text (both themes)"],
  ["paper-ink", "highlight-paper", TEXT, "highlighted passage on a PDF page"],
];

// ── run ──────────────────────────────────────────────────────────────────────
const strict = process.argv.includes("--strict");
let failures = 0;
const fmt = (x) => x.toFixed(2);
const rows = [];
for (const [fg, bg, min, purpose] of pairs) {
  const cells = [];
  for (const mode of ["light", "dark"]) {
    const a = resolveToken(fg, mode), b = resolveToken(bg, mode);
    if (!a || !b || a.alpha || b.alpha) { cells.push("n/a"); continue; }
    const r = ratio(a, b);
    const ok = r >= min;
    if (!ok) failures++;
    cells.push(`${fmt(r)} ${ok ? "✓" : "✗ FAIL"}`);
  }
  rows.push(`| \`${fg}\` on \`${bg}\` | ${purpose} | ${min}:1 | ${cells[0]} | ${cells[1]} |`);
}

const gamut = [];
for (const name of Object.keys(tokens)) {
  for (const mode of ["light", "dark"]) {
    const c = resolveToken(name, mode);
    if (c && !c.alpha && !inGamut(oklchToLinearSrgb(c))) gamut.push(`${name} (${mode})`);
  }
}

const swatches = Object.keys(tokens)
  .filter((n) => tokens[n].startsWith("light-dark"))
  .map((n) => {
    const l = resolveToken(n, "light"), d = resolveToken(n, "dark");
    const show = (c) => (c && !c.alpha ? `${toHex(c)}` : "alpha");
    return `| \`--color-${n}\` | ${show(l)} | ${show(d)} |`;
  });

console.log("| Pair | Used for | Min | Light | Dark |");
console.log("|---|---|---|---|---|");
console.log(rows.join("\n"));
console.log(`\n${pairs.length * 2 - failures}/${pairs.length * 2} checks pass.`);
console.log(gamut.length ? `Outside sRGB gamut (clipped): ${gamut.join(", ")}` : "All tokens are inside the sRGB gamut.");
if (process.argv.includes("--swatches")) {
  console.log("\n| Token | Light (sRGB hex) | Dark (sRGB hex) |\n|---|---|---|");
  console.log(swatches.join("\n"));
}
if (strict && failures) process.exit(1);
