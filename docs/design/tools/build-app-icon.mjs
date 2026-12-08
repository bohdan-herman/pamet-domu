#!/usr/bin/env node
/*
 * Builds the app-icon set in docs/design/assets/app-icon/ (02-design-system.md § 11.1).
 * Run from the repo root: node docs/design/tools/build-app-icon.mjs
 * Needs the project's Playwright Chromium (pnpm exec playwright install chromium).
 *
 * One glyph path — a "P" drawn after Source Serif 4 Semibold, optical size 8 —
 * placed on three tiles; PNG and ICO files are rendered from the SVGs at 1×.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets/app-icon");
const P =
  "M13 82H165C236 82 280 112 280 172C280 230 237 260 165 260H118V343H167V373H13V343H55V112H13Z" +
  "M118 110V233H160C196 233 215 214 215 172C215 130 196 110 160 110Z";
const BBOX = { x: 13, y: 82, w: 267, h: 291 };
const PAPER = "#fbfaf7"; // --color-canvas (light)
const INK = "#0c60a3"; // --color-accent (light)
const LINE = "#dbd9d3"; // --color-line (light)
const NUDGE = { x: 0.02, y: 0.01 }; // optical centre: the bowl makes the P top-right heavy

function place(size, cap) {
  const s = (size * cap) / BBOX.h;
  const tx = (size - BBOX.w * s) / 2 - BBOX.x * s + NUDGE.x * size;
  const ty = (size - BBOX.h * s) / 2 - BBOX.y * s + NUDGE.y * size;
  return `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s.toFixed(4)})`;
}

function svg({ radius = 0, edge = 0, cap }) {
  const size = 512;
  const r = radius ? ` rx="${radius}"` : "";
  const border = edge
    ? `\n  <rect x="${edge / 2}" y="${edge / 2}" width="${size - edge}" height="${size - edge}" rx="${radius - edge / 2}" fill="none" stroke="${LINE}" stroke-width="${edge}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
  <title>Paměť domu</title>
  <rect width="${size}" height="${size}"${r} fill="${PAPER}"/>${border}
  <path transform="${place(size, cap)}" fill="${INK}" d="${P}"/>
</svg>
`;
}

const sources = {
  "icon.svg": svg({ radius: 96, edge: 6, cap: 0.62 }),
  "apple-icon.svg": svg({ cap: 0.54 }),
  "icon-maskable.svg": svg({ cap: 0.46 }),
};
fs.mkdirSync(OUT, { recursive: true });
for (const [name, content] of Object.entries(sources)) fs.writeFileSync(path.join(OUT, name), content);

const browser = await chromium.launch();
async function render(name, size) {
  const content = sources[name].replace(/width="512" height="512"/, `width="${size}" height="${size}"`);
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><body style="margin:0;background:transparent">${content}</body>`);
  const png = await page.locator("svg").screenshot({ omitBackground: true });
  await page.close();
  return png;
}

for (const [name, size, file] of [
  ["icon.svg", 192, "icon-192.png"],
  ["icon.svg", 512, "icon-512.png"],
  ["apple-icon.svg", 180, "apple-icon.png"],
  ["icon-maskable.svg", 512, "icon-maskable-512.png"],
]) {
  fs.writeFileSync(path.join(OUT, file), await render(name, size));
}

// favicon.ico: PNG entries 16, 32, 48 (ICONDIR + ICONDIRENTRY + PNG data).
const entries = [];
for (const size of [16, 32, 48]) entries.push([size, await render("icon.svg", size)]);
const head = Buffer.alloc(6);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(entries.length, 4);
const dir = Buffer.alloc(16 * entries.length);
let offset = head.length + dir.length;
entries.forEach(([size, png], i) => {
  const o = i * 16;
  dir.writeUInt8(size, o);
  dir.writeUInt8(size, o + 1);
  dir.writeUInt16LE(1, o + 4); // planes
  dir.writeUInt16LE(32, o + 6); // bits per pixel
  dir.writeUInt32LE(png.length, o + 8);
  dir.writeUInt32LE(offset, o + 12);
  offset += png.length;
});
fs.writeFileSync(path.join(OUT, "favicon.ico"), Buffer.concat([head, dir, ...entries.map(([, png]) => png)]));
await browser.close();
console.log(`app icons written to ${path.relative(process.cwd(), OUT)}`);
