"""Build the icon glyph sheet the site composes home-screen icons from.

usage: python tools/make_glyph_sheet.py [--fa-zip PATH]

Writes:
  site/icons/glyphs.png    white glyphs on transparent, 8 per row, 256 px cells
  site/icons/glyphs.json   key, label, source and default app colours for each cell, plus provenance
  site/icons/LICENSE-FontAwesome.txt

A cell stands for the 112-unit icon canvas (256 px = 112 units), glyph centred. The composer
(site/js/icons.js) scales cells into whatever tile style is chosen. A replacement sheet only has to
keep the same grid and order.

Glyph sources:
  - "graphite": original drawings for this project (the Graphite set), defined below.
    CC BY 4.0 (the nano-builder authors); see site/icons/README.md and LICENSE-Graphite.txt.
  - "fontawesome": Font Awesome Free 7.2.0 Solid, the same glyph each NanoApps app names in its
    Info.plist (HBIconGlyph). Icons CC BY 4.0, font SIL OFL 1.1 (Fonticons, Inc.).
The Font Awesome zip is downloaded (pinned version and SHA-256) unless --fa-zip is given.
"""
import argparse
import hashlib
import io
import json
import math
import subprocess
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "icons"
FA_VERSION = "7.2.0"
FA_URL = f"https://github.com/FortAwesome/Font-Awesome/releases/download/{FA_VERSION}/fontawesome-free-{FA_VERSION}-desktop.zip"
FA_SHA256 = "5717251cdd7b3f3df989f9fada0ca65b6609045c04a0c1bd78fb27acb3bf84cb"
FA_ROOT = f"fontawesome-free-{FA_VERSION}-desktop/"

N = 112          # icon canvas units
SS = 8           # supersampling for drawn glyphs
CELL = 256       # sheet cell size in px (= N units)
COLS = 8
FA_UNITS = 52    # longest side of a Font Awesome glyph, in icon units (Graphite glyphs are ~48-58)


# ---- the Graphite glyphs (the project's original 2026-11 icon set, unchanged) ----
def sc(v):
    return v * SS


class G:
    """Glyph mask in 112-unit coordinates. value 255 = ink, 0 = cut out."""

    def __init__(self):
        self.im = Image.new("L", (N * SS, N * SS), 0)
        self.d = ImageDraw.Draw(self.im)

    def rect(self, x0, y0, x1, y1, r=0, v=255):
        box = [sc(x0), sc(y0), sc(x1), sc(y1)]
        if r:
            self.d.rounded_rectangle(box, sc(r), fill=v)
        else:
            self.d.rectangle(box, fill=v)

    def circle(self, x, y, r, v=255):
        self.d.ellipse([sc(x - r), sc(y - r), sc(x + r), sc(y + r)], fill=v)

    def ellipse(self, x0, y0, x1, y1, v=255):
        self.d.ellipse([sc(x0), sc(y0), sc(x1), sc(y1)], fill=v)

    def poly(self, pts, v=255):
        self.d.polygon([(sc(x), sc(y)) for x, y in pts], fill=v)

    def line(self, x0, y0, x1, y1, w=5, v=255):
        self.d.line([sc(x0), sc(y0), sc(x1), sc(y1)], fill=v, width=round(sc(w)))
        self.circle(x0, y0, w / 2, v)
        self.circle(x1, y1, w / 2, v)

    def arc(self, x, y, r, a0, a1, w=5, v=255):
        self.d.arc([sc(x - r), sc(y - r), sc(x + r), sc(y + r)], a0, a1, fill=v, width=round(sc(w)))
        for a in (a0, a1):
            t = math.radians(a)
            rr = r - w / 2
            self.circle(x + rr * math.cos(t), y + rr * math.sin(t), w / 2, v)


def music(g):
    g.circle(41, 73, 9.5); g.circle(71, 71, 9.5)
    g.rect(45.5, 34, 50.5, 73); g.rect(75.5, 32, 80.5, 71)
    g.poly([(45.5, 34), (80.5, 32), (80.5, 43), (45.5, 45)])


def videos(g):
    g.rect(29, 37, 83, 75, r=9)
    g.poly([(49, 45), (49, 67), (68, 56)], v=0)


