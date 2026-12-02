// Colour reduction for palette slots.
// medianCut + dither follow the project's 2026-11 wallpaper script (opaque photos);
// quantizeRGBA handles redrawn art, which is a few colours plus soft alpha edges.

// Median cut over colour vectors. `colours` is an array of [c0, c1, ...] (3 or 4 channels),
// `weights` the pixel count for each. Returns up to n representative colours.
export function medianCut(colours, weights, n) {
  const dims = colours[0]?.length ?? 3;
  const boxStats = (items) => {
    const lo = new Array(dims).fill(Infinity), hi = new Array(dims).fill(-Infinity);
    let count = 0;
    for (const i of items) {
      const c = colours[i];
      for (let k = 0; k < dims; k++) { if (c[k] < lo[k]) lo[k] = c[k]; if (c[k] > hi[k]) hi[k] = c[k]; }
      count += weights[i];
    }
    const ranges = lo.map((l, k) => hi[k] - l);
    return { ranges, count, score: Math.max(...ranges) * count };
  };
  let boxes = [{ items: colours.map((_, i) => i), ...boxStats(colours.map((_, i) => i)) }];
  while (boxes.length < n) {
    let best = -1;
    for (let b = 0; b < boxes.length; b++) {
      if (boxes[b].items.length > 1 && boxes[b].score > 0 && (best < 0 || boxes[b].score > boxes[best].score)) best = b;
    }
    if (best < 0) break;
    const box = boxes[best];
    const ch = box.ranges.indexOf(Math.max(...box.ranges));
    const items = box.items.slice().sort((a, b) => colours[a][ch] - colours[b][ch]);
    // Split at the weighted median so busy colours get their own boxes.
    let acc = 0, mid = 1;
    for (let i = 0; i < items.length - 1; i++) {
      acc += weights[items[i]];
      if (acc >= box.count / 2) { mid = i + 1; break; }
      mid = i + 1;
    }
    const a = items.slice(0, mid), b = items.slice(mid);
    boxes.splice(best, 1, { items: a, ...boxStats(a) }, { items: b, ...boxStats(b) });
  }
  const out = boxes.map(({ items, count }) => {
    const sum = new Array(dims).fill(0);
    for (const i of items) for (let k = 0; k < dims; k++) sum[k] += colours[i][k] * weights[i];
    return sum.map((s) => Math.round(s / count));
  });
  const seen = new Set();
  return out.filter((c) => { const k = c.join(","); if (seen.has(k)) return false; seen.add(k); return true; });
}

function uniqueColours(rgba, channels) {
  const map = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    let key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    if (channels === 4) key = key * 256 + rgba[i + 3];
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  const colours = [], weights = [];
  for (const [key, count] of map) {
    const c = channels === 4
      ? [Math.floor(key / 256) >> 16 & 255, Math.floor(key / 256) >> 8 & 255, Math.floor(key / 256) & 255, key % 256]
      : [key >> 16 & 255, key >> 8 & 255, key & 255];
    colours.push(c);
    weights.push(count);
  }
  return { colours, weights };
}

// Opaque image (RGBA, alpha ignored) -> { palette: [[r,g,b]...], indices } with Floyd–Steinberg dithering.
export function quantizePhoto(rgba, w, h, n) {
  const { colours, weights } = uniqueColours(rgba, 3);
  const pal = colours.length <= n ? colours : medianCut(colours, weights, n);
  const memo = new Map();
  const nearest = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let hit = memo.get(key);
    if (hit === undefined) {
      let bd = Infinity;
      for (let i = 0; i < pal.length; i++) {
        const dr = pal[i][0] - r, dg = pal[i][1] - g, db = pal[i][2] - b, d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; hit = i; }
      }
      memo.set(key, hit);
    }
    return hit;
  };
  const cur = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { cur[i * 3] = rgba[i * 4]; cur[i * 3 + 1] = rgba[i * 4 + 1]; cur[i * 3 + 2] = rgba[i * 4 + 2]; }
  const indices = new Uint16Array(w * h);
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = clamp(cur[i * 3]), g = clamp(cur[i * 3 + 1]), b = clamp(cur[i * 3 + 2]);
      const idx = nearest(r | 0, g | 0, b | 0);
      indices[i] = idx;
      const er = r - pal[idx][0], eg = g - pal[idx][1], eb = b - pal[idx][2];
      for (const [dx, dy, f] of [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < w && ny < h) {
          const j = (ny * w + nx) * 3;
          cur[j] += er * f; cur[j + 1] += eg * f; cur[j + 2] += eb * f;
        }
      }
    }
  }
  return { palette: pal.map((c) => [...c, 255]), indices };
}

// RGBA art -> { palette: [[r,g,b,a]...], indices }, no dithering (keeps flat edges clean).
export function quantizeRGBA(rgba, n) {
  const { colours, weights } = uniqueColours(rgba, 4);
  const pal = colours.length <= n ? colours : medianCut(colours, weights, n);
  const index = new Map(pal.map((c, i) => [c.join(","), i]));
  const memo = new Map();
  const indices = new Uint16Array(rgba.length / 4);
  for (let p = 0; p < indices.length; p++) {
    const o = p * 4;
    const key = `${rgba[o]},${rgba[o + 1]},${rgba[o + 2]},${rgba[o + 3]}`;
    let hit = index.get(key) ?? memo.get(key);
    if (hit === undefined) {
      let bd = Infinity;
      for (let i = 0; i < pal.length; i++) {
        const c = pal[i];
        const d = (c[0] - rgba[o]) ** 2 + (c[1] - rgba[o + 1]) ** 2 + (c[2] - rgba[o + 2]) ** 2 + 2 * (c[3] - rgba[o + 3]) ** 2;
        if (d < bd) { bd = d; hit = i; }
      }
      memo.set(key, hit);
    }
    indices[p] = hit;
  }
  return { palette: pal, indices };
}
