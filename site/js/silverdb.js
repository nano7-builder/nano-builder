// SilverImagesDB.LE.bin: the artwork database (format documented by silverutil).
//
// Header:  u32 version (3) | u32 ? | u32 ? | "paMB" | u32 count | u32 ? | u32 table offset
// Table:   count x { u32 id, u32 offset, u32 size }, offsets relative to the end of the table
// Entry:   32-byte header, then `dataSize` bytes of pixel data
//   +0  u16 format    +2 u16 (always 1)   +4 u16 row stride (bytes)   +6 u16 bits per pixel
//   +16 u32 height    +20 u32 width       +24 u32 id                  +28 u32 data size

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

export const FORMATS = {
  0x64: "8-bit palette",
  0x65: "16-bit palette",
  0x1888: "BGRA 32-bit",
  0x565: "RGB565",
  0x8: "8-bit mask",
  0x4: "4-bit mask",
};

export function readImageDb(db) {
  if (u32(db, 0) !== 3 || String.fromCharCode(...db.subarray(12, 16)) !== "paMB") {
    throw new Error("SilverImagesDB.LE.bin has an unexpected header.");
  }
  const count = u32(db, 16);
  const tableOffset = u32(db, 24);
  const dataBase = tableOffset + count * 12;
  const images = [];
  for (let i = 0; i < count; i++) {
    const t = tableOffset + i * 12;
    const id = u32(db, t), offset = u32(db, t + 4), size = u32(db, t + 8);
    const img = { index: i, id, size, entry: dataBase + offset, empty: size === 0, problem: null };
    if (!img.empty) {
      const p = img.entry;
      img.format = u16(db, p);
      img.flag = u16(db, p + 2);
      img.stride = u16(db, p + 4);
      img.bpp = u16(db, p + 6);
      img.height = u32(db, p + 16);
      img.width = u32(db, p + 20);
      img.dataSize = u32(db, p + 28);
      img.data = p + 32;
      if (u32(db, p + 24) !== id) img.problem = "header ID doesn't match the table";
      else if (img.dataSize + 32 !== size) img.problem = "header size doesn't match the table";
      else if (img.data + img.dataSize > db.length) img.problem = "data runs past the end of the database";
    }
    images.push(img);
  }
  return { count, tableOffset, images };
}