def fitness(g):
    g.circle(44.5, 47, 13.5); g.circle(67.5, 47, 13.5)
    g.poly([(32.2, 53), (79.8, 53), (56, 80)])
    g.poly([(33, 52), (79, 52), (79, 44), (33, 44)])
    pts = [(25, 56), (43, 56), (49, 44), (58, 68), (64, 56), (87, 56)]
    for a, b in zip(pts, pts[1:]):
        g.line(a[0], a[1], b[0], b[1], w=4, v=0)


def podcasts(g):
    g.circle(56, 50, 7.5)
    g.arc(56, 50, 17, 150, 390, w=5); g.arc(56, 50, 27, 150, 390, w=5)
    g.rect(52.5, 60, 59.5, 83, r=3.5)


def photos(g):
    g.rect(29, 35, 83, 77, r=8)
    g.circle(70, 46, 5, v=0)
    g.poly([(34, 72), (50, 49), (61, 64), (66, 58), (78, 72)], v=0)


def radio(g):
    g.line(40, 42, 69, 28, w=4.5)
    g.rect(28, 41, 84, 80, r=9)
    g.circle(66, 60.5, 12, v=0); g.circle(66, 60.5, 4.5)
    for y in (51, 60.5, 70):
        g.line(37, y, 49, y, w=4, v=0)


def clock(g):
    g.circle(56, 56, 29)
    g.line(56, 56, 56, 38, w=5, v=0); g.line(56, 56, 69, 63, w=5, v=0)


def settings(g):
    cx, cy, pts = 56, 56, []
    for i in range(8):
        c = i * 2 * math.pi / 8
        for off, r in ((-0.27, 22), (-0.17, 29), (0.17, 29), (0.27, 22)):
            pts.append((cx + r * math.cos(c + off), cy + r * math.sin(c + off)))
    g.poly(pts); g.circle(cx, cy, 22); g.circle(cx, cy, 10, v=0)


def blocks(g):
    top, right, bottom, low, left, lefttop, mid = (56, 29), (80, 42.5), (80, 69.5), (56, 83), (32, 69.5), (32, 42.5), (56, 56)
    g.poly([top, right, mid, lefttop], v=255)
    g.poly([lefttop, mid, low, left], v=185)
    g.poly([mid, right, bottom, low], v=120)


def calculator(g):
    g.rect(29, 37, 51, 42, r=2.5); g.rect(37.5, 28.5, 42.5, 50.5, r=2.5)
    g.rect(61, 37, 83, 42, r=2.5)
    g.line(32, 65, 48, 81, w=5); g.line(48, 65, 32, 81, w=5)
    g.rect(61, 65, 83, 70, r=2.5); g.rect(61, 76, 83, 81, r=2.5)


def calendar(g):
    g.rect(30, 33, 82, 81, r=9)
    g.rect(30, 44, 82, 48.5, v=0)
    g.rect(40, 27, 45, 38, r=2.5, v=255); g.rect(67, 27, 72, 38, r=2.5, v=255)
    for y in (57, 69):
        for x in (42, 56, 70):
            g.circle(x, y, 3.8, v=0)


def files(g):
    g.rect(28, 35, 58, 56, r=6); g.rect(28, 42, 84, 79, r=7)
    g.rect(33, 48.5, 79, 52, r=1.7, v=0)


def golf(g):
    g.ellipse(35, 73, 77, 83, v=190)
    g.rect(53.5, 28, 58, 79, r=2.2)
    g.poly([(58, 29), (81, 39), (58, 49)])
    g.circle(40, 70, 6.5)


def level(g):
    g.rect(25, 41, 87, 71, r=15); g.rect(30, 46, 82, 66, r=10, v=0)
    g.circle(56, 56, 7.5)
    g.rect(42.5, 46, 45.5, 66); g.rect(66.5, 46, 69.5, 66)


def minesweeper(g):
    cx, cy = 56, 56
    for i in range(8):
        t = i * math.pi / 4
        g.line(cx, cy, cx + 28 * math.cos(t), cy + 28 * math.sin(t), w=5.5)
    g.circle(cx, cy, 20); g.circle(49, 49, 5, v=0)


