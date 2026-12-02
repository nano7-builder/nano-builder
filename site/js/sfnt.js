// Prepares a UI font for the iPod: an open-licence font from site/fonts/ (made by tools/make_ui_fonts.py)
// is combined with the user's own HelveticaBold.ttf, read from their firmware, in the browser.
//
// Tested on the device: the firmware finds its main UI font by the font's name table (a font with its
// own name makes the iPod restart in a loop), so the new font carries Helvetica Bold's names. Characters the new font lacks would show
// as empty boxes (there's no fallback), so they're filled with Helvetica Bold's own glyphs.
// TrueType (glyf) fonts only. Everything else in the new font is kept as it is.

const u16 = (d, o) => (d[o] << 8) | d[o + 1];
const i16 = (d, o) => (u16(d, o) << 16) >> 16;
const u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;

class Out {
  constructor() { this.b = []; }
  u8(v) { this.b.push(v & 255); }
  u16(v) { this.b.push((v >> 8) & 255, v & 255); }
  u32(v) { this.u16((v >>> 16) & 0xffff); this.u16(v & 0xffff); }
  bytes(a) { for (const v of a) this.b.push(v); }
  get length() { return this.b.length; }
  done() { return Uint8Array.from(this.b); }
}

export function readSfnt(bytes) {
  const version = u32(bytes, 0);
  if (version !== 0x00010000 && version !== 0x74727565) throw new Error("not a TrueType font");
  const n = u16(bytes, 4), tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(r, r + 4));
    const off = u32(bytes, r + 8), len = u32(bytes, r + 12);
    if (off + len > bytes.length) throw new Error(`font table ${tag} runs past the end`);
    tables.set(tag, bytes.subarray(off, off + len));
  }
  return tables;
}

// Unicode code point -> glyph id, from the best Unicode subtable (format 12 if present, else 4).
export function readCmap(cmap) {
  const subs = [];
  for (let i = 0; i < u16(cmap, 2); i++) {
    const r = 4 + i * 8, pid = u16(cmap, r), eid = u16(cmap, r + 2), off = u32(cmap, r + 4);
    if (pid === 0 || (pid === 3 && (eid === 1 || eid === 10))) subs.push({ format: u16(cmap, off), off });
  }
  const pick = subs.find((s) => s.format === 12) ?? subs.find((s) => s.format === 4);
  if (!pick) throw new Error("font has no Unicode character map");
  const map = new Map(), d = cmap, o = pick.off;
  if (pick.format === 12) {
    for (let g = 0, n = u32(d, o + 12); g < n; g++) {
      const r = o + 16 + g * 12, start = u32(d, r), end = u32(d, r + 4), gid = u32(d, r + 8);
      for (let c = start; c <= end; c++) map.set(c, gid + c - start);
    }
  } else {
    const seg = u16(d, o + 6) / 2, ends = o + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
    for (let s = 0; s < seg; s++) {
      const end = u16(d, ends + s * 2), start = u16(d, starts + s * 2), delta = u16(d, deltas + s * 2), ro = u16(d, ranges + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let gid;
        if (!ro) gid = (c + delta) & 0xffff;
        else {
          const at = ranges + s * 2 + ro + (c - start) * 2;
          gid = u16(d, at);
          if (gid) gid = (gid + delta) & 0xffff;
        }
        if (gid) map.set(c, gid);
      }
    }
  }
  for (const [c, g] of map) if (!g) map.delete(c);
  return map;
}

function glyphs(t) {
  const long = i16(t.get("head"), 50) === 1, n = u16(t.get("maxp"), 4), loca = t.get("loca"), glyf = t.get("glyf");
  const at = (i) => (long ? u32(loca, i * 4) : u16(loca, i * 2) * 2);
  const nh = u16(t.get("hhea"), 34), hmtx = t.get("hmtx");
  const list = [];
  for (let i = 0; i < n; i++) {
    const adv = u16(hmtx, Math.min(i, nh - 1) * 4);
    const lsb = i < nh ? i16(hmtx, i * 4 + 2) : i16(hmtx, nh * 4 + (i - nh) * 2);
    list.push({ data: glyf.subarray(at(i), at(i + 1)), adv, lsb });
  }
  return list;
}

// Component glyph ids of a composite glyph: [{pos, gid}], pos = where the id is stored.
function components(g) {
  const out = [];
  if (g.length < 10 || i16(g, 0) >= 0) return out;
  let p = 10, flags;
  do {
    flags = u16(g, p);
    out.push({ pos: p + 2, gid: u16(g, p + 2) });
    p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
  } while (flags & 0x20);
  return out;
}

