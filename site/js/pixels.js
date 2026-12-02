// Decode one artwork entry to RGBA bytes (width * height * 4).
// Every format steps through rows by the entry's stride, since rows can be padded.
// Masks (0x4, 0x8) carry no colour, so they decode to opaque greyscale.
// tools/inspect_ipsw.py decodes the same way, so pixel hashes can be compared.

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

// Palette formats: u32 colour count, then that many BGRA colours, then indices.
export function readPalette(db, img) {
  if (img.format !== 0x64 && img.format !== 0x65) return null;
  const n = u32(db, img.data);
  const colours = [];
  for (let i = 0; i < n; i++) {
    const o = img.data + 4 + i * 4;
    colours.push([db[o + 2], db[o + 1], db[o], db[o + 3]]);
  }
  return colours;
}

export function decode(db, img) {
  const { width: w, height: h, stride, format } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  let base = img.data;
  const palette = readPalette(db, img);
  if (palette) base += 4 + palette.length * 4;
  if (base + stride * h > img.data + img.dataSize) throw new Error("pixel data is shorter than width × height");

  for (let y = 0; y < h; y++) {
    const row = base + y * stride;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let r, g, b, a = 255;
      switch (format) {
        case 0x64:
        case 0x65: {
          const idx = format === 0x64 ? db[row + x] : u16(db, row + x * 2);
          const c = palette[idx] ?? [255, 0, 255, 255]; // magenta flags a bad index
          [r, g, b, a] = c;
          break;
        }
        case 0x1888: {
          const p = row + x * 4;
          b = db[p]; g = db[p + 1]; r = db[p + 2]; a = db[p + 3];
          break;
        }
        case 0x565: {
          const v = u16(db, row + x * 2);
          const r5 = v >> 11, g6 = (v >> 5) & 63, b5 = v & 31;
          r = (r5 << 3) | (r5 >> 2); g = (g6 << 2) | (g6 >> 4); b = (b5 << 3) | (b5 >> 2);
          break;
        }
        case 0x8:
          r = g = b = db[row + x];
          break;
        case 0x4: {
          const byte = db[row + (x >> 1)];
          r = g = b = ((x & 1) ? byte & 15 : byte >> 4) * 17; // high nibble is the left pixel
          break;
        }
        default:
          throw new Error(`unknown pixel format 0x${format.toString(16)}`);
      }
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
    }
  }
  return out;
}