def notes(g):
    g.rect(32, 28, 80, 84, r=9)
    for y, x1 in ((43, 70), (56, 70), (69, 58)):
        g.line(42, y, x1, y, w=4.5, v=0)


def paint(g):
    g.ellipse(27, 32, 85, 80)
    g.circle(70, 66, 8.5, v=0)
    for x, y in ((41, 51), (54, 43), (68, 47), (44, 65)):
        g.circle(x, y, 4.8, v=0)


def pong(g):
    g.rect(29, 34, 36, 62, r=3.5); g.rect(76, 50, 83, 78, r=3.5)
    for y in range(30, 82, 12):
        g.rect(54.8, y, 57.2, y + 6, v=120)
    g.circle(58, 49, 6.5)


def screenshot(g):
    a, b, l, w = 30, 82, 15, 5
    for (x, y, dx, dy) in ((a, a, 1, 1), (b, a, -1, 1), (a, b, 1, -1), (b, b, -1, -1)):
        g.line(x, y, x + dx * l, y, w=w); g.line(x, y, x, y + dy * l, w=w)
    g.circle(56, 56, 10)


def tetris(g):
    s, gap = 12.5, 2
    p = s + gap

    def cell(cx, cy, v=255):
        x, y = 27 + cx * p, 27 + cy * p
        g.rect(x, y, x + s, y + s, r=3, v=v)
    for c in ((1, 0), (2, 0), (3, 0), (2, 1)):
        cell(*c)
    for c in ((0, 2), (0, 3), (1, 3), (2, 3), (3, 3), (3, 2)):
        cell(*c, v=165)


def audiobooks(g):
    g.poly([(30, 34), (54, 40), (54, 80), (30, 74)]); g.poly([(82, 34), (58, 40), (58, 80), (82, 74)])


def itunesu(g):
    g.poly([(56, 32), (88, 47), (56, 62), (24, 47)])
    g.poly([(38, 58), (56, 67), (74, 58), (74, 72), (56, 81), (38, 72)])
    g.rect(84, 47, 88, 68, r=2)


def voicememos(g):
    g.rect(46, 28, 66, 62, r=10); g.arc(56, 50, 20, 0, 180, w=5)
    g.rect(53.5, 70, 58.5, 82); g.rect(44, 80, 68, 85, r=2.5)


def airpods(g):
    """A single AirPods Pro bud, tilted a little: rounded head, ear tip, stem with its sensor slot."""
    bud = G()
    bud.ellipse(36, 26, 72, 58)                    # head
    bud.ellipse(60, 29, 83, 53, v=0)               # a thin gap around the ear tip
    bud.ellipse(63, 32, 80, 50)                    # ear tip
    bud.rect(40, 46, 54, 88, r=7)                  # stem
    bud.rect(45.2, 70, 48.8, 82, r=1.8, v=0)       # sensor slot
    g.im.paste(255, (0, 0), bud.im.rotate(-12, center=(sc(56), sc(56)), resample=Image.BICUBIC))


# ---- glyphs added for apps whose Font Awesome glyph was a blank shape or shared with another app ----
def card(g, cx, cy, w, h, angle, v, r=5, cut=None, pivot=None):
    """A rounded rectangle rotated `angle` degrees (clockwise) about `pivot` (default its centre)."""
    tmp = G()
    tmp.rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, r=r)
    if cut:
        cut(tmp)
    px, py = pivot or (cx, cy)
    mask = tmp.im.rotate(-angle, center=(sc(px), sc(py)), resample=Image.BICUBIC)
    g.im.paste(v, (0, 0), mask)


def connect4(g):
    g.rect(26, 34, 86, 80, r=8)
    for y in (45, 57, 69):
        for x in (36.5, 49.5, 62.5, 75.5):
            g.circle(x, y, 4.6, v=0)
    for x, y in ((36.5, 69), (49.5, 69), (62.5, 69), (49.5, 57), (62.5, 45)):
        g.circle(x, y, 4.6, v=150)
    g.rect(29, 80, 34, 86, r=2); g.rect(78, 80, 83, 86, r=2)


