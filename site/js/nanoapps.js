// Builds the NanoApps disk download: the chosen apps, picked out of upstream zips and kept unchanged.
//   nanoapps/NanoApps-disk.zip     NanoApps' release asset (nfzerox and contributors, MIT),
//                                  copied by tools/vendor_nanoapps.py
//   nanoapps/n7airpods-*.zip       the AirPods app and its runtime (n7airpods by Danilo Fragoso, MIT),
//                                  built without Apple's artwork by tools/vendor_n7airpods.py
// Apps from a source other than NanoApps carry "source" in apps.json. An app whose source ships its
// own runtime (n7airpods: the AirPods app needs n7airpods' patched resident) replaces NanoApps'
// runtime when it's chosen. The runtime (Library/resident.hbapp) is always included: apps can't run without it,
// and shipping it with the apps keeps the set matched.

import { crc32, listZip, readEntry, writeStoredZip } from "./zip.js";
import { sha256 } from "./hash.js";

let catalogue = null;
const sources = {};   // name -> { info, zip: { bytes, entries } | null }

export async function loadCatalogue() {
  const [cat, release, n7] = await Promise.all([
    fetch("nanoapps/apps.json").then((r) => r.json()),
    fetch("nanoapps/release.json").then((r) => r.json()),
    fetch("nanoapps/n7airpods.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  sources.nanoapps = { info: release, zip: null };
  if (n7) sources.n7airpods = { info: n7, zip: null };
  catalogue = cat;
  // Only offer apps that are actually in a vendored source.
  catalogue.apps = catalogue.apps.filter((a) => sources[a.source ?? "nanoapps"]?.info.app_folders.includes(a.folder));
  catalogue.defaults = catalogue.defaults.filter((id) => catalogue.apps.some((a) => a.id === id));
  return { catalogue, release };
}

async function source(name, step) {
  const s = sources[name];
  if (!s.zip) {
    step(`Loading ${name === "nanoapps" ? "NanoApps" : name}`);
    const bytes = new Uint8Array(await (await fetch(`nanoapps/${s.info.file}`)).arrayBuffer());
    if ((await sha256(bytes)) !== s.info.sha256) throw new Error(`The bundled ${s.info.file} doesn't match its checksum.`);
    s.zip = { bytes, entries: listZip(bytes) };
  }
  return s.zip;
}

// NanoApps' integrity hash (tools/wrap_resident_slot.py fnv1a32). manifest.napp starts with nine u32:
// magic, version, ABI, firmware, minimum resident, bundle length, app length, FNV-1a(app.hbapp), FNV-1a(icon.bin).
export function fnv1a32(data) {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 0x01000193) >>> 0;
  return h >>> 0;
}
const ICON_BYTES = 32 + 112 * 112 * 4;   // icon.bin: a 32-byte image header, then 112x112 BGRA

// A restyled icon.bin: the original header, new pixels.
function iconBin(original, rgba) {
  if (original.length !== ICON_BYTES) throw new Error("unexpected icon.bin size");
  const out = new Uint8Array(ICON_BYTES);
  out.set(original.subarray(0, 32));
  for (let i = 0; i < 112 * 112; i++) {
    const o = 32 + i * 4;
    out[o] = rgba[i * 4 + 2]; out[o + 1] = rgba[i * 4 + 1]; out[o + 2] = rgba[i * 4]; out[o + 3] = rgba[i * 4 + 3];
  }
  return out;
}

// choice: { apps: Set(id), sampleData: bool }
// iconFor(id) -> 112x112 RGBA to restyle that app's icon, or null to keep NanoApps' own.
export async function buildAppsZip(choice, step = () => {}, iconFor = () => null) {
  const picked = catalogue.apps.filter((a) => choice.apps.has(a.id));
  // Which source's runtime: one that an app needs, otherwise NanoApps' own.
  const needs = [...new Set(picked.map((a) => a.source).filter((s) => s && sources[s]?.info.runtime))];
  if (needs.length > 1) throw new Error(`These apps need different runtimes (${needs.join(", ")}). Pick one of them.`);
  const runtimeFrom = needs[0] ?? "nanoapps";

  const wantBySource = {};
  const want = (src, prefix) => (wantBySource[src] ??= []).push(prefix);
  for (const a of picked) {
    const src = a.source ?? "nanoapps";
    want(src, `Apps/${a.folder}/`);
    if (a.extra) want(src, `${a.extra}/`);
    if (choice.sampleData && a.data) want(src, `Data/${a.data}/`);
  }
  if (!picked.length) return null;
  want(runtimeFrom, "Library/");

  const members = [];
  for (const [src, prefixes] of Object.entries(wantBySource)) {
    const { bytes, entries } = await source(src, step);
    for (const e of entries) {
      if (e.name.endsWith("/") || !prefixes.some((p) => e.name.startsWith(p))) continue;
      members.push({ entry: e, parts: [await readEntry(bytes, e)], crc: e.crc });
    }
  }
  if (!members.length) return null;

  // Restyled icons: replace icon.bin's pixels and update the icon hash in manifest.napp.
  let restyled = 0;
  const byName = new Map(members.map((m) => [m.entry.name, m]));
  for (const a of picked) {
    const rgba = iconFor(a.id);
    if (!rgba) continue;
    const icon = byName.get(`Apps/${a.folder}/icon.bin`), man = byName.get(`Apps/${a.folder}/manifest.napp`);
    if (!icon || !man) throw new Error(`${a.folder} has no icon.bin or manifest.napp`);
    const newIcon = iconBin(icon.parts[0], rgba);
    const newMan = man.parts[0].slice();
    new DataView(newMan.buffer).setUint32(32, fnv1a32(newIcon), true);
    icon.parts = [newIcon]; icon.crc = crc32(newIcon);
    man.parts = [newMan]; man.crc = crc32(newMan);
    restyled++;
  }

  step("Packing apps");
  const blob = writeStoredZip(members);

  // Read it back: every file must be what we meant to write (upstream's, byte for byte, apart from
  // restyled icons), and every app's manifest hashes must match its files, as the resident checks.
  step("Checking apps");
  const built = new Uint8Array(await blob.arrayBuffer());
  const out = listZip(built);
  if (out.length !== members.length) throw new Error("The apps zip has the wrong number of files.");
  for (let i = 0; i < out.length; i++) {
    const data = await readEntry(built, out[i]); // checks size and CRC
    const expect = members[i].parts[0];
    if (out[i].name !== members[i].entry.name || data.length !== expect.length || data.some((b, k) => b !== expect[k])) {
      throw new Error(`${out[i].name} didn't come out as intended.`);
    }
  }
  const files = new Map();
  for (const e of out) files.set(e.name, await readEntry(built, e));
  for (const a of picked) {
    const dir = `Apps/${a.folder}/`;
    const man = files.get(dir + "manifest.napp"), app = files.get(dir + "app.hbapp"), icon = files.get(dir + "icon.bin");
    const v = new DataView(man.buffer, man.byteOffset);
    if (icon.length !== ICON_BYTES || v.getUint32(24, true) !== app.length ||
        v.getUint32(28, true) !== fnv1a32(app) || v.getUint32(32, true) !== fnv1a32(icon)) {
      throw new Error(`${a.folder}: its manifest doesn't match its files.`);
    }
  }
  return {
    blob, apps: picked.length, files: out.length, sampleData: choice.sampleData, restyled,
    runtime: runtimeFrom,
    release: sources.nanoapps.info,
  };
}
