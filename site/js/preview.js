// Draws the three preview screens (Home, a list, Now Playing) at the iPod's 240x432 size.
// Positions were measured from screenshots taken on the iPod. Artwork comes from the user's firmware and
// goes through the same recolour and redraw code as the build (see build.js).

import * as A from "./art.js";
import { decode } from "./pixels.js";
import { themeImage } from "./theme.js";
import { redraw, themeColours } from "./redraw.js";
import { sha256 } from "./hash.js";

export const W = 240, H = 432;
const FONT = "NanoHelvetica, Helvetica, Arial, sans-serif";
let uiFamily = null; // the chosen interface font, which replaces Helvetica Bold on the iPod

// Decoded pixels with the theme colour applied (no redraw).
export function recolouredRGBA(db, img, look) {
  return themeImage(img.id, decode(db, img), img.width, img.height, look.theme);
}

export class Artwork {
  constructor(dbBytes, images) {
    this.db = dbBytes;
    this.byId = new Map(images.filter((i) => !i.empty && !i.problem).map((i) => [i.id, i]));
    this.existing = [...this.byId.keys()].sort((a, b) => a - b);
    this.themed = new Map();
  }

  has(id) { return this.byId.has(id); }

  decoded(id) {
    const img = this.byId.get(id);
    if (!img) throw new Error(`image ${id} isn't in this firmware`);
    return decode(this.db, img);
  }

  // The slot's final look as a canvas, cached per look. Mirrors build.js's slotPayload.
  canvas(id, s) {
    const k = `${id}|${s.themeKey}`;
    let c = this.themed.get(k);
    if (!c) {
      const img = this.byId.get(id);
      if (!img) throw new Error(`image ${id} isn't in this firmware`);
      let px = recolouredRGBA(this.db, img, s);
      if (s.flat && !s.theme.stock) {
        const drawn = redraw(id, px, img.width, img.height, s.theme, this.existing);
        if (drawn) px = img.format === 0x565 ? flatten(drawn, themeColours(s.theme).bg) : drawn;
      }
      c = toCanvas(px, img.width, img.height);
      this.themed.set(k, c);
    }
    return c;
  }

  clearThemed() { this.themed.clear(); }
}

// RGB565 slots have no alpha: the build composites redrawn art over the theme background.
function flatten(rgba, bg) {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(rgba[i + k] * a + bg[k] * (1 - a));
    out[i + 3] = 255;
  }
  return out;
}

// Registers the iPod's own Helvetica from the firmware, so preview text matches the device.
// Only Apple's original font files are loaded (checked by SHA-256): NanoApps replaces the regular
// Helvetica with a deliberately malformed font that loads its code on the iPod, and that should
// never be handed to the browser. Otherwise text falls back to the system's Helvetica or Arial.
const STOCK_FONTS = [
  ["/Resources/Fonts/Helvetica.ttf", "400", "39e76dbd9e3aaba812013999c0d0c77d6838da5cbda6b20d6d3db9e4f122e2ad"],
  ["/Resources/Fonts/HelveticaBold.ttf", "700", "282494c65937fa61164c83a37edafe99f41531dd5d8cb0951b48e350650517f9"],
];

export async function loadFonts(r) {
  for (const [path, weight, hash] of STOCK_FONTS) {
    const node = r.fat.find(r.tree, path);
    if (!node) continue;
    const bytes = r.fat.read(node.cluster, node.size);
    if ((await sha256(bytes)) !== hash) continue;
    try {
      const face = new FontFace("NanoHelvetica", bytes, { weight });
      document.fonts.add(await face.load());
    } catch (err) {
      console.warn("font", path, err);
    }
  }
}

export function toCanvas(rgba, w, h) {
  const c = new OffscreenCanvas(w, h);
  c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  return c;
}