def tiltball(g):
    g.circle(56, 56, 30); g.circle(56, 56, 25, v=0)
    g.circle(45, 46, 7); g.circle(45, 46, 3.5, v=0)
    g.circle(64, 64, 9)


def crosswords(g):
    g.rect(28, 28, 84, 84, r=7)
    for t in (42, 56, 70):
        g.rect(t - 1.2, 30, t + 1.2, 82, v=0); g.rect(30, t - 1.2, 82, t + 1.2, v=0)
    for cx, cy in ((1, 0), (3, 1), (0, 2), (2, 3)):
        g.rect(29 + cx * 14 + 1.5, 29 + cy * 14 + 1.5, 29 + cx * 14 + 11.5, 29 + cy * 14 + 11.5, r=1.5, v=0)


def g2048(g):
    s, gap, x0 = 25, 5, 28.5
    for (cx, cy), v in (((0, 0), 255), ((1, 0), 190), ((0, 1), 140), ((1, 1), 255)):
        g.rect(x0 + cx * (s + gap), x0 + cy * (s + gap), x0 + cx * (s + gap) + s, x0 + cy * (s + gap) + s, r=5, v=v)
    g.line(35.5, 37, 40.5, 34.5, w=3.4, v=0); g.line(40.5, 34.5, 45.5, 37.5, w=3.4, v=0)
    g.line(45.5, 37.5, 36, 47.5, w=3.4, v=0); g.line(36, 47.5, 46, 47.5, w=3.4, v=0)


def mahjong(g):
    g.rect(40, 26, 80, 76, r=6, v=140)
    g.rect(30, 34, 70, 86, r=6)
    for x, y in ((40, 46), (50, 60), (60, 74)):
        g.circle(x, y, 4.6, v=0)


def sudoku(g):
    g.rect(28, 28, 84, 84, r=7); g.rect(32.5, 32.5, 79.5, 79.5, r=3.5, v=0)
    for t in (46.7, 65.3):
        g.rect(t - 1.5, 32, t + 1.5, 80); g.rect(32, t - 1.5, 80, t + 1.5)
    for x, y in ((56, 37.6), (37.6, 74.4), (74.4, 56), (56, 56)):
        g.rect(x - 4, y - 4, x + 4, y + 4, r=1.6)


def remote(g):
    g.rect(40, 24, 72, 88, r=13)
    g.circle(56, 45, 10.5, v=0); g.circle(56, 45, 4.5)
    g.poly([(48, 64), (48, 76), (57, 70)], v=0)
    g.rect(60, 64, 62.8, 76, v=0); g.rect(65.2, 64, 68, 76, v=0)


def freecell(g):
    pivot = (56, 92)
    card(g, 56, 56, 32, 44, -20, 150, pivot=pivot)
    card(g, 56, 56, 32, 44, 20, 150, pivot=pivot)
    card(g, 56, 56, 32, 44, 0, 255, pivot=pivot,
         cut=lambda t: t.poly([(56, 44), (65, 56), (56, 68), (47, 56)], v=0))


def opengl(g):
    a, b, d = (31, 42), (65, 76), (16, -13)
    front = [(a[0], a[1]), (b[0], a[1]), (b[0], b[1]), (a[0], b[1])]
    back = [(x + d[0], y + d[1]) for x, y in front]
    for i in range(4):
        g.line(*back[i], *back[(i + 1) % 4], w=3.6, v=150)
        g.line(*front[i], *back[i], w=3.6, v=150)
    for i in range(4):
        g.line(*front[i], *front[(i + 1) % 4], w=4.6)


def dictionary(g):
    g.rect(32, 28, 80, 84, r=7)
    g.rect(38, 28, 41, 84, v=0)                                # spine
    g.line(51, 71, 59.5, 42, w=4.6, v=0); g.line(59.5, 42, 68, 71, w=4.6, v=0)   # the letter A
    g.line(54, 62, 65, 62, w=4, v=0)


