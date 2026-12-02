// Builds a themed copy of the loaded IPSW and checks it.
//
// Every changed image keeps its exact byte size, so the artwork database, the FAT disk and
// the firmware keep their size and layout. Only image pixel data changes, plus, if a font was
// chosen, the contents of HelveticaBold.ttf (same size, same place on the disk). The result is
// read back and compared with the original: any byte that changed anywhere else fails the build.

import * as A from "./art.js";
import { classify, mapperFor } from "./theme.js";
import { recolouredRGBA } from "./preview.js";
import { redraw, themeColours } from "./redraw.js";
import { recolourPayload, rgbaPayload, photoPayload, tapPayload } from "./encode.js";
import { crc32, listZip, readEntry, writeStoredZip } from "./zip.js";
import { Fat16 } from "./fat16.js";
import { readImageDb } from "./silverdb.js";
import { sha256 } from "./hash.js";
import { DB_PATH } from "./explore.js";
import { uiFontFor } from "./sfnt.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// The iPod's main UI font (Settings rows, titles, labels) and Apple's original of it, which every
// supported IPSW carries unchanged (NanoApps only replaces the regular Helvetica.ttf).
export const UI_FONT_PATH = "/Resources/Fonts/HelveticaBold.ttf";
const UI_FONT_SHA256 = "282494c65937fa61164c83a37edafe99f41531dd5d8cb0951b48e350650517f9";

// The nano 7G came in a 2012 model and a 2015 refresh. Both run the same 1.1.2 Firmware.MSE,
// but iTunes only accepts an IPSW whose manifest.plist names the right updater family:
// 37 for the 2012 model, 39 for the 2015 model (Apple's download is the 2015 one).
// NanoApps' firmware builder ships one manifest per model; this changes just that number.
export const UPDATER_FAMILY = { 2012: 37, 2015: 39 };
const FAMILY_RE = /(<key>UpdaterFamilyID<\/key>\s*<integer>)(\d+)(<\/integer>)/;

export function manifestModel(bytes) {
  const m = new TextDecoder().decode(bytes).match(FAMILY_RE);
  if (!m) return null;
  return Object.keys(UPDATER_FAMILY).find((k) => UPDATER_FAMILY[k] === +m[2]) ?? null;
}

export function manifestFor(bytes, model) {
  const text = new TextDecoder().decode(bytes);
  if (!FAMILY_RE.test(text)) throw new Error("manifest.plist has no UpdaterFamilyID");
  const want = UPDATER_FAMILY[model];
  if (!want) throw new Error(`unknown iPod model ${model}`);
  const out = text.replace(FAMILY_RE, `$1${want}$3`);
  return out === text ? bytes : new TextEncoder().encode(out);
}

// look: { theme, flat, icons: Map(key -> RGBA) | null, tap: alpha | null,
//         wallpaper: 240x432 RGBA | null, wallpaperThumb: 117x200 RGBA | null, wallpaperSolid: [r,g,b] | null,
//         font: { id, bytes } | null (an open font from site/fonts/), model }
export function slotPayload(r, img, look, existing) {
  const db = r.dbBytes, id = img.id;
  const icon = A.ICONS.find((i) => i.id === id);
  if (icon) return look.icons?.get(icon.key) ? rgbaPayload(db, img, look.icons.get(icon.key)) : null;
  if (id === A.TAP_MASK) return look.tap ? tapPayload(db, img, look.tap) : null;
  // A solid wallpaper also fills slot 1 (one-colour palettes): only the palette colour changes.
  if (look.wallpaperSolid && (A.WALLPAPER_SOLIDS.includes(id) || A.WALLPAPER_SOLID_THUMBS.includes(id))) {
    return recolourPayload(db, img, () => look.wallpaperSolid);
  }
  if (look.wallpaper && A.WALLPAPER_GROUP.includes(id)) return photoPayload(db, img, look.wallpaper);
  if (look.wallpaperThumb && A.WALLPAPER_THUMBS.includes(id)) return photoPayload(db, img, look.wallpaperThumb);
  const kind = classify(id);
  if (look.theme.stock) return null;
  if (look.flat) {
    const rgba = recolouredRGBA(db, img, look);
    const drawn = redraw(id, rgba, img.width, img.height, look.theme, existing);
    if (drawn) return rgbaPayload(db, img, drawn, themeColours(look.theme).bg);
  }
  const map = mapperFor(kind, look.theme);
  return map ? recolourPayload(db, img, map) : null;
}

