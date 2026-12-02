// Flat redrawn controls (the "Flat buttons & icons" option), ported from the project's 2026-11 redraw script.
// Each recipe turns a slot's recoloured image into its flat replacement, keeping the slot's
// size so the database never changes size. Colours come from the theme.

import * as Gl from "./glyphs.js";
import { BASE } from "./art.js";
import { hexRgb } from "./theme.js";

const PLAIN = [
  [Gl.play, [3192, 3230, 3369, 3373, 3348, 3349, 3105]],
  [Gl.pause, [3193, 3231, 3312, 3374, 3375, 3104]],
  [Gl.stop, [3370]],
  [Gl.next, [3191, 3232, 3310, 3311, 3371]],
  [Gl.prev, [3190, 3229, 3313, 3314, 3372]],
  [Gl.forward, [3108, 3376, 3377]],
  [Gl.rewind, [3109]],
  [Gl.listing, [3194, 3218, 3382]],
  [Gl.bars, [2049]],
  [Gl.caption, [3195]],
  [Gl.speakerOn, [1954, 3066, 3198, 3181, 3440]],
  [Gl.speakerOff, [1955, 3065]],
  [Gl.speaker, [3439]],
  [Gl.speakerBt, [3179, 3180, 3196, 3197]],
  [Gl.repeat, [3212, 3213, 3214]],
  [Gl.shuffle, [3216, 3217]],
  [Gl.atom, [3069, 3070, 3071, 3072, 3073, 3215]],
  [Gl.music, [3059, 3316]],
  [Gl.note, [3084, 3085]],
  [Gl.book, [3058, 3086, 3087]],
  [Gl.film, [3061]],
  [Gl.tv, [3046, 3047, 3067, 3068]],
  [Gl.podcast, [3062, 3094, 3095]],
  [Gl.cap, [3063, 3096, 3097]],
  [Gl.photos, [3060]],
  [Gl.album, [3080, 3081]],
  [Gl.people, [3064, 3092, 3093]],
  [Gl.artist, [3082, 3083]],
  [Gl.folder, [3078, 3079]],
  [Gl.playlist, [3076, 3077, 3315]],
  [Gl.guitar, [3088, 3089]],
  [Gl.clef, [3090, 3091]],
  [Gl.gear, [3074, 3075]],
  [Gl.check, [1982, 1983, 3182, 3183]],
  [Gl.chevron, [1876, 1877]],
  [Gl.arrowLeft, [3346, 3352]],
  [Gl.arrowRight, [3347]],
  [Gl.arrowUp, [3300, 3305]],
  [Gl.arrowDown, [3299, 3306]],
  [Gl.plus, [3337, 3338, 3339]],
  [Gl.disc, [3044, 3045, 3110, 3111, 3175, 3176, 2001, 2002, 3225, 3242, 3243]],
  [Gl.ring, [3226]],
  [Gl.stopwatch, [3308, 3309]],
  [Gl.clockBack, [3261, 3390]],
  [Gl.info, [3262]],
  [Gl.warn, [3301]],
  [Gl.flame, [3303]],
  [Gl.road, [3304]],
  [Gl.pulse, [3307, 3317]],
  [Gl.tower, [3385, 3391]],
  [Gl.waves, [3383]],
  [Gl.star, [3132, 3133, 3367, 3368, 3388]],
  [Gl.tag, [3365, 3366, 3389]],
  [Gl.mic, [3500]],
  [Gl.sun, [3442, 3443]],
  [Gl.bluetooth, [3581, 3582, 3583, 3584]],
  [Gl.circled(Gl.play), [3098, 3386, 3511]],
  [Gl.circled(Gl.pause), [3512]],
  [Gl.circled(Gl.chevron), [2050, 2051, 3477, 3580]],
  [Gl.circled(Gl.plus), [2048]],
  [Gl.circled(Gl.close), [2111]],
  [Gl.circled(Gl.waves), [3387]],
  [Gl.circled(Gl.minus), [2044]],
];
const TILE = [
  [Gl.book, [3048, 3136]], [Gl.film, [3049, 3053, 3137, 3140]], [Gl.podcast, [3050, 3138]], [Gl.cap, [3051, 3139]],
  [Gl.tv, [3052]], [Gl.music, [3054, 1878, 3135]], [Gl.album, [3055]], [Gl.photos, [3056]], [Gl.people, [3057]],
  [Gl.mic, [3141, 3509, 3510]], [Gl.runRing, [3264]], [Gl.road, [3265]], [Gl.stopwatch, [3266, 3267]], [Gl.flame, [3268]],
  [Gl.pulse, [3269]], [Gl.target, [3270]], [Gl.runner, [3256, 3257, 3272]], [Gl.shoe, [3258, 3259, 3260]],
  [Gl.tower, [3380, 3381]], [Gl.grid, [3344, 3345]],
];
const FORCE_INK = new Set([3098, 2111, 2050, 2051, 3477, 3580, 2048, 3225, 3226, 3242, 3243, 3584, 3368]);
const FORCE_DIM = new Set([3367, 3581, 3179]);
const TILE_DIM = new Set([3257, 3259, 3345, 3381, 3510]);
// List-row icons in their normal state (dark art on the white rows: Music menu icons, the selection tick,
// the small "now playing" marks). They take the theme's accent; their highlighted twins (light art) don't.
const ACCENT = new Set([3072, 3074, 3076, 3078, 3080, 3082, 3084, 3086, 3088, 3090, 3092, 3094, 3096, 3316,
  3069, 3046, 3067, 3045, 1982]);