def simonsays(g):
    g.circle(56, 56, 30)
    for (x0, y0, x1, y1), v in (((26, 26, 56, 56), 255), ((56, 26, 86, 56), 200), ((26, 56, 56, 86), 150), ((56, 56, 86, 86), 110)):
        mask = G(); mask.circle(56, 56, 30)                     # each quadrant, clipped to the disc
        tmp = G(); tmp.rect(x0, y0, x1, y1)
        g.im.paste(v, (0, 0), ImageChops.multiply(tmp.im, mask.im))
    g.rect(53.8, 24, 58.2, 88, v=0); g.rect(24, 53.8, 88, 58.2, v=0)
    g.circle(56, 56, 9.5, v=0)


def tictactoe(g):
    for t in (46.5, 65.5):
        g.line(t, 29, t, 83, w=4); g.line(29, t, 83, t, w=4)
    g.line(32, 32, 41.5, 41.5, w=4.4); g.line(41.5, 32, 32, 41.5, w=4.4)       # X top-left
    g.circle(56, 56, 6.4); g.circle(56, 56, 2.8, v=0)                         # O centre
    g.line(70.5, 70.5, 80, 80, w=4.4); g.line(80, 70.5, 70.5, 80, w=4.4)       # X bottom-right


def wordle(g):
    s, gap = 10.6, 2.2
    x0 = 56 - (5 * s + 4 * gap) / 2
    rows = ((255, 150, 255, 110, 255), (150, 255, 110, 255, 255), (110, 255, 150, 255, 110), (255, 255, 255, 255, 255))
    y0 = 56 - (len(rows) * s + (len(rows) - 1) * gap) / 2
    for r, shades in enumerate(rows):
        for c, v in enumerate(shades):
            x, y = x0 + c * (s + gap), y0 + r * (s + gap)
            g.rect(x, y, x + s, y + s, r=2, v=v)


def alarmclock(g):
    """NanoApps' Clock, so it doesn't look like the stock Clock on the same home screen."""
    for x in (36, 76):
        g.circle(x, 35, 8.5)                                     # bells
    g.line(42, 79, 37, 85, w=5); g.line(70, 79, 75, 85, w=5)     # legs
    g.circle(56, 59, 28, v=0)                                    # a gap between the bells and the body
    g.circle(56, 59, 24.5)                                       # body
    g.line(56, 59, 56, 44, w=4.5, v=0); g.line(56, 59, 66, 65, w=4.5, v=0)


def entrain(g):
    pts = [(24 + i, 56 - 14 * math.sin((i / 64) * 4 * math.pi)) for i in range(0, 65, 2)]
    for a, b in zip(pts, pts[1:]):
        g.line(a[0], a[1], b[0], b[1], w=5.5)


