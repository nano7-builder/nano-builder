// Unpacks an IPSW layer by layer: zip -> Firmware.MSE -> rsrc FAT16 volume -> artwork database.
// No DOM access, so the page and the developer self-test share it.

import { sha256, KNOWN } from "./hash.js";
import { listZip, readEntry } from "./zip.js";
import { readSections } from "./mse.js";
import { Fat16 } from "./fat16.js";
import { readImageDb } from "./silverdb.js";

export const DB_PATH = "/Resources/UI/SilverImagesDB.LE.bin";

export async function explore(bytes, step = () => {}) {
  const r = {};

  step("Checking SHA-256");
  r.sha256 = await sha256(bytes);
  r.known = KNOWN[r.sha256] ?? null;

  step("Reading the zip");
  r.zip = listZip(bytes);
  const fw = r.zip.find((e) => e.name === "Firmware.MSE");
  if (!fw) throw new Error("This zip has no Firmware.MSE, so it isn't an iPod nano IPSW.");

  step(fw.method === 8 ? "Unpacking Firmware.MSE" : "Reading Firmware.MSE");
  r.mse = await readEntry(bytes, fw);
  // Keep the other (small) members so a themed copy can be written without the original file.
  r.members = new Map();
  for (const e of r.zip) if (e !== fw) r.members.set(e.name, await readEntry(bytes, e));

  step("Reading MSE sections");
  r.sections = readSections(r.mse);
  r.rsrc = r.sections.find((s) => s.name === "rsrc");
  if (!r.rsrc) throw new Error("Firmware.MSE has no rsrc section.");

  step("Reading the rsrc disk");
  r.fat = new Fat16(r.mse, r.rsrc.dataStart);
  r.tree = r.fat.tree();

  step("Reading the artwork database");
  r.dbNode = r.fat.find(r.tree, DB_PATH);
  if (!r.dbNode) throw new Error(`${DB_PATH} isn't on the rsrc disk.`);
  r.dbBytes = r.fat.read(r.dbNode.cluster, r.dbNode.size);
  r.db = readImageDb(r.dbBytes);
  return r;
}

// Totals used by the page's summary and by the self-check.
export function summarise(r) {
  const formats = {};
  let files = 0, folders = 0;
  const count = (nodes) => nodes.forEach((n) => (n.dir ? (folders++, count(n.children)) : files++));
  count(r.tree);
  let empty = 0, problems = 0;
  for (const img of r.db.images) {
    if (img.empty) { empty++; continue; }
    if (img.problem) problems++;
    const k = "0x" + img.format.toString(16);
    formats[k] = (formats[k] ?? 0) + 1;
  }
  return {
    sha256: r.sha256,
    zip: r.zip.map((e) => [e.name, e.method, e.size]),
    sections: r.sections.map((s) => [s.name, s.offset, s.length]),
    files, folders,
    dbSize: r.dbBytes.length,
    images: r.db.count, empty, problems, formats,
  };
}