// Members in the order NanoApps' IPSWs use: Firmware.MSE first, the rest as in the original.
// Device-tested 2026-12-02 on a 2012 model: Apple's 1.1.2 stored with the bootloader first (Apple's own
// order) goes to recovery mode; the same firmware with Firmware.MSE first restores.
function outputOrder(zip) {
  return [...zip.filter((e) => e.name === "Firmware.MSE"), ...zip.filter((e) => e.name !== "Firmware.MSE")];
}

function same(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// The loaded IPSW, unchanged except for the model it's marked for: the undo file. Apple only offers 1.1.2 for
// the 2015 model (its catalogue gives the 2012 model 1.0.4), so a 2012 owner can't go back to un-themed 1.1.2
// with Apple's file, and a plain Restore drops to 1.0.4 and erases the iPod. Checked like a themed build.
export async function originalForModel(r, model) {
  const manifest = manifestFor(r.members.get("manifest.plist"), model);
  const expected = new Map(r.members);
  expected.set("manifest.plist", manifest);
  const members = outputOrder(r.zip).map((entry) => {
    if (entry.name === "Firmware.MSE") return { entry, parts: [r.mse], crc: crc32(r.mse) };
    const data = expected.get(entry.name);
    return { entry, parts: [data], crc: data === r.members.get(entry.name) ? entry.crc : crc32(data) };
  });
  const blob = writeStoredZip(members);
  const built = new Uint8Array(await blob.arrayBuffer());
  for (const e of listZip(built)) {
    const data = await readEntry(built, e); // checks size and CRC
    const want = e.name === "Firmware.MSE" ? r.mse : expected.get(e.name);
    if (!want || data.length !== want.length || data.some((b, i) => b !== want[i])) {
      throw new Error(`Check failed for the undo file: ${e.name} isn't as intended`);
    }
  }
  return blob;
}

export async function buildTheme(r, look, step = () => {}) {
  if (!UPDATER_FAMILY[look.model]) throw new Error("No iPod model was chosen. Reload the page (Ctrl+Shift+R), choose your model and build again.");
  const db = r.dbBytes;
  const images = r.db.images.filter((i) => !i.empty && !i.problem);
  const existing = images.map((i) => i.id).sort((a, b) => a - b);

  // 1. New pixel data for every slot the theme changes.
  const patches = [];
  for (let k = 0; k < images.length; k++) {
    if (k % 40 === 0) { step(`Theming artwork (${k} of ${images.length})`); await tick(); }
    const img = images[k];
    const payload = slotPayload(r, img, look, existing);
    if (!payload) continue;
    if (payload.length !== img.dataSize) throw new Error(`image ${img.id} came out the wrong size`);
    if (!same(payload, db.subarray(img.data, img.data + img.dataSize))) patches.push({ img, payload });
  }

  // 1b. The UI font: the chosen open font, carrying Helvetica Bold's names and filled with its glyphs
  //     for characters the font lacks (see sfnt.js), written over HelveticaBold.ttf at the same size.
  let font = null;
  if (look.font) {
    step("Preparing the font");
    await tick();
    const node = r.fat.find(r.tree, UI_FONT_PATH);
    if (!node) throw new Error(`${UI_FONT_PATH} isn't on this IPSW's disk.`);
    const original = r.fat.read(node.cluster, node.size);
    if ((await sha256(original)) !== UI_FONT_SHA256) {
      throw new Error("This IPSW's Helvetica Bold isn't Apple's original, so the font can't be changed. Start from the official file, or keep the stock font.");
    }
    const made = uiFontFor(look.font.bytes, original, node.size);
    font = { id: look.font.id, node, bytes: made.bytes, filled: made.filled };
  }
  if (!patches.length && !font) throw new Error("Nothing to change yet: pick a theme, font, icons or wallpaper.");

  // 2. Where each new byte lives in Firmware.MSE: files on the disk are spread over FAT clusters.
  step("Placing artwork into the firmware");
  await tick();
  const cs = r.fat.clusterSize;
  const pieces = [];
  const place = (chain, fileOffset, bytes) => {
    let pos = 0;
    while (pos < bytes.length) {
      const at = fileOffset + pos, within = at % cs;
      const n = Math.min(cs - within, bytes.length - pos);
      pieces.push({ offset: r.fat.clusterOffset(chain[Math.floor(at / cs)]) + within, bytes: bytes.subarray(pos, pos + n) });
      pos += n;
    }
  };
  const dbChain = r.fat.chain(r.dbNode.cluster);
  for (const { img, payload } of patches) place(dbChain, img.data, payload);
  if (font) place(r.fat.chain(font.node.cluster), 0, font.bytes);
  pieces.sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < pieces.length; i++) {
    if (pieces[i].offset < pieces[i - 1].offset + pieces[i - 1].bytes.length) throw new Error("two changes overlap in the firmware");
  }

  // 3. The new Firmware.MSE as a list of parts: unchanged slices of the original with the new pixels between.
  step("Writing the IPSW");
  await tick();
  const parts = [];
  let pos = 0, crc = 0;
  for (const p of pieces) {
    if (p.offset > pos) parts.push(r.mse.subarray(pos, p.offset));
    parts.push(p.bytes);
    pos = p.offset + p.bytes.length;
  }
  if (pos < r.mse.length) parts.push(r.mse.subarray(pos));
  for (let i = 0; i < parts.length; i++) {
    crc = crc32(parts[i], crc);
    if (i % 200 === 0) await tick();
  }
  // The manifest names the iPod model iTunes should accept this file for.
  const expected = new Map(r.members);
  expected.set("manifest.plist", manifestFor(r.members.get("manifest.plist"), look.model));
  const members = outputOrder(r.zip).map((entry) => {
    if (entry.name === "Firmware.MSE") return { entry, parts, crc };
    const data = expected.get(entry.name);
    return { entry, parts: [data], crc: data === r.members.get(entry.name) ? entry.crc : crc32(data) };
  });
  const blob = writeStoredZip(members);

  // 4. Read it back and check it.
  step("Checking the result");
  await tick();
  const report = await verifyBuild(blob, r, patches, pieces, expected, font);
  report.model = look.model;
  report.font = font ? { id: font.id, filled: font.filled } : null;
  report.manifestChanged = expected.get("manifest.plist") !== r.members.get("manifest.plist");
  return { blob, report };
}

