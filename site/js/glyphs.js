// Flat glyph shapes for the redrawn controls, ported from the project's 2026-11 redraw script
// (the project's Graphite design). Shapes are drawn in a 112-unit square at 8x resolution;
// a glyph's mask is the alpha channel (255 = ink, 0 = see-through).

export const N = 112, SS = 8;
export const FONT = "NanoHelvetica, Helvetica, Arial, sans-serif";

export class G {
  constructor() {
    this.c = new OffscreenCanvas(N * SS, N * SS);
    this.x = this.c.getContext("2d");
    this.x.lineCap = "round";
    this.x.lineJoin = "round";
  }

  // v = 255 draws ink, 0 cuts out, values between draw partial ink (as PIL's fill=v did).
  style(v) {
    const x = this.x;
    if (v <= 0) { x.globalCompositeOperation = "destination-out"; x.fillStyle = x.strokeStyle = "#000"; }
    else { x.globalCompositeOperation = "source-over"; x.fillStyle = x.strokeStyle = `rgba(255,255,255,${v / 255})`; }
  }

  rect(x0, y0, x1, y1, r = 0, v = 255) {
    this.style(v);
    this.x.beginPath();
    this.x.roundRect(x0 * SS, y0 * SS, (x1 - x0) * SS, (y1 - y0) * SS, r * SS);
    this.x.fill();
  }

  circle(cx, cy, r, v = 255) { this.ellipse(cx - r, cy - r, cx + r, cy + r, v); }

  ellipse(x0, y0, x1, y1, v = 255) {
    this.style(v);
    this.x.beginPath();
    this.x.ellipse((x0 + x1) / 2 * SS, (y0 + y1) / 2 * SS, Math.abs(x1 - x0) / 2 * SS, Math.abs(y1 - y0) / 2 * SS, 0, 0, Math.PI * 2);
    this.x.fill();
  }

  poly(pts, v = 255) {
    this.style(v);
    this.x.beginPath();
    pts.forEach(([px, py], i) => (i ? this.x.lineTo(px * SS, py * SS) : this.x.moveTo(px * SS, py * SS)));
    this.x.closePath();
    this.x.fill();
  }

  line(x0, y0, x1, y1, w = 5, v = 255) { this.path([[x0, y0], [x1, y1]], w, v); }

  path(pts, w = 5, v = 255) {
    this.style(v);
    this.x.lineWidth = w * SS;
    this.x.beginPath();
    pts.forEach(([px, py], i) => (i ? this.x.lineTo(px * SS, py * SS) : this.x.moveTo(px * SS, py * SS)));
    this.x.stroke();
  }

  // PIL-style arc: radius r is the outer edge, the band is w wide, angles in degrees clockwise from 3 o'clock.
  arc(cx, cy, r, a0, a1, w = 5, v = 255) {
    this.style(v);
    this.x.lineWidth = w * SS;
    this.x.beginPath();
    this.x.arc(cx * SS, cy * SS, (r - w / 2) * SS, a0 * Math.PI / 180, a1 * Math.PI / 180);
    this.x.stroke();
  }

  // Ellipse outline (band inside the box) rotated anticlockwise by `deg` around the centre.
  ringRotated(x0, y0, x1, y1, w, deg) {
    const x = this.x;
    this.style(255);
    x.save();
    x.translate(N * SS / 2, N * SS / 2);
    x.rotate(-deg * Math.PI / 180);
    x.translate(-N * SS / 2, -N * SS / 2);
    x.lineWidth = w * SS;
    x.beginPath();
    x.ellipse((x0 + x1) / 2 * SS, (y0 + y1) / 2 * SS, ((x1 - x0) / 2 - w / 2) * SS, ((y1 - y0) / 2 - w / 2) * SS, 0, 0, Math.PI * 2);
    x.stroke();
    x.restore();
  }

