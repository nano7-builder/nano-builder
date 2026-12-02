// Minimal zip reader and writer: central directory, stored and deflated members, CRC-32.
// IPSW files are ordinary (non-zip64) zips well under 4 GB.

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

export function listZip(bytes) {
  // End of central directory: signature 0x06054b50, within the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a zip file (no end-of-directory record).");
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (u32(bytes, p) !== 0x02014b50) throw new Error("Zip central directory is damaged.");
    const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    if (u32(bytes, local) !== 0x04034b50) throw new Error("Zip local header is damaged.");
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)),
      madeBy: u16(bytes, p + 4),
      needed: u16(bytes, p + 6),
      method: u16(bytes, p + 10),
      time: u16(bytes, p + 12),
      date: u16(bytes, p + 14),
      crc: u32(bytes, p + 16),
      compressedSize: u32(bytes, p + 20),
      size: u32(bytes, p + 24),
      externalAttrs: u32(bytes, p + 38),
      dataOffset: local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export async function readEntry(bytes, entry) {
  const raw = bytes.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  let out;
  if (entry.method === 0) {
    out = raw;
  } else if (entry.method === 8) {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    out = new Uint8Array(await new Response(stream).arrayBuffer());
  } else {
    throw new Error(`${entry.name} uses zip method ${entry.method}, which isn't supported.`);
  }
  if (out.length !== entry.size) throw new Error(`${entry.name} unpacked to the wrong size.`);
  if (crc32(out) !== entry.crc) throw new Error(`${entry.name} failed its CRC check.`);
  return out;
}

let table;
function crcTable() {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  return table;
}

// Incremental CRC-32: crc32(b, crc32(a)) === crc32(a + b).
export function crc32(d, previous = 0) {
  const t = crcTable();
  let c = (previous ^ 0xffffffff) >>> 0;
  for (let i = 0; i < d.length; i++) c = t[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Writes a zip with every member stored (no compression), keeping each member's name, order,
// timestamp and attributes. `members` is [{ entry (from listZip), parts: [Uint8Array...], crc }].
// Returns a Blob; member data is passed as parts so large files aren't copied first.
export function writeStoredZip(members) {
  const enc = new TextEncoder();
  const out = [];
  const central = [];
  let offset = 0;
  for (const { entry, parts, crc } of members) {
    const name = enc.encode(entry.name);
    const size = parts.reduce((n, p) => n + p.length, 0);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);           // version needed: 2.0, as in Apple's and NanoApps' IPSWs
    local.setUint16(6, 0, true);            // flags: none (sizes are in this header)
    local.setUint16(8, 0, true);            // method: stored
    local.setUint16(10, entry.time, true);
    local.setUint16(12, entry.date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    out.push(new Uint8Array(local.buffer), name, ...parts);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, entry.madeBy, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, entry.time, true);
    c.setUint16(14, entry.date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(38, entry.externalAttrs, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, members.length, true);
  end.setUint16(10, members.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...out, ...central, new Uint8Array(end.buffer)], { type: "application/octet-stream" });
}