// s: { theme, flat, themeKey, icons: Map(key -> canvas|null), wallpaper: canvas|null, pages, fontFamily: string|null }
// Positions measured from screenshots taken on the iPod (1.1.2).
export function drawHome(ctx, art, s) {
  const pic = (id) => art.canvas(id, s);
  ctx.drawImage(s.wallpaper ?? pic(A.WALLPAPER), 0, 0, W, H);
  statusBar(ctx, art, s, { light: true });
  A.ICONS.slice(0, 6).forEach((icon, i) => {
    const x = 8 + (i % 2) * 112, y = 30 + Math.floor(i / 2) * 128;
    ctx.drawImage(s.icons.get(icon.key) ?? pic(icon.id), x, y, 112, 112);
    text(ctx, icon.label, x + 56, y + 115, { size: 16, colour: "#fff", bold: true, align: "center" });
  });
  const pages = s.pages ?? 2;
  for (let d = 0; d < pages; d++) {
    ctx.fillStyle = d === 0 ? "#fff" : "rgba(255,255,255,0.4)";
    ctx.beginPath();
    ctx.arc(120 + (d - (pages - 1) / 2) * 14, 421, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawList(ctx, art, s) {
  const pic = (id) => art.canvas(id, s);
  ctx.drawImage(pic(A.LIST_BG), 0, 27);
  ctx.drawImage(pic(A.STATUS_STRIP), 0, 0, W, 27);
  text(ctx, "Music", 10, 19, { size: 16, colour: "#1c1c1c", bold: true });
  ctx.drawImage(pic(A.BATTERY_FULL), 209, 7);
  const rowH = 58;
  A.MUSIC_MENU.forEach(([label, icon], i) => {
    const y = 27 + i * rowH;
    // The firmware fills list rows with white itself (seen on the device), over the background art.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, y, W, rowH);
    if (art.has(icon)) ctx.drawImage(pic(icon), 8, y + 15);
    text(ctx, label, 41, y + 35, { size: 20, colour: "#000", bold: true });
    ctx.drawImage(pic(A.CHEVRON), 225, y + 22);
    ctx.fillStyle = "rgba(0,0,0,0.15)";
    ctx.fillRect(0, y + rowH - 1, W, 1);
  });
}

export function drawNowPlaying(ctx, art, s) {
  const pic = (id) => art.canvas(id, s);
  const tone = (t) => (s.theme.stock ? mix("#ffffff", "#000000", 1 - t * 0.55) : mix(s.theme.light, s.theme.dark, 1 - t));
  // Status bar and track header: dark gradients in the theme's colours.
  ctx.fillStyle = tone(0.3); ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = tone(0.2); ctx.fillRect(0, 26, W, 1);
  const g = ctx.createLinearGradient(0, 27, 0, 86);
  g.addColorStop(0, tone(0.32)); g.addColorStop(1, tone(0.15));
  ctx.fillStyle = g; ctx.fillRect(0, 27, W, 59);
  statusBar(ctx, art, s, { light: true, playing: true });
  const ink = s.theme.stock ? "#fff" : s.theme.light;
  const dim = s.theme.stock ? "#b4b4b4" : mix(s.theme.light, s.theme.dark, 0.25);
  text(ctx, "Artist", 120, 44, { size: 12, colour: dim, bold: true, align: "center" });
  text(ctx, "Song Title", 120, 62, { size: 15, colour: ink, bold: true, align: "center" });
  text(ctx, "Album", 120, 79, { size: 12, colour: dim, bold: true, align: "center" });
  ctx.drawImage(pic(A.NP_LINE), 0, 86);
  ctx.drawImage(pic(A.NO_ARTWORK), 0, 87, 240, 240);
  const panel = pic(A.NP_PANEL);
  const py = H - panel.height;
  ctx.drawImage(panel, 0, py);
  ctx.drawImage(pic(A.NP_PREV), 14, py + 31);
  ctx.drawImage(pic(A.NP_PAUSE), 98, py + 31);
  ctx.drawImage(pic(A.NP_NEXT), 181, py + 31);
  // Volume: track in theme tones, the firmware's round knob.
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(14, py + 103, 212, 4);
  ctx.fillStyle = s.theme.stock ? "#e6e6e6" : mix(s.theme.light, s.theme.dark, 0.15);
  ctx.fillRect(14, py + 103, 96, 4);
  const knob = pic(A.VOL_KNOB);
  ctx.drawImage(knob, 110 - knob.width / 2 + 2, py + 105 - knob.height / 2);
}

function statusBar(ctx, art, s, { light = false, playing = false }) {
  const colour = light ? "#fff" : "#000";
  text(ctx, "9:41 AM", 119, 19, { size: 16, colour, bold: true, align: "center" });
  if (playing) {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.moveTo(193, 7); ctx.lineTo(202, 13); ctx.lineTo(193, 19); ctx.closePath(); ctx.fill();
  }
  if (light) {
    // On dark bars the firmware draws a plain white battery (not an image in the database).
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1;
    ctx.strokeRect(209.5, 7.5, 22, 11);
    ctx.fillStyle = "#fff";
    ctx.fillRect(211, 9, 19, 8);
    ctx.fillRect(232, 10, 2, 5);
  } else {
    ctx.drawImage(art.canvas(A.BATTERY_FULL, s), 209, 7);
  }
}

function text(ctx, str, x, y, { size, colour, bold = false, align = "left", shadow = false }) {
  ctx.font = `${bold ? "bold " : ""}${size}px ${bold && uiFamily ? `"${uiFamily}", ${FONT}` : FONT}`;
  ctx.textAlign = align;
  if (shadow) {
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillText(str, x + 1, y + 1);
  }
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}

function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
}

export function drawScreen(canvas, which, art, state) {
  const scale = canvas.width / W;
  const ctx = canvas.getContext("2d");
  uiFamily = state.fontFamily ?? null;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, W, H);
  ({ home: drawHome, list: drawList, nowplaying: drawNowPlaying })[which](ctx, art, state);
}