  // Cuts another glyph out of this one, scaled about the centre.
  cutScaled(other, scale) {
    const size = N * SS * scale, o = (N * SS - size) / 2;
    this.x.globalCompositeOperation = "destination-out";
    this.x.drawImage(other.c, o, o, size, size);
    this.x.globalCompositeOperation = "source-over";
  }

  // Text centred on (cx, cy) in 112-unit coordinates, `px` in units.
  text(str, cx, cy, px, v = 255) {
    const x = this.x;
    this.style(v);
    x.font = `bold ${px * SS}px ${FONT}`;
    x.textAlign = "left";
    x.textBaseline = "alphabetic";
    const m = x.measureText(str);
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    x.fillText(str, cx * SS - w / 2 + m.actualBoundingBoxLeft, cy * SS - h / 2 + m.actualBoundingBoxAscent);
  }

  alpha() {
    const d = this.x.getImageData(0, 0, N * SS, N * SS).data;
    const a = new Uint8Array(N * SS * N * SS);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    return a;
  }
}

// ---- glyphs, drawn roughly inside 20..92 ----
export const play = (g) => g.poly([[34, 24], [34, 88], [86, 56]]);
export const pause = (g) => { g.rect(32, 26, 49, 86, 5); g.rect(63, 26, 80, 86, 5); };
export const stop = (g) => g.rect(28, 28, 84, 84, 9);
export const next = (g) => { g.poly([[22, 28], [22, 84], [66, 56]]); g.rect(72, 28, 84, 84, 4); };
export const prev = (g) => { g.poly([[90, 28], [90, 84], [46, 56]]); g.rect(28, 28, 40, 84, 4); };
export const forward = (g) => { g.poly([[20, 30], [20, 82], [56, 56]]); g.poly([[56, 30], [56, 82], [92, 56]]); };
export const rewind = (g) => { g.poly([[92, 30], [92, 82], [56, 56]]); g.poly([[56, 30], [56, 82], [20, 56]]); };
export const listing = (g) => { for (const y of [32, 56, 80]) { g.circle(26, y, 4.5); g.rect(38, y - 3.5, 90, y + 3.5, 3.5); } };
export const bars = (g) => { for (const y of [32, 56, 80]) g.rect(22, y - 5, 90, y + 5, 5); };
export const speaker = (g) => { g.poly([[22, 44], [38, 44], [58, 26], [58, 86], [38, 68], [22, 68]]); g.rect(22, 44, 40, 68, 3); };
export const speakerOn = (g) => { speaker(g); g.arc(58, 56, 16, -45, 45, 6); g.arc(58, 56, 30, -45, 45, 6); };
export const speakerOff = (g) => { speaker(g); g.arc(58, 56, 16, -45, 45, 6, 120); g.arc(58, 56, 30, -45, 45, 6, 120); };
export const bluetooth = (g) => g.path([[42, 38], [72, 66], [56, 82], [56, 30], [72, 46], [42, 74]], 6);
export const speakerBt = (g) => {
  g.poly([[14, 46], [28, 46], [46, 30], [46, 82], [28, 66], [14, 66]]);
  g.path([[62, 42], [86, 64], [74, 78], [74, 34], [86, 48], [62, 70]], 5);
};
export const repeat = (g) => {
  g.path([[30, 60], [30, 44], [40, 36], [76, 36]], 7);
  g.poly([[74, 22], [92, 36], [74, 50]]);
  g.path([[82, 52], [82, 68], [72, 76], [36, 76]], 7);
  g.poly([[38, 62], [20, 76], [38, 90]]);
};
export const repeatOne = (g) => { repeat(g); g.rect(50, 44, 62, 68, 2); g.poly([[50, 44], [58, 44], [50, 52]]); };
export const shuffle = (g) => {
  g.path([[22, 36], [38, 36], [66, 76], [78, 76]], 7);
  g.path([[22, 76], [38, 76], [66, 36], [78, 36]], 7);
  g.poly([[76, 22], [92, 36], [76, 50]]);
  g.poly([[76, 62], [92, 76], [76, 90]]);
};
export const atom = (g) => { g.circle(56, 56, 8); for (const a of [0, 60, 120]) g.ringRotated(18, 40, 94, 72, 5, a); };
export const caption = (g) => {
  g.rect(22, 28, 90, 74, 11);
  g.poly([[40, 72], [40, 90], [58, 72]]);
  g.rect(34, 42, 78, 47, 2.5, 0);
  g.rect(34, 56, 62, 61, 2.5, 0);
};
export const skip30 = (g) => { g.arc(56, 58, 30, -60, 240, 6); g.poly([[60, 16], [60, 40], [40, 28]]); };
export const music = (g) => {
  g.circle(38, 76, 12); g.circle(76, 72, 12);
  g.rect(44, 28, 50, 76); g.rect(82, 24, 88, 72);
  g.poly([[44, 28], [88, 24], [88, 38], [44, 42]]);
};
export const note = (g) => { g.circle(46, 76, 14); g.rect(53, 24, 60, 76, 2); g.poly([[53, 24], [60, 24], [82, 40], [82, 52], [60, 38]]); };
export const book = (g) => { g.poly([[24, 28], [53, 36], [53, 88], [24, 80]]); g.poly([[88, 28], [59, 36], [59, 88], [88, 80]]); };
export const film = (g) => {
  g.rect(24, 24, 88, 88, 9);
  for (const y of [32, 46, 60, 74]) { g.rect(29, y, 36, y + 7, 0, 0); g.rect(76, y, 83, y + 7, 0, 0); }
  g.rect(42, 31, 70, 52, 2, 0); g.rect(42, 60, 70, 81, 2, 0);
};
export const tv = (g) => { g.rect(20, 28, 92, 76, 8); g.rect(27, 35, 85, 69, 3, 0); g.rect(40, 84, 72, 90, 3); g.rect(52, 76, 60, 86); };
export const podcast = (g) => {
  g.circle(56, 48, 9);
  g.arc(56, 48, 22, 150, 390, 6);
  g.arc(56, 48, 35, 150, 390, 6);
  g.rect(51.5, 60, 60.5, 92, 4.5);
};
export const cap = (g) => {
  g.poly([[56, 28], [96, 46], [56, 64], [16, 46]]);
  g.poly([[34, 60], [56, 70], [78, 60], [78, 76], [56, 86], [34, 76]]);
  g.rect(90, 48, 95, 72, 2.5);
};
export const photos = (g) => {
  g.rect(20, 28, 92, 84, 10);
  g.circle(74, 44, 7, 0);
  g.poly([[28, 78], [50, 48], [64, 66], [72, 58], [86, 78]], 0);
};
export const album = (g) => {
  g.rect(34, 22, 90, 78, 8, 130);
  g.rect(22, 34, 78, 90, 8, 255);
  g.circle(44, 72, 7, 0); g.rect(49, 48, 53, 72, 0, 0); g.poly([[49, 48], [53, 48], [64, 54], [64, 60], [53, 54]], 0);
};
const person = (g, cx = 56, cy = 38, s = 1.0, v = 255) => {
  g.circle(cx, cy, 15 * s, v);
  g.ellipse(cx - 27 * s, cy + 19 * s, cx + 27 * s, cy + 60 * s, v);
};
export const people = (g) => {
  person(g, 28, 44, 0.72, 150); person(g, 84, 44, 0.72, 150);
  g.rect(0, 84, 112, 112, 0, 0);
  person(g, 56, 36, 1.0);
  g.rect(0, 88, 112, 112, 0, 0);
};
export const artist = (g) => { person(g, 56, 36, 1.0); g.rect(0, 88, 112, 112, 0, 0); };
export const folder = (g) => { g.rect(20, 30, 56, 52, 7); g.rect(20, 38, 92, 84, 9); };
export const playlist = (g) => {
  for (const [y, w] of [[30, 46], [46, 46], [62, 30], [78, 30]]) g.rect(20, y - 3, 20 + w, y + 3, 3);
  g.circle(70, 78, 10); g.rect(75, 34, 81, 78); g.poly([[75, 34], [81, 34], [94, 44], [94, 52], [81, 44]]);
};
export const guitar = (g) => {
  g.circle(42, 72, 18); g.circle(58, 56, 12);
  g.circle(42, 72, 6, 0);
  g.path([[58, 56], [88, 26]], 7);
  g.rect(82, 18, 96, 32, 3);
};
export const clef = (g) => {
  g.arc(56, 66, 17, 0, 300, 6); g.path([[58, 20], [58, 88]], 5);
  g.arc(66, 34, 13, 150, 40, 5); g.circle(50, 88, 5);
};
export const gear = (g) => {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const c = i * Math.PI / 4;
    for (const [off, r] of [[-0.27, 26], [-0.17, 34], [0.17, 34], [0.27, 26]]) pts.push([56 + r * Math.cos(c + off), 56 + r * Math.sin(c + off)]);
  }
  g.poly(pts); g.circle(56, 56, 26); g.circle(56, 56, 12, 0);
};
export const check = (g) => g.path([[26, 58], [46, 78], [86, 32]], 11);
export const chevron = (g) => g.path([[42, 24], [72, 56], [42, 88]], 13);
export const arrowLeft = (g) => { g.poly([[52, 26], [22, 56], [52, 86]]); g.rect(46, 45, 90, 67, 4); };
export const arrowRight = (g) => { g.poly([[60, 26], [90, 56], [60, 86]]); g.rect(22, 45, 66, 67, 4); };
export const arrowUp = (g) => { g.poly([[26, 54], [56, 22], [86, 54]]); g.rect(45, 48, 67, 90, 4); };
export const arrowDown = (g) => { g.poly([[26, 58], [56, 90], [86, 58]]); g.rect(45, 22, 67, 64, 4); };
export const plus = (g) => { g.rect(50, 24, 62, 88, 5); g.rect(24, 50, 88, 62, 5); };
export const disc = (g) => g.circle(56, 56, 34);
export const ring = (g) => { g.circle(56, 56, 34); g.circle(56, 56, 25, 0); g.circle(56, 56, 16); };
export const circled = (inner) => (g) => {
  g.circle(56, 56, 38);
  const m = new G();
  inner(m);
  g.cutScaled(m, 0.55);
};
export const stopwatch = (g) => {
  g.arc(56, 62, 30, -80, 260, 7); g.rect(48, 18, 64, 24, 3); g.rect(53, 22, 59, 34);
  g.path([[56, 62], [70, 46]], 6);
};
export const clockBack = (g) => {
  g.arc(58, 58, 30, -120, 200, 7); g.poly([[14, 52], [34, 72], [42, 46]]);
  g.path([[58, 40], [58, 60], [72, 68]], 6);
};
export const info = (g) => { g.circle(56, 56, 36); g.circle(56, 36, 6, 0); g.rect(50, 48, 62, 80, 4, 0); };
export const warn = (g) => { g.poly([[56, 18], [98, 90], [14, 90]]); g.rect(52, 42, 60, 68, 4, 0); g.circle(56, 78, 5, 0); };
export const flame = (g) => {
  g.ellipse(32, 44, 80, 92);
  g.poly([[34, 66], [42, 42], [52, 50], [58, 18], [76, 48], [78, 66]]);
  g.ellipse(46, 64, 66, 86, 0);
};
export const road = (g) => {
  g.poly([[44, 22], [68, 22], [92, 90], [20, 90]]);
  for (const [y0, y1] of [[30, 42], [52, 66], [74, 88]]) g.rect(53, y0, 59, y1, 0, 0);
};
export const heart = (g) => {
  g.circle(40, 44, 18); g.circle(72, 44, 18);
  g.poly([[24, 52], [88, 52], [56, 90]]); g.poly([[24, 50], [88, 50], [88, 40], [24, 40]]);
};
export const pulse = (g) => { heart(g); g.path([[14, 58], [38, 58], [46, 44], [58, 70], [66, 58], [98, 58]], 5, 0); };
export const target = (g) => { g.circle(56, 56, 36); g.circle(56, 56, 27, 0); g.circle(56, 56, 18); g.circle(56, 56, 9, 0); };
export const runRing = (g) => { g.circle(56, 56, 34); g.circle(56, 56, 24, 0); };
export const runner = (g) => {
  g.circle(62, 26, 8);
  g.path([[58, 40], [50, 62]], 9);
  g.path([[50, 62], [68, 74], [66, 92]], 7);
  g.path([[50, 62], [40, 78], [24, 80]], 7);
  g.path([[58, 44], [74, 52], [86, 46]], 6);
  g.path([[58, 44], [42, 44], [34, 56]], 6);
};
export const shoe = (g) => {
  g.poly([[14, 40], [20, 34], [36, 32], [48, 50], [62, 56], [84, 60], [96, 70], [98, 78], [14, 78]]);
  g.rect(12, 74, 100, 88, 7);
  g.rect(12, 72, 100, 75, 0, 0);
  for (const [x, y] of [[50, 49], [58, 54], [66, 57]]) g.line(x, y, x - 5, y + 8, 3, 0);
};
export const tower = (g) => {
  g.path([[56, 40], [36, 92]], 5); g.path([[56, 40], [76, 92]], 5);
  g.path([[44, 72], [68, 72]], 4); g.circle(56, 36, 7);
  g.arc(56, 36, 18, -40, 40, 5); g.arc(56, 36, 18, 140, 220, 5);
  g.arc(56, 36, 30, -40, 40, 5); g.arc(56, 36, 30, 140, 220, 5);
};
export const waves = (g) => {
  g.circle(56, 56, 8);
  g.arc(56, 56, 20, -40, 40, 6); g.arc(56, 56, 20, 140, 220, 6);
  g.arc(56, 56, 34, -40, 40, 6); g.arc(56, 56, 34, 140, 220, 6);
};
export const star = (g) => {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 40 : 17, t = -Math.PI / 2 + i * Math.PI / 5;
    pts.push([56 + r * Math.cos(t), 58 + r * Math.sin(t)]);
  }
  g.poly(pts);
};
export const tag = (g) => { g.poly([[22, 22], [58, 22], [92, 56], [56, 92], [22, 58]]); g.circle(38, 38, 7, 0); };
export const mic = (g) => {
  g.rect(44, 18, 68, 62, 12);
  g.arc(56, 46, 25, 0, 180, 6);
  g.rect(53, 72, 59, 88); g.rect(40, 86, 72, 92, 3);
};
export const sun = (g) => {
  g.circle(56, 56, 15);
  for (let i = 0; i < 8; i++) {
    const t = i * Math.PI / 4;
    g.line(56 + 26 * Math.cos(t), 56 + 26 * Math.sin(t), 56 + 38 * Math.cos(t), 56 + 38 * Math.sin(t), 6);
  }
};
export const grid = (g) => { for (const y of [28, 50, 72]) for (const x of [28, 50, 72]) g.rect(x, y, x + 13, y + 13, 3); };
export const minus = (g) => g.rect(26, 49, 86, 63, 6);
export const close = (g) => { g.line(32, 32, 80, 80, 13); g.line(80, 32, 32, 80, 13); };

