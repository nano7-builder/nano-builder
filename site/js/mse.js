// Firmware.MSE section table.
// Layout as documented by silverutil / ipodhax: a table at 0x5000 of 40-byte entries,
// each starting with a 4-byte tag and a 4-byte name, both stored byte-reversed
// ("crsr" on disk is the "rsrc" section). Section data begins 0x1000 past the
// recorded offset, plus a per-section header size.

const TABLE = 0x5000, ENTRY = 40, MAX = 16, DATA_HEADER = 0x1000;
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
const rev4 = (d, o) => String.fromCharCode(d[o + 3], d[o + 2], d[o + 1], d[o]);

export function readSections(mse) {
  const out = [];
  for (let i = 0; i < MAX; i++) {
    const o = TABLE + i * ENTRY;
    if (o + ENTRY > mse.length) break;
    if (u32(mse, o) === 0 && u32(mse, o + 4) === 0) continue;
    const s = {
      index: i,
      tag: rev4(mse, o),
      name: rev4(mse, o + 4),
      offset: u32(mse, o + 12),
      length: u32(mse, o + 16),
      field20: u32(mse, o + 20),
      headerSize: u32(mse, o + 24),
      field32: u32(mse, o + 32),
    };
    s.dataStart = s.offset + DATA_HEADER + s.headerSize;
    out.push(s);
  }
  if (!out.length) throw new Error("No sections found in Firmware.MSE.");
  return out;
}
