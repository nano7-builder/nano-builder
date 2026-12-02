// Composable home-screen icons: a glyph sheet (icons/glyphs.png + glyphs.json, made by
// tools/make_glyph_sheet.py) plus a style -> 112x112 icons for the stock slots and NanoApps apps.
//
// Geometry follows the stock icons: the tile sits in the 88 px box at (12, 6) of the 112 canvas
// (6 px above centre, leaving room for the label). A sheet cell stands for the 112-unit canvas.
// Rendering is our own supersampled maths, so icons come out the same in every browser except for
// the glyph resampling step.

import { roundedMask, boxDown, alphaOf } from "./glyphs.js";
import { hexRgb } from "./theme.js";

export const SIZE = 112;
const BOX = 88, BOX_TOP = 6;          // the stock tile box
const GLYPH_FIT = 88 / 92;            // the Graphite set's original glyph scale
const TAP_MAX = 61;                   // the stock tap highlight's alpha range is 0..61

// Each preset: tile (px, inside the 88 box), corner (0 square .. 1 circle), glyph scale,
// background { mode: solid | gradient | app, a, b }, glyph { mode: solid | app, colour }, rim (edge highlight).
export const ICON_PRESETS = {
  light: {
    name: "Light", tile: 88, corner: 0.45, scale: 1, rim: 0,
    background: { mode: "gradient", a: "#fbfaf6", b: "#e6e1d6" }, glyph: { mode: "app", colour: "#2b2d32" },
  },
  colour: {
    name: "Colour", tile: 88, corner: 0.45, scale: 1, rim: 0,
    background: { mode: "app", a: "#4da3ff", b: "#1d5fe0" }, glyph: { mode: "solid", colour: "#ffffff" },
  },
  graphite: {
    name: "Graphite", tile: 88, corner: 0.45, scale: 1, rim: 0.24,
    background: { mode: "gradient", a: "#2f3136", b: "#26282c" }, glyph: { mode: "solid", colour: "#ece7dc" },
  },
  circle: {
    name: "Circle", tile: 84, corner: 1, scale: 0.92, rim: 0,
    background: { mode: "app", a: "#4da3ff", b: "#1d5fe0" }, glyph: { mode: "solid", colour: "#ffffff" },
  },
};

export const styleKey = (style) => JSON.stringify(style);

// ---- the glyph sheet ----

export async function loadGlyphs(base = "icons/") {
  const [index, blob] = await Promise.all([
    fetch(`${base}glyphs.json`).then((r) => r.json()),
    fetch(`${base}glyphs.png`).then((r) => r.blob()),
  ]);
  return glyphsFromImage(await createImageBitmap(blob), index);
}

// A sheet image laid out like `index` (same columns and order). Any cell size works; cells are
// resampled to the index's cell size. White-on-transparent sheets use alpha; opaque ones use brightness.
export function glyphsFromImage(bitmap, index) {
  const cols = index.cols, rows = Math.ceil(index.glyphs.length / cols);
  const cellW = bitmap.width / cols, cellH = bitmap.height / rows;
  if (Math.abs(cellW - cellH) > 1 || cellW < 32) {
    throw new Error(`The sheet should be ${cols} cells wide and ${rows} tall, with square cells.`);
  }
  const C = index.cell;
  const c = new OffscreenCanvas(C, C), ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  // Opaque sheet? Then use brightness as coverage.
  const probe = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
  probe.drawImage(bitmap, 0, 0);
  const all = probe.getImageData(0, 0, bitmap.width, bitmap.height).data;
  let opaque = true;
  for (let i = 3; i < all.length; i += 4 * 97) if (all[i] < 250) { opaque = false; break; }

  const cells = new Map();
  index.glyphs.forEach((g, i) => {
    ctx.clearRect(0, 0, C, C);
    ctx.drawImage(bitmap, (i % cols) * cellW, Math.floor(i / cols) * cellH, cellW, cellH, 0, 0, C, C);
    const d = ctx.getImageData(0, 0, C, C).data;
    const alpha = new Uint8Array(C * C);
    for (let p = 0; p < alpha.length; p++) {
      alpha[p] = opaque ? Math.round((d[p * 4] + d[p * 4 + 1] + d[p * 4 + 2]) / 3) : d[p * 4 + 3];
    }
    cells.set(g.key, { ...g, alpha });
  });
  return { index, cells, cell: C, cache: new Map() };
}