// ---- seven-segment clock digits ----
const SEG = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abfgcd" };

// A clean segmented digit filling a w x h box; returns a w*h alpha mask.
export function segDigit(ch, w, h) {
  const s = 8, W = w * s, H = h * s;
  const c = new OffscreenCanvas(W, H), x = c.getContext("2d");
  const t = Math.max(2.0, w * 0.17) * s, m = w * 0.08 * s;
  const L = m, R = W - m, T = m, B = H - m, C = H / 2;
  const bars = {
    a: [L, T, R, T + t], g: [L, C - t / 2, R, C + t / 2], d: [L, B - t, R, B],
    f: [L, T, L + t, C + t / 2], b: [R - t, T, R, C + t / 2],
    e: [L, C - t / 2, L + t, B], c: [R - t, C - t / 2, R, B],
  };
  x.fillStyle = "#fff";
  for (const k of SEG[ch]) {
    const [x0, y0, x1, y1] = bars[k];
    x.beginPath();
    x.roundRect(x0, y0, x1 - x0, y1 - y0, t / 2);
    x.fill();
  }
  return boxDown(alphaOf(c), W, H, s);
}

// ---- mask helpers ----
export function alphaOf(canvas) {
  const d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  const a = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  return a;
}

// Averages f x f blocks: a (W x H) -> (W/f x H/f).
export function boxDown(a, W, H, f) {
  const w = Math.floor(W / f), h = Math.floor(H / f), out = new Uint8Array(w * h), n = f * f;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let yy = 0; yy < f; yy++) {
        const row = (y * f + yy) * W + x * f;
        for (let xx = 0; xx < f; xx++) sum += a[row + xx];
      }
      out[y * w + x] = Math.round(sum / n);
    }
  }
  return out;
}

