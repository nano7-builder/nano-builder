// Theme presets and the colour mapping applied to system artwork.
// The mapping follows the project's 2026-11 hand-themed build: brightness moves along a dark -> light ramp,
// so light art stays light (the firmware draws black text on it) and dark art stays dark.

import { classify } from "./art.js";

export const THEME_PRESETS = {
  stock: { name: "Stock", stock: true },
  graphite: { name: "Graphite", dark: "#141518", light: "#ece7dc", accent: "#9a968c", danger: "#a9544b" },
  forest: { name: "Forest", dark: "#0e2e1d", light: "#d4efdb", accent: "#34b36a", danger: "#c44a3e" },
  midnight: { name: "Midnight", dark: "#0b1d47", light: "#d6e4ff", accent: "#4a8cff", danger: "#d0504a" },
  ember: { name: "Ember", dark: "#3d1607", light: "#ffdfc7", accent: "#ff7a33", danger: "#d6463a" },
};

export const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgbHex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const lerp = (a, b, t) => { t = clamp01(t); return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)); };
const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6; if (h < 0) h += 1;
  }
  return [h, mx ? d / mx : 0, mx / 255];
}

// Halves saturation and dims slightly (build_art.py's mute): battery levels stay readable but quieter.
function mute(r, g, b) {
  const [h, s, v] = hsv(r, g, b);
  return hsvToRgb(h, s * 0.5, v * 0.92);
}

function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

// Returns a function (r, g, b) -> [r, g, b] for one image kind, or null to leave the image alone.
export function mapperFor(kind, theme) {
  if (theme.stock || kind === "keep") return null;
  const dark = hexRgb(theme.dark), light = hexRgb(theme.light), accent = hexRgb(theme.accent);
  const danger = hexRgb(theme.danger);
  const ramp = (r, g, b) => lerp(dark, light, lum(r, g, b) ** 0.92);
  const ui = (r, g, b) => {
    const [h, s, v] = hsv(r, g, b);
    // Stock highlights are blue: they become the accent, keeping their brightness.
    if (s > 0.35 && h > 0.5 && h < 0.72) return lerp(dark, accent, v * 1.15);
    return ramp(r, g, b);
  };
  switch (kind) {
    case "ui": return ui;
    case "warn": return (r, g, b) => {
      const [h, s, v] = hsv(r, g, b);
      return s > 0.45 && (h < 0.04 || h > 0.96) ? lerp(dark, danger, v * 1.1) : ui(r, g, b);
    };
    case "solid": return (r, g, b) => lerp(dark, light, Math.max(r, g, b) / 255);
    case "mute": return mute;
    case "scene": return ramp;
    default: return null;
  }
}

export { classify };

// Applies the theme to decoded RGBA pixels of one image (a new array is returned).
export function themeImage(imageId, rgba, w, h, theme) {
  const kind = classify(imageId);
  const map = mapperFor(kind, theme);
  if (!map) return rgba;
  const out = new Uint8ClampedArray(rgba);
  const memo = new Map();
  for (let o = 0; o < out.length; o += 4) {
    const key = (out[o] << 16) | (out[o + 1] << 8) | out[o + 2];
    let c = memo.get(key);
    if (!c) { c = map(out[o], out[o + 1], out[o + 2]); memo.set(key, c); }
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
  }
  return out;
}