def centred(mask):
    """Shift a glyph so the midpoint of its outline centre and visual-weight centre sits at the canvas centre
    (as make_icons.py did)."""
    small = mask.resize((N, N), Image.BOX)
    box = small.point(lambda v: 255 if v > 40 else 0).getbbox()
    data = small.getdata()
    total = sum(data) or 1
    mx = sum((i % N + 0.5) * v for i, v in enumerate(data)) / total
    my = sum((i // N + 0.5) * v for i, v in enumerate(data)) / total
    cx = ((box[0] + box[2]) / 2 + mx) / 2
    cy = ((box[1] + box[3]) / 2 + my) / 2
    return ImageChops.offset(mask, round((N / 2 - cx) * mask.width / N), round((N / 2 - cy) * mask.width / N))


def graphite_cell(draw):
    g = G()
    draw(g)
    return centred(g.im).resize((CELL, CELL), Image.LANCZOS)


def fa_cell(font, meta, name):
    ch = chr(int(meta[name]["unicode"], 16))
    big = 1024
    im = Image.new("L", (big * 2, big * 2), 0)
    ImageDraw.Draw(im).text((big // 2, big // 2), ch, font=font, fill=255)
    im = im.crop(im.getbbox())
    k = FA_UNITS * SS / max(im.size)
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    canvas = Image.new("L", (N * SS, N * SS), 0)
    canvas.paste(im, ((N * SS - im.width) // 2, (N * SS - im.height) // 2))
    return centred(canvas).resize((CELL, CELL), Image.LANCZOS)


def mix(hex_a, hex_b, t):
    a = [int(hex_a[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(hex_b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(a[i] + (b[i] - a[i]) * t):02x}" for i in range(3))


# Stock home-screen slots: key (as in site/js/art.js), label, glyph, app colours (tile top, bottom)
STOCK = [
    ("music", "Music", music, "#ff5e7e", "#e0224e"),
    ("videos", "Videos", videos, "#4da3ff", "#1d5fe0"),
    ("fitness", "Fitness", fitness, "#5be08b", "#17a85a"),
    ("podcasts", "Podcasts", podcasts, "#c77bf2", "#8733d1"),
    ("photos", "Photos", photos, "#ffc24d", "#f58a1f"),
    ("radio", "Radio", radio, "#ff8a5c", "#e8501f"),
    ("clock", "Clock", clock, "#4b5160", "#1f222b"),
    ("settings", "Settings", settings, "#8e96a6", "#565d6d"),
    ("audiobooks", "Audiobooks", audiobooks, "#ffa94d", "#e8711c"),
    ("itunesu", "iTunes U", itunesu, "#b5835a", "#7a4a2c"),
    ("voicememos", "Voice Memos", voicememos, "#5aa9ff", "#1f6fe0"),
]
# NanoApps apps with a Graphite drawing; every other app uses its Font Awesome glyph.
GRAPHITE_APPS = {"airpods": airpods, "blocks": blocks, "calculator": calculator, "calendar": calendar,
                 "clock": alarmclock, "files": files, "golf": golf, "level": level, "minesweeper": minesweeper,
                 "notes": notes, "paint": paint, "pong": pong, "screenshot": screenshot, "tetris": tetris,
                 # drawn for apps whose Font Awesome glyph was a blank shape or shared with another app
                 "connect4": connect4, "tiltball": tiltball, "crosswords": crosswords, "g2048": g2048,
                 "mahjong": mahjong, "sudoku": sudoku, "remote": remote, "freecell": freecell, "opengl": opengl,
                 # drawn to match the Graphite set where the Font Awesome glyph clashed or said little
                 "dictionary": dictionary, "simonsays": simonsays, "tictactoe": tictactoe, "wordle": wordle,
                 "entrain": entrain}
# HBIconGlyph / HBIconColor from each app's Info.plist (NanoApps release d6e33490, n7airpods v0.1.0 for AirPods)
APPS = {
    "airpods": ("headphones", "#646469"), "books": ("book", "#38c8f5"), "calculator": ("calculator", "#0da5f5"),
    "calendar": ("calendar-days", "#33c059"), "clock": ("clock", "#69809d"), "contacts": ("address-book", "#2980b9"),
    "countdown": ("hourglass-half", "#8e44ad"), "dictionary": ("book-open", "#c468ee"), "elements": ("atom", "#e65d53"),
    "entrain": ("wave-square", "#8b5cf6"), "files": ("folder-open", "#38c8f5"), "ios": ("mobile-screen-button", "#1f7ae0"),
    "level": ("ruler-horizontal", "#0da5f5"), "notes": ("note-sticky", "#f2bc02"), "paint": ("paintbrush", "#c468ee"),
    "passwords": ("key", "#38c8f5"), "reminders": ("list-check", "#69809d"), "remote": ("music", "#8e44ad"),
    "screenshot": ("camera", "#2980b9"), "sensors": ("compass", "#c0392b"), "wallet": ("wallet", "#f2bc02"),
    "blocks": ("cube", "#5fa034"), "breakout": ("cubes-stacked", "#e65d53"), "chess": ("chess-knight", "#a05434"),
    "connect4": ("circle", "#e69934"), "crosswords": ("table-cells", "#f2bc02"), "freecell": ("diamond", "#e65d53"),
    "g2048": ("table-cells", "#0da5f5"), "golf": ("golf-ball-tee", "#33c059"), "headsup": ("lightbulb", "#a05434"),
    "holdem": ("coins", "#69809d"), "mahjong": ("border-all", "#e69934"), "match3": ("gem", "#2980b9"),
    "minesweeper": ("bomb", "#c0392b"), "pong": ("table-tennis-paddle-ball", "#33c059"),
    "quiz": ("circle-question", "#a05434"), "rhythm": ("drum", "#e69934"), "simonsays": ("clone", "#f2bc02"),
    "snake": ("worm", "#38c8f5"), "solitaire": ("clover", "#e65d53"), "sudoku": ("border-all", "#a05434"),
    "tetris": ("shapes", "#69809d"), "tictactoe": ("hashtag", "#e69934"), "tiltball": ("circle", "#2980b9"),
    "tower": ("layer-group", "#8e44ad"), "wordle": ("font", "#e65d53"), "opengl": ("cube", "#f2bc02"),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fa-zip")
    a = ap.parse_args()
    if a.fa_zip:
        fa = Path(a.fa_zip).read_bytes()
    else:
        r = subprocess.run(["curl", "-fsSL", FA_URL], capture_output=True)
        if r.returncode:
            sys.exit("couldn't download Font Awesome: " + r.stderr.decode(errors="replace"))
        fa = r.stdout
    if hashlib.sha256(fa).hexdigest() != FA_SHA256:
        sys.exit("Font Awesome zip doesn't match the pinned SHA-256")
    z = zipfile.ZipFile(io.BytesIO(fa))
    meta = json.loads(z.read(FA_ROOT + "metadata/icons.json"))
    font = ImageFont.truetype(io.BytesIO(z.read(FA_ROOT + "otfs/Font Awesome 7 Free-Solid-900.otf")), 1024)

    names = {x["id"]: x["name"] for x in json.loads((ROOT / "site/nanoapps/apps.json").read_text(encoding="utf-8"))["apps"]}
    entries, cells = [], []
    for key, label, draw, c1, c2 in STOCK:
        entries.append({"key": key, "label": label, "source": "graphite", "ref": draw.__name__, "colours": [c1, c2]})
        cells.append(graphite_cell(draw))
    for app, (fa_name, colour) in APPS.items():
        colours = [mix(colour, "#ffffff", 0.15), mix(colour, "#000000", 0.18)]
        if app in GRAPHITE_APPS:
            draw = GRAPHITE_APPS[app]
            entries.append({"key": f"app-{app}", "label": names.get(app, app), "source": "graphite", "ref": draw.__name__, "colours": colours})
            cells.append(graphite_cell(draw))
        else:
            if fa_name not in meta or "solid" not in meta[fa_name].get("free", []):
                sys.exit(f"{app}: '{fa_name}' isn't a free solid Font Awesome icon")
            entries.append({"key": f"app-{app}", "label": names.get(app, app), "source": "fontawesome", "ref": fa_name, "colours": colours})
            cells.append(fa_cell(font, meta, fa_name))

    rows = math.ceil(len(cells) / COLS)
    sheet = Image.new("RGBA", (COLS * CELL, rows * CELL), (255, 255, 255, 0))
    white = Image.new("RGBA", (CELL, CELL), (255, 255, 255, 255))
    for i, m in enumerate(cells):
        sheet.paste(white, ((i % COLS) * CELL, (i // COLS) * CELL), m)
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / "glyphs.png", optimize=True)
    (OUT / "LICENSE-FontAwesome.txt").write_bytes(z.read(FA_ROOT + "LICENSE.txt"))
    (OUT / "glyphs.json").write_text(json.dumps({
        "format": "nano-builder-glyphs", "version": 1,
        "cell": CELL, "cols": COLS, "units": N,
        "note": "Each cell stands for the 112-unit icon canvas; white = glyph. Keep the grid and order to make your own sheet.",
        "sources": {
            "graphite": "Original Graphite drawings by the nano-builder authors, CC BY 4.0. See README.md and LICENSE-Graphite.txt.",
            "fontawesome": f"Font Awesome Free {FA_VERSION} Solid (Fonticons, Inc.): icons CC BY 4.0, font SIL OFL 1.1. See LICENSE-FontAwesome.txt.",
        },
        "fontawesome_zip_sha256": FA_SHA256,
        "glyphs": entries,
    }, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT / 'glyphs.png'} ({len(cells)} glyphs, {COLS}x{rows} cells of {CELL}px)")


if __name__ == "__main__":
    main()