function maskCanvas(a, W, H) {
  const c = new OffscreenCanvas(W, H);
  const img = new ImageData(W, H);
  for (let i = 0; i < a.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = a[i]; }
  c.getContext("2d").putImageData(img, 0, 0);
  return c;
}

// Scales a glyph's ink to fill `box` = [x0, y0, x1, y1] (pixels, x1/y1 exclusive) in a w x h image,
// keeping proportions and centring it, as redraw.py's fit() does. Returns a w*h mask.
export function fit(glyphAlpha, box, w, h) {
  const S = N * SS;
  let x0 = S, y0 = S, x1 = -1, y1 = -1;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (glyphAlpha[y * S + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) return new Uint8Array(w * h);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const bw = box[2] - box[0], bh = box[3] - box[1];
  const k = Math.min(bw / cw, bh / ch);
  const sw = Math.max(1, Math.round(cw * k)), sh = Math.max(1, Math.round(ch * k));
  const ox = box[0] + Math.floor((bw - sw) / 2), oy = box[1] + Math.floor((bh - sh) / 2);
  const f = 4;
  const c = new OffscreenCanvas(w * f, h * f), x = c.getContext("2d");
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = "high";
  x.drawImage(maskCanvas(glyphAlpha, S, S), x0, y0, cw, ch, ox * f, oy * f, sw * f, sh * f);
  return boxDown(alphaOf(c), w * f, h * f, f);
}

// Rounded rectangle mask [x0, y0, x1, y1] (pixels) in a w x h image.
export function roundedMask(w, h, x0, y0, x1, y1, radius) {
  const s = 8, c = new OffscreenCanvas(w * s, h * s), x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.beginPath();
  x.roundRect(x0 * s, y0 * s, (x1 - x0) * s, (y1 - y0) * s, radius * s);
  x.fill();
  return boxDown(alphaOf(c), w * s, h * s, s);
}

// Left-aligned text mask (for weekday labels), vertically centred, in a w x h image.
export function textMask(str, w, h, px, left) {
  const s = 4, c = new OffscreenCanvas(w * s, h * s), x = c.getContext("2d");
  x.font = `bold ${px * s}px ${FONT}`;
  x.fillStyle = "#fff";
  const m = x.measureText(str);
  const th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  x.fillText(str, left * s + m.actualBoundingBoxLeft, (h * s - th) / 2 + m.actualBoundingBoxAscent);
  return boxDown(alphaOf(c), w * s, h * s, s);
}
