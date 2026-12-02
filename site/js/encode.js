// Writes new pixel data for one artwork slot, always exactly the slot's original size.
// Every function starts from a copy of the original payload, so row padding is kept.

import { quantizePhoto, quantizeRGBA } from "./quantize.js";
import { hexRgb } from "./theme.js";

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

const original = (db, img) => db.slice(img.data, img.data + img.dataSize);
const isPalette = (img) => img.format === 0x64 || img.format === 0x65;

// Recolour without re-encoding: palette slots change only their colour table (exact);
// BGRA and RGB565 slots map each pixel. `map(r, g, b) -> [r, g, b]`.
export function recolourPayload(db, img, map) {
  const out = original(db, img);
  const memo = new Map();
  const get = (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let c = memo.get(key);
    if (!c) { c = map(r, g, b); memo.set(key, c); }
    return c;
  };
  if (isPalette(img)) {
    const n = u32(out, 0);
    for (let i = 0; i < n; i++) {
      const o = 4 + i * 4;
      const [r, g, b] = get(out[o + 2], out[o + 1], out[o]);
      out[o] = b; out[o + 1] = g; out[o + 2] = r;
    }
  } else if (img.format === 0x1888) {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const o = y * img.stride + x * 4;
        const [r, g, b] = get(out[o + 2], out[o + 1], out[o]);
        out[o] = b; out[o + 1] = g; out[o + 2] = r;
      }
    }
  } else if (img.format === 0x565) {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const o = y * img.stride + x * 2, v = u16(out, o);
        const r5 = v >> 11, g6 = (v >> 5) & 63, b5 = v & 31;
        const [r, g, b] = get((r5 << 3) | (r5 >> 2), (g6 << 2) | (g6 >> 4), (b5 << 3) | (b5 >> 2));
        const nv = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
        out[o] = nv & 255; out[o + 1] = nv >> 8;
      }
    }
  } else {
    return null; // 4- and 8-bit masks carry no colour
  }
  return out;
}

// Any RGBA image of the slot's size -> payload. RGB565 has no alpha, so it's composited over `bg`.
export function rgbaPayload(db, img, rgba, bg = [0, 0, 0]) {
  const out = original(db, img);
  const { width: w, height: h, stride } = img;
  if (img.format === 0x1888) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, o = y * stride + x * 4;
      out[o] = rgba[s + 2]; out[o + 1] = rgba[s + 1]; out[o + 2] = rgba[s]; out[o + 3] = rgba[s + 3];
    }
  } else if (img.format === 0x565) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, a = rgba[s + 3] / 255, o = y * stride + x * 2;
      const [r, g, b] = [0, 1, 2].map((k) => Math.round(rgba[s + k] * a + bg[k] * (1 - a)));
      const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
      out[o] = v & 255; out[o + 1] = v >> 8;
    }
  } else if (isPalette(img)) {
    const n = u32(out, 0);
    const { palette, indices } = quantizeRGBA(rgba, Math.min(n, img.format === 0x64 ? 256 : 65536));
    writePalette(out, img, n, palette, indices);
  } else {
    throw new Error(`can't write RGBA into format 0x${img.format.toString(16)}`);
  }
  return out;
}

// Wallpaper (opaque photo or gradient) -> palette payload with dithering, as patch_wallpaper.py did.
export function photoPayload(db, img, rgba) {
  if (!isPalette(img)) return rgbaPayload(db, img, rgba);
  const out = original(db, img);
  const n = u32(out, 0);
  const { palette, indices } = quantizePhoto(rgba, img.width, img.height, Math.min(n, img.format === 0x64 ? 256 : 65536));
  writePalette(out, img, n, palette, indices);
  return out;
}

function writePalette(out, img, n, palette, indices) {
  for (let i = 0; i < n; i++) {
    const [r, g, b, a] = palette[Math.min(i, palette.length - 1)];
    const o = 4 + i * 4;
    out[o] = b; out[o + 1] = g; out[o + 2] = r; out[o + 3] = a;
  }
  const start = 4 + n * 4;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const v = indices[y * img.width + x];
      if (img.format === 0x64) out[start + y * img.stride + x] = v;
      else { const o = start + y * img.stride + x * 2; out[o] = v & 255; out[o + 1] = v >> 8; }
    }
  }
}

// Tap highlight: the stock palette holds black at many alpha levels; each pixel takes the
// entry whose alpha is nearest the pack's mask (as build_art.py's tap_payload did).
export function tapPayload(db, img, alpha) {
  if (img.format !== 0x64) throw new Error("tap highlight slot isn't an 8-bit palette image");
  const out = original(db, img);
  const n = u32(out, 0);
  const blacks = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + i * 4;
    if (out[o] === 0 && out[o + 1] === 0 && out[o + 2] === 0) blacks.push([out[o + 3], i]);
  }
  if (!blacks.length) throw new Error("tap highlight palette has no black entries");
  const lookup = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    let best = blacks[0];
    for (const b of blacks) if (Math.abs(b[0] - v) < Math.abs(best[0] - v)) best = b;
    lookup[v] = best[1];
  }
  const start = 4 + n * 4;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    out[start + y * img.stride + x] = lookup[alpha[y * img.width + x]];
  }
  return out;
}