export async function verifyBuild(blob, r, patches, pieces, expected = r.members, font = null) {
  const built = new Uint8Array(await blob.arrayBuffer());
  const fail = (msg) => { throw new Error(`Check failed, nothing was saved: ${msg}`); };
  const entries = listZip(built);
  if (entries.map((e) => e.name).join("\n") !== outputOrder(r.zip).map((e) => e.name).join("\n")) fail("the zip's file list changed");
  let changedBytes = 0;
  for (const e of entries) {
    const data = await readEntry(built, e); // checks size and CRC
    if (e.name !== "Firmware.MSE") {
      if (!same(data, expected.get(e.name))) fail(`${e.name} isn't as intended`);
      continue;
    }
    if (data.length !== r.mse.length) fail("Firmware.MSE changed size");
    // Outside the pieces: identical to the original. Inside: exactly the intended bytes.
    let pos = 0;
    for (const p of pieces) {
      for (let i = pos; i < p.offset; i++) if (data[i] !== r.mse[i]) fail(`byte 0x${i.toString(16)} changed outside the intended changes`);
      for (let i = 0; i < p.bytes.length; i++) {
        const v = data[p.offset + i];
        if (v !== p.bytes[i]) fail(`the change at 0x${(p.offset + i).toString(16)} wasn't written as intended`);
        if (v !== r.mse[p.offset + i]) changedBytes++;
      }
      pos = p.offset + p.bytes.length;
    }
    for (let i = pos; i < data.length; i++) if (data[i] !== r.mse[i]) fail(`byte 0x${i.toString(16)} changed outside the intended changes`);
    // Read the database back through the disk, as the iPod would.
    const fat = new Fat16(data, r.rsrc.dataStart);
    const node = fat.find(fat.tree(), DB_PATH);
    if (!node || node.size !== r.dbNode.size || node.cluster !== r.dbNode.cluster) fail("the artwork database's directory entry changed");
    const db = fat.read(node.cluster, node.size);
    const parsed = readImageDb(db);
    if (parsed.count !== r.db.count) fail("image count changed");
    for (let i = 0; i < parsed.count; i++) {
      const a = parsed.images[i], b = r.db.images[i];
      if (a.id !== b.id || a.size !== b.size || a.format !== b.format || a.width !== b.width || a.height !== b.height || a.stride !== b.stride) {
        fail(`image ${b.id}'s header changed`);
      }
    }
    for (const { img, payload } of patches) {
      if (!same(db.subarray(img.data, img.data + img.dataSize), payload)) fail(`image ${img.id} didn't read back as written`);
    }
    if (font) {
      const fnode = fat.find(fat.tree(), UI_FONT_PATH);
      if (!fnode || fnode.size !== font.node.size || fnode.cluster !== font.node.cluster) fail("the font's directory entry changed");
      if (!same(fat.read(fnode.cluster, fnode.size), font.bytes)) fail("the font didn't read back as written");
    }
  }
  const byFormat = {};
  for (const { img } of patches) {
    const k = "0x" + img.format.toString(16);
    byFormat[k] = (byFormat[k] ?? 0) + 1;
  }
  return {
    images: patches.length,
    byFormat,
    changedBytes,
    size: built.length,
    sha256: await sha256(built),
  };
}