function cmapTable(map) {
  const cps = [...map.keys()].sort((a, b) => a - b);
  const bmp = cps.filter((c) => c < 0xffff);
  // format 4: one segment per run of consecutive code points
  const segs = [];
  for (const c of bmp) {
    const last = segs[segs.length - 1];
    if (last && c === last.end + 1) last.end = c;
    else segs.push({ start: c, end: c });
  }
  const glyphArray = [];
  for (const s of segs) {
    const d = map.get(s.start) - s.start;
    let same = true;
    for (let c = s.start; c <= s.end; c++) if (map.get(c) - c !== d) { same = false; break; }
    if (same) { s.delta = d & 0xffff; s.ro = null; }
    else { s.delta = 0; s.ro = glyphArray.length; for (let c = s.start; c <= s.end; c++) glyphArray.push(map.get(c)); }
  }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1, ro: null });
  const n = segs.length, sr = 2 * 2 ** Math.floor(Math.log2(n));
  const f4 = new Out();
  f4.u16(4); f4.u16(16 + n * 8 + glyphArray.length * 2); f4.u16(0);
  f4.u16(n * 2); f4.u16(sr); f4.u16(Math.log2(sr / 2)); f4.u16(n * 2 - sr);
  for (const s of segs) f4.u16(s.end);
  f4.u16(0);
  for (const s of segs) f4.u16(s.start);
  for (const s of segs) f4.u16(s.delta);
  segs.forEach((s, i) => f4.u16(s.ro === null ? 0 : 2 * (n - i) + 2 * s.ro));
  for (const g of glyphArray) f4.u16(g);
  if (f4.length > 0xffff) throw new Error("character map too large");
  // format 12, only when there are characters beyond the BMP
  let f12 = null;
  if (cps.some((c) => c > 0xffff)) {
    const groups = [];
    for (const c of cps) {
      const g = map.get(c), last = groups[groups.length - 1];
      if (last && c === last.end + 1 && g === last.gid + (c - last.start)) last.end = c;
      else groups.push({ start: c, end: c, gid: g });
    }
    f12 = new Out();
    f12.u16(12); f12.u16(0); f12.u32(16 + groups.length * 12); f12.u32(0); f12.u32(groups.length);
    for (const g of groups) { f12.u32(g.start); f12.u32(g.end); f12.u32(g.gid); }
  }
  const recs = f12 ? [[0, 3, 0], [0, 4, 1], [3, 1, 0], [3, 10, 1]] : [[0, 3, 0], [3, 1, 0]];
  const head = 4 + recs.length * 8, subs = [f4.done(), f12?.done()];
  const offs = [head, head + subs[0].length];
  const out = new Out();
  out.u16(0); out.u16(recs.length);
  for (const [p, e, k] of recs) { out.u16(p); out.u16(e); out.u32(offs[k]); }
  out.bytes(subs[0]);
  if (subs[1]) out.bytes(subs[1]);
  return out.done();
}

function postTable(post, oldCount, total) {
  if (u32(post, 0) !== 0x00020000) return post; // format 3 (no names) etc.: nothing to extend
  const out = new Out();
  out.bytes(post.subarray(0, 32));
  out.u16(total);
  let strings = 0;
  const tail = post.subarray(34 + oldCount * 2);
  for (let p = 0; p < tail.length; p += 1 + tail[p]) strings++;
  for (let i = 0; i < oldCount; i++) out.u16(u16(post, 34 + i * 2));
  for (let i = oldCount; i < total; i++) out.u16(258 + strings + (i - oldCount));
  out.bytes(tail);
  for (let i = oldCount; i < total; i++) {
    const name = `nb${i}`;
    out.u8(name.length);
    for (const ch of name) out.u8(ch.charCodeAt(0));
  }
  return out.done();
}

function checksum(d) {
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s = (s + (((d[i] << 24) | ((d[i + 1] ?? 0) << 16) | ((d[i + 2] ?? 0) << 8) | (d[i + 3] ?? 0)) >>> 0)) >>> 0;
  return s;
}

