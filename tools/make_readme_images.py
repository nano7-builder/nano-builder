"""Render the README / announcement images from the site's own icon composer and fonts.

usage: python tools/make_readme_images.py [OUTDIR]      (default docs/images)

Needs Playwright with Chromium or Edge. No firmware is loaded and nothing of Apple's is drawn:
the icons come from site/icons (Graphite glyphs CC BY 4.0, Font Awesome Free CC BY 4.0), the text
from site/fonts (SIL OFL), and the wallpapers are gradients and a generated image drawn here.
Screens are mock-ups at the iPod's 240x432 layout, rendered at 2x.
"""
import base64
import functools
import http.server
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "docs" / "images"

SCRIPT = r"""
async () => {
  const { composeIcon, loadGlyphs, ICON_PRESETS } = await import("/js/icons.js");
  const glyphs = await loadGlyphs("/icons/");
  const fonts = await (await fetch("/fonts/fonts.json")).json();
  for (const f of fonts.fonts ?? fonts) {
    const face = new FontFace(`nb-${f.id}`, `url(/fonts/${f.file})`, { weight: "700" });
    document.fonts.add(await face.load());
  }
  const S = 2, W = 240, H = 432;              // iPod screen, drawn at 2x
  const UI = "system-ui, 'Segoe UI', sans-serif";

  const iconCanvas = (key, style) => {
    const px = composeIcon(glyphs, key, style);
    if (!px) throw new Error(`no glyph ${key}`);
    const c = new OffscreenCanvas(112, 112);
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(px), 112, 112), 0, 0);
    return c;
  };
  const gradient = (ctx, stops, x0, y0, x1, y1) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
  };
  // A soft abstract "photo": layered blurred colour blobs over a dark base, seeded so it's repeatable.
  const photo = (seed) => {
    const c = new OffscreenCanvas(W * S, H * S), ctx = c.getContext("2d");
    let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    ctx.fillStyle = gradient(ctx, ["#07122b", "#0c2a3f", "#071a26"], 0, 0, 0, H * S);
    ctx.fillRect(0, 0, W * S, H * S);
    ctx.filter = `blur(${38 * S}px)`;
    for (const col of ["#1fd1a5", "#3a7bff", "#9b5cff", "#16b8d9", "#2ee59d", "#6a4cff"]) {
      ctx.globalAlpha = 0.55 + rnd() * 0.3;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(rnd() * W * S, (0.15 + rnd() * 0.7) * H * S, (40 + rnd() * 70) * S, (25 + rnd() * 60) * S, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.filter = "none"; ctx.globalAlpha = 1;
    return c;
  };

  // One home screen: wallpaper, time, a 2x3 icon grid with labels, page dots. Layout as on the iPod.
  const home = ({ wall, style, keys, font, pages = 3 }) => {
    const c = new OffscreenCanvas(W * S, H * S), ctx = c.getContext("2d");
    ctx.scale(S, S);
    if (wall instanceof OffscreenCanvas) ctx.drawImage(wall, 0, 0, W, H);
    else { ctx.fillStyle = gradient(ctx, wall, 0, 0, W * 0.4, H); ctx.fillRect(0, 0, W, H); }
    const bold = (size) => `700 ${size}px "nb-${font}", ${UI}`;
    ctx.fillStyle = "#fff"; ctx.textAlign = "center";
    ctx.font = bold(16); ctx.fillText("9:41 AM", 119, 19);
    keys.forEach((key, i) => {
      const x = 8 + (i % 2) * 112, y = 30 + Math.floor(i / 2) * 128;
      ctx.drawImage(iconCanvas(key, style), x, y, 112, 112);
      const label = glyphs.cells.get(key)?.label ?? glyphLabels[key] ?? key;
      ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 3;
      ctx.font = bold(16); ctx.fillText(label, x + 56, y + 115);
      ctx.shadowBlur = 0;
    });
    for (let d = 0; d < pages; d++) {
      ctx.fillStyle = d === 0 ? "#fff" : "rgba(255,255,255,0.4)";
      ctx.beginPath(); ctx.arc(120 + (d - (pages - 1) / 2) * 14, 421, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    return c;
  };

  // Lay screens out side by side on a page, rounded, with a shadow and a caption under each.
  const sheet = (screens, captions, bg = "#eef0f3") => {
    const pad = 56, gap = 48, sw = W * S, sh = H * S, capH = 64;
    const c = new OffscreenCanvas(pad * 2 + screens.length * sw + (screens.length - 1) * gap, pad * 2 + sh + capH);
    const ctx = c.getContext("2d");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    screens.forEach((s, i) => {
      const x = pad + i * (sw + gap), y = pad;
      ctx.save();
      ctx.shadowColor = "rgba(20,24,32,0.28)"; ctx.shadowBlur = 36; ctx.shadowOffsetY = 12;
      ctx.beginPath(); ctx.roundRect(x, y, sw, sh, 28); ctx.fillStyle = "#000"; ctx.fill();
      ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, sw, sh, 28); ctx.clip(); ctx.drawImage(s, x, y); ctx.restore();
      ctx.fillStyle = "#3b4048"; ctx.textAlign = "center"; ctx.font = `600 26px ${UI}`;
      ctx.fillText(captions[i], x + sw / 2, y + sh + 46);
    });
    return c;
  };

  const glyphLabels = {};
  const P = ICON_PRESETS;
  const stock = ["music", "videos", "fitness", "podcasts", "photos", "radio"];
  const apps = ["app-calculator", "app-notes", "app-clock", "app-calendar", "app-sudoku", "app-solitaire"];
  for (const k of [...stock, ...apps]) if (!glyphs.cells.has(k)) throw new Error(`missing glyph ${k}`);

  const hero = sheet([
    home({ wall: ["#0f4c5c", "#1b7f79", "#3fb8a1"], style: P.light, keys: stock, font: "inter" }),
    home({ wall: photo(7), style: P.colour, keys: apps, font: "manrope" }),
    home({ wall: ["#24262b", "#17181b"], style: P.graphite, keys: stock, font: "nunito" }),
    home({ wall: ["#2b1055", "#7a2a8c", "#d5487a"], style: P.circle, keys: apps, font: "literata" }),
  ], ["Light · Inter · gradient", "Colour · Manrope · photo", "Graphite · Nunito · solid", "Circle · Literata · gradient"]);

  // Icon grid: one row per style, stock apps then NanoApps apps.
  const custom = { name: "Custom", tile: 80, corner: 0.2, scale: 0.9, rim: 0,
    background: { mode: "gradient", a: "#ffb347", b: "#ff5f6d" }, glyph: { mode: "solid", colour: "#ffffff" } };
  const styles = [["Light", P.light], ["Colour", P.colour], ["Graphite", P.graphite], ["Circle", P.circle], ["Custom", custom]];
  const keys = [...stock.slice(0, 5), ...apps.slice(0, 5)];
  const cell = 112, labelW = 190, pad = 40;
  const grid = new OffscreenCanvas(pad * 2 + labelW + keys.length * cell, pad * 2 + styles.length * cell);
  const g = grid.getContext("2d");
  g.fillStyle = "#2a2e35"; g.fillRect(0, 0, grid.width, grid.height);
  styles.forEach(([name, st], r) => {
    g.fillStyle = "#e8e6e1"; g.font = `600 26px ${UI}`; g.textAlign = "left";
    g.fillText(name, pad, pad + r * cell + 62);
    keys.forEach((k, i) => g.drawImage(iconCanvas(k, st), pad + labelW + i * cell, pad + r * cell));
  });

  const png = async (c) => {
    const b = await c.convertToBlob({ type: "image/png" });
    const bytes = new Uint8Array(await b.arrayBuffer());
    let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  return { "home-screens.png": await png(hero), "icons.png": await png(grid) };
}
"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="msedge")
        except Exception:
            browser = p.chromium.launch()
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{srv.server_address[1]}/index.html")
        images = page.evaluate(SCRIPT)
        browser.close()
    srv.shutdown()
    for name, data in images.items():
        (OUT / name).write_bytes(base64.b64decode(data))
        print(f"wrote {OUT / name}")


if __name__ == "__main__":
    main()