// States the stock art showed in blue: a filled pill with the glyph cut out, so "on" is unmistakable.
const ACTIVE = [[3213, Gl.repeatOne], [3214, Gl.repeat], [3217, Gl.shuffle], [3180, Gl.speakerBt], [3197, Gl.speakerBt]];
const DIGIT_SETS = [[2329, 2448], [2449, 2567], [2569, 2688]];
const WEEKDAYS = [2737, 2819];
const STEPS = [2713, 2723];

// n -> recipe(ctx) where ctx = { rgba, w, h, colours, index }
let RECIPES = null;
function recipes() {
  if (RECIPES) return RECIPES;
  const r = new Map();
  for (const [draw, ids] of PLAIN) for (const n of ids) r.set(n, (c) => plain(c, n, draw));
  for (const [draw, ids] of TILE) for (const n of ids) r.set(n, (c) => tile(c, n, draw));
  for (const [n, draw] of ACTIVE) r.set(n, (c) => active(c, draw));
  r.set(3584, (c) => plain(c, 3584, Gl.bluetooth));
  for (const n of [3174, 3378, 3379]) r.set(n, (c) => plain(c, n, (g) => { Gl.skip30(g); g.text("30", 56, 60, 26); }));
  for (const [n, txt] of [[3171, "1x"], [3172, "2x"], [3173, "1/2x"]]) r.set(n, (c) => tile(c, n, (g) => g.text(txt, 56, 56, txt.length < 3 ? 48 : 30)));
  for (const [lo, hi] of DIGIT_SETS) for (let n = lo; n <= hi; n++) r.set(n, (c) => digit(c, lo, hi));
  for (let n = WEEKDAYS[0]; n <= WEEKDAYS[1]; n++) r.set(n, (c) => weekday(c));
  for (let n = STEPS[0]; n <= STEPS[1]; n++) r.set(n, (c) => plain(c, n, Gl.shoe));
  RECIPES = r;
  return r;
}

export const hasRedraw = (imageId) => recipes().has(imageId - BASE);

export function themeColours(theme) {
  const dark = hexRgb(theme.dark), light = hexRgb(theme.light);
  const mix = (t) => dark.map((v, i) => Math.round(v + (light[i] - v) * t));
  return { ink: light, surface: mix(0.1), bg: mix(0.03), listAccent: legibleOnWhite(hexRgb(theme.accent ?? theme.light), dark) };
}

// The accent, darkened toward the theme's dark colour until it has at least 3:1 contrast on the white
// list rows (the WCAG minimum for icons).
function legibleOnWhite(accent, dark) {
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  for (let t = 0; t <= 1; t += 0.05) {
    const c = accent.map((v, i) => Math.round(v + (dark[i] - v) * t));
    if (1.05 / (lum(c) + 0.05) >= 3) return c;
  }
  return dark;
}