function writeSfnt(tables) {
  const tags = [...tables.keys()].sort();
  const head = Uint8Array.from(tables.get("head"));
  head.fill(0, 8, 12); // checkSumAdjustment is 0 while checksums are taken
  tables = new Map(tables).set("head", head);
  const n = tags.length, sr = 16 * 2 ** Math.floor(Math.log2(n));
  let size = 12 + n * 16;
  const offs = tags.map((t) => { const o = size; size += (tables.get(t).length + 3) & ~3; return o; });
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x00010000); dv.setUint16(4, n); dv.setUint16(6, sr); dv.setUint16(8, Math.log2(sr / 16)); dv.setUint16(10, n * 16 - sr);
  tags.forEach((t, i) => {
    const d = tables.get(t), r = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[r + k] = t.charCodeAt(k);
    dv.setUint32(r + 4, checksum(d)); dv.setUint32(r + 8, offs[i]); dv.setUint32(r + 12, d.length);
    out.set(d, offs[i]);
  });
  dv.setUint32(offs[tags.indexOf("head")] + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

const copy = (d) => Uint8Array.from(d);

// ours: the open font's bytes; helv: the user's HelveticaBold.ttf; size: the file's size on the iPod.
// Returns the new file's bytes, exactly `size` long (zero padded).
export function uiFontFor(ours, helv, size) {
  const T = readSfnt(ours), H = readSfnt(helv);
  for (const tag of ["head", "hhea", "hmtx", "maxp", "loca", "glyf", "cmap", "name", "post"]) {
    if (!T.has(tag) || !H.has(tag)) throw new Error(`a font has no ${tag} table`);
  }
  for (const tag of ["hdmx", "LTSH", "VDMX", "vmtx", "GSUB", "GPOS", "gvar"]) if (T.has(tag)) throw new Error(`the chosen font still has a ${tag} table`);
  const mine = glyphs(T), theirs = glyphs(H);
  const map = readCmap(T.get("cmap")), helvMap = readCmap(H.get("cmap"));

  // Characters Helvetica Bold has and this font doesn't: bring their glyphs (and components) across.
  const newId = new Map();
  const bring = (gid) => {
    if (newId.has(gid)) return newId.get(gid);
    const id = mine.length;
    newId.set(gid, id);
    const g = theirs[gid];
    const data = copy(g.data);
    mine.push({ data, adv: g.adv, lsb: g.lsb });
    for (const c of components(g.data)) {
      const sub = bring(c.gid);
      data[c.pos] = sub >> 8; data[c.pos + 1] = sub & 255;
    }
    return id;
  };
  const oldCount = mine.length;
  let filled = 0;
  for (const [cp, gid] of [...helvMap].sort((a, b) => a[0] - b[0])) {
    if (map.has(cp) || gid >= theirs.length) continue;
    map.set(cp, bring(gid));
    filled++;
  }
  const total = mine.length;
  if (total > 0xffff) throw new Error("too many glyphs");

  // glyf + long loca + full hmtx
  const glyf = new Out(), loca = new Out(), hmtx = new Out();
  for (const g of mine) {
    loca.u32(glyf.length);
    glyf.bytes(g.data);
    while (glyf.length % 4) glyf.u8(0);
    hmtx.u16(g.adv); hmtx.u16(g.lsb & 0xffff);
  }
  loca.u32(glyf.length);

  const head = copy(T.get("head")), hh = H.get("head");
  const hv = new DataView(head.buffer);
  hv.setInt16(36, Math.min(i16(head, 36), i16(hh, 36))); hv.setInt16(38, Math.min(i16(head, 38), i16(hh, 38)));
  hv.setInt16(40, Math.max(i16(head, 40), i16(hh, 40))); hv.setInt16(42, Math.max(i16(head, 42), i16(hh, 42)));
  hv.setInt16(50, 1);

  const hhea = copy(T.get("hhea")), hd = new DataView(hhea.buffer), H2 = H.get("hhea");
  hd.setUint16(10, Math.max(u16(hhea, 10), u16(H2, 10)));
  hd.setInt16(12, Math.min(i16(hhea, 12), i16(H2, 12)));
  hd.setInt16(14, Math.min(i16(hhea, 14), i16(H2, 14)));
  hd.setInt16(16, Math.max(i16(hhea, 16), i16(H2, 16)));
  hd.setUint16(34, total);

  const maxp = copy(T.get("maxp")), mv = new DataView(maxp.buffer), M2 = H.get("maxp");
  mv.setUint16(4, total);
  if (u32(maxp, 0) === 0x00010000) {
    for (let o = 6; o + 2 <= Math.min(maxp.length, M2.length); o += 2) mv.setUint16(o, Math.max(u16(maxp, o), u16(M2, o)));
  }

  const tables = new Map(T);
  tables.set("glyf", glyf.done());
  tables.set("loca", loca.done());
  tables.set("hmtx", hmtx.done());
  tables.set("head", head);
  tables.set("hhea", hhea);
  tables.set("maxp", maxp);
  tables.set("cmap", cmapTable(map));
  tables.set("post", postTable(T.get("post"), oldCount, total));
  tables.set("name", H.get("name")); // how the firmware finds its UI font

  const font = writeSfnt(tables);
  if (font.length > size) throw new Error(`the font comes out at ${font.length.toLocaleString()} bytes; the iPod's slot holds ${size.toLocaleString()}`);
  const out = new Uint8Array(size);
  out.set(font);

  // Check: every character Helvetica Bold had now maps to a glyph, and the names are Helvetica Bold's.
  const back = readSfnt(out), backMap = readCmap(back.get("cmap"));
  for (const cp of helvMap.keys()) if (!backMap.has(cp)) throw new Error(`character U+${cp.toString(16)} went missing`);
  if (u16(back.get("maxp"), 4) !== total) throw new Error("glyph count didn't read back");
  return { bytes: out, filled, glyphs: total, fontSize: font.length };
}