// ---- composing ----

function tileBox(style) {
  const t = Math.max(48, Math.min(96, style.tile));
  const x0 = (SIZE - t) / 2, y0 = BOX_TOP + (BOX - t) / 2;
  return { t, x0, y0, radius: (Math.max(0, Math.min(1, style.corner)) * t) / 2 };
}

function shapeMask(style) {
  const { t, x0, y0, radius } = tileBox(style);
  return roundedMask(SIZE, SIZE, x0, y0, x0 + t, y0 + t, radius);
}

// The glyph cell scaled onto the tile, as a 112x112 coverage mask.
function glyphMask(glyphs, entry, style) {
  const { t, y0 } = tileBox(style);
  const S = 4, C = glyphs.cell;
  if (!entry.canvas) {
    const cc = new OffscreenCanvas(C, C);
    const img = new ImageData(C, C);
    for (let p = 0; p < entry.alpha.length; p++) {
      img.data[p * 4] = img.data[p * 4 + 1] = img.data[p * 4 + 2] = 255;
      img.data[p * 4 + 3] = entry.alpha[p];
    }
    cc.getContext("2d").putImageData(img, 0, 0);
    entry.canvas = cc;
  }
  const d = SIZE * (t / BOX) * GLYPH_FIT * style.scale;   // drawn size of the 112-unit cell
  const cx = SIZE / 2, cy = y0 + t / 2;
  const c = new OffscreenCanvas(SIZE * S, SIZE * S), ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(entry.canvas, (cx - d / 2) * S, (cy - d / 2) * S, d * S, d * S);
  return boxDown(alphaOf(c), SIZE * S, SIZE * S, S);
}

const mixRgb = (a, b, t) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t);

function colours(entry, style) {
  const app = entry.colours ?? ["#9a968c", "#6f6c66"];
  const bg = style.background;
  const [top, bottom] = bg.mode === "app" ? app : bg.mode === "gradient" ? [bg.a, bg.b] : [bg.a, bg.a];
  const glyph = style.glyph.mode === "app" ? mixRgb(hexRgb(app[0]), hexRgb(app[1]), 0.6) : hexRgb(style.glyph.colour);
  return { top: hexRgb(top), bottom: hexRgb(bottom), glyph };
}

// RGBA (straight alpha) for one sheet key, or null if the sheet has no such glyph.
export function composeIcon(glyphs, key, style) {
  const ck = `${key}|${styleKey(style)}`;
  if (glyphs.cache.has(ck)) return glyphs.cache.get(ck);
  const entry = glyphs.cells.get(key);
  if (!entry) return null;
  const { t, x0, y0, radius } = tileBox(style);
  const shape = shapeMask(style);
  const glyph = glyphMask(glyphs, entry, style);
  let rim = null;
  if (style.rim > 0) {
    const inner = roundedMask(SIZE, SIZE, x0 + 1, y0 + 1, x0 + t - 1, y0 + t - 1, Math.max(0, radius - 1));
    rim = shape.map((s, i) => Math.max(0, s - inner[i]));
  }
  const { top, bottom, glyph: ink } = colours(entry, style);
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    const bg = mixRgb(top, bottom, Math.max(0, Math.min(1, (y - y0) / t)));
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (!shape[i]) continue;
      let c = bg;
      if (rim) c = mixRgb(c, ink, (rim[i] / 255) * style.rim);
      c = mixRgb(c, ink, glyph[i] / 255);
      out[i * 4] = Math.round(c[0]); out[i * 4 + 1] = Math.round(c[1]); out[i * 4 + 2] = Math.round(c[2]);
      out[i * 4 + 3] = shape[i];
    }
  }
  glyphs.cache.set(ck, out);
  return out;
}

// The pressed-icon highlight: the tile shape, at the stock highlight's strength.
export function tapAlpha(style) {
  return shapeMask(style).map((v) => Math.round((v * TAP_MAX) / 255));
}