// Returns the redrawn RGBA for an image, or null if it has no recipe.
// `existing` is the sorted list of IDs present in the database (for the digit and weekday sets).
export function redraw(imageId, rgba, w, h, theme, existing) {
  const recipe = recipes().get(imageId - BASE);
  if (!recipe) return null;
  return recipe({ id: imageId, n: imageId - BASE, rgba, w, h, colours: themeColours(theme), existing });
}

// ---- recipes ----

function glyph(draw) {
  const g = new Gl.G();
  draw(g);
  return g.alpha();
}

// Bounding box of pixels with alpha > 60 (x1/y1 exclusive), or the whole image.
function inkBox(rgba, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (rgba[(y * w + x) * 4 + 3] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? [0, 0, w, h] : [x0, y0, x1 + 1, y1 + 1];
}

function solid(colour, mask, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = colour[0]; out[i * 4 + 1] = colour[1]; out[i * 4 + 2] = colour[2]; out[i * 4 + 3] = mask[i];
  }
  return out;
}

function plain({ rgba, w, h, colours }, n, draw) {
  const box = inkBox(rgba, w, h);
  // New ink takes the old art's average brightness, so dimmed and pressed states survive.
  let tot = 0, sum = 0;
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3];
    // Perceived brightness (luminance), not the brightest channel: a saturated theme tint would otherwise
    // read as "bright" and turn dark list icons into pale ones.
    if (a > 60) { sum += (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) * a; tot += a; }
  }
  let v = tot ? sum / tot / 255 : 1;
  // Old gradients average darker than they read: bright art is full ink, dim art stays dim.
  if (v >= 0.6 || FORCE_INK.has(n)) v = 1;
  if (FORCE_DIM.has(n)) v = 0.45;
  const colour = ACCENT.has(n) ? colours.listAccent : colours.ink.map((c) => Math.round(c * v));
  return solid(colour, Gl.fit(glyph(draw), box, w, h), w, h);
}

function tile({ rgba, w, h, colours }, n, draw) {
  const box = inkBox(rgba, w, h);
  const bw = box[2] - box[0], bh = box[3] - box[1];
  const shape = Gl.roundedMask(w, h, box[0], box[1], box[2], box[3], Math.min(bw, bh) * 0.22);
  const fg = TILE_DIM.has(n) ? colours.ink.map((c) => Math.round(c * 0.55) + 18) : colours.ink;
  const inset = Math.round(Math.min(bw, bh) * 0.2);
  const mask = Gl.fit(glyph(draw), [box[0] + inset, box[1] + inset, box[2] - inset, box[3] - inset], w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const t = mask[i] / 255;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(colours.surface[k] + (fg[k] - colours.surface[k]) * t);
    out[i * 4 + 3] = shape[i];
  }
  return out;
}

function active({ w, h, colours }, draw) {
  const m = Math.min(w, h), margin = 1;
  const top = Math.floor(h / 2) - Math.floor(m / 2);
  const shape = Gl.roundedMask(w, h, margin, top + margin, w - margin, top + m - margin, m * 0.28);
  const pad = Math.round(m * 0.2);
  const mask = Gl.fit(glyph(draw), [pad, top + pad, w - pad, top + m - pad], w, h);
  const cut = shape.map((s, i) => Math.max(0, s - mask[i]));
  return solid(colours.ink, cut, w, h);
}

function digit({ id, w, h, colours, existing }, lo, hi) {
  const ids = existing.filter((x) => x >= BASE + lo && x <= BASE + hi);
  if (ids.length !== 110) return null; // unexpected set: leave it recoloured only
  const i = ids.indexOf(id);
  return solid(colours.ink, Gl.segDigit(String(Math.floor(i / 11)), w, h), w, h);
}

function weekday({ id, w, h, colours, existing }) {
  const ids = existing.filter((x) => x >= BASE + WEEKDAYS[0] && x <= BASE + WEEKDAYS[1]);
  if (ids.length !== 77) return null;
  const names = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const label = names[Math.floor(ids.indexOf(id) / 11)];
  return solid(colours.ink, Gl.textMask(label, w, h, Math.floor(h * 0.74), 2), w, h);
}
