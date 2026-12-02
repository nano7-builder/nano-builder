"""Independently check a themed IPSW against the original it was built from.

usage: python tools/verify_build.py ORIGINAL.ipsw BUILT.ipsw [--sheet OUT.png]

Passes only if:
  - the zip holds the same files, Firmware.MSE first (a 2012 model won't restore a stored IPSW with the
    bootloader first) and the rest in the original order, and every file except Firmware.MSE is identical,
    apart from manifest.plist's UpdaterFamilyID (which nano 7G model the file is for)
  - Firmware.MSE has the same size, and every changed byte is inside some image's pixel data
    in the artwork database, or inside /Resources/Fonts/HelveticaBold.ttf (headers, tables, the
    FAT disk and all other sections are untouched)
  - if the font changed: it's still a TrueType font of the same size, it keeps Helvetica Bold's
    name table (how the firmware finds its UI font) and maps every character Helvetica Bold did
  - the built file's zip CRCs are valid
With --sheet, also writes a before/after contact sheet of up to 120 changed images (it contains
Apple artwork: keep it out of the repo). Doesn't use any of the website's code.
"""
import argparse
import bisect
import plistlib
import struct
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import inspect_ipsw as t  # noqa: E402


FONT_PATH = "/Resources/Fonts/HelveticaBold.ttf"
FONT = object()  # marks the font's byte ranges


def sfnt_tables(data):
    version, n = struct.unpack_from(">IH", data, 0)
    if version not in (0x00010000, 0x74727565):
        raise ValueError("not a TrueType font")
    tables = {}
    for i in range(n):
        tag, _, off, length = struct.unpack_from(">4sIII", data, 12 + i * 16)
        if off + length > len(data):
            raise ValueError(f"table {tag!r} runs past the end")
        tables[tag.decode("latin-1")] = data[off:off + length]
    return tables


def unicode_chars(cmap):
    """Code points mapped to a non-zero glyph by the font's Unicode format 4/12 subtable."""
    n = struct.unpack_from(">H", cmap, 2)[0]
    subs = []
    for i in range(n):
        pid, eid, off = struct.unpack_from(">HHI", cmap, 4 + i * 8)
        if pid == 0 or (pid == 3 and eid in (1, 10)):
            subs.append((struct.unpack_from(">H", cmap, off)[0], off))
    fmt, off = next((s for s in subs if s[0] == 12), None) or next(s for s in subs if s[0] == 4)
    chars = set()
    if fmt == 12:
        for g in range(struct.unpack_from(">I", cmap, off + 12)[0]):
            start, end, gid = struct.unpack_from(">III", cmap, off + 16 + g * 12)
            chars.update(c for c in range(start, end + 1) if gid + c - start)
        return chars
    seg = struct.unpack_from(">H", cmap, off + 6)[0] // 2
    ends, starts = off + 14, off + 16 + seg * 2
    deltas, ranges = starts + seg * 2, starts + seg * 4
    for s in range(seg):
        end, start = struct.unpack_from(">H", cmap, ends + s * 2)[0], struct.unpack_from(">H", cmap, starts + s * 2)[0]
        delta, ro = struct.unpack_from(">H", cmap, deltas + s * 2)[0], struct.unpack_from(">H", cmap, ranges + s * 2)[0]
        for c in range(start, min(end, 0xFFFE) + 1):
            if ro:
                g = struct.unpack_from(">H", cmap, ranges + s * 2 + ro + (c - start) * 2)[0]
                g = (g + delta) & 0xFFFF if g else 0
            else:
                g = (c + delta) & 0xFFFF
            if g:
                chars.add(c)
    return chars


def check_font(orig, built):
    try:
        to, tb = sfnt_tables(orig), sfnt_tables(built)
    except (ValueError, struct.error) as e:
        return [f"the new font can't be read: {e}"]
    problems = []
    for tag in ("head", "hhea", "hmtx", "maxp", "loca", "glyf", "cmap", "name", "post"):
        if tag not in tb:
            problems.append(f"the new font has no {tag} table")
    if problems:
        return problems
    if tb["name"] != to["name"]:
        problems.append("the new font doesn't carry Helvetica Bold's name table")
    missing = unicode_chars(to["cmap"]) - unicode_chars(tb["cmap"])
    if missing:
        problems.append(f"the new font lacks {len(missing)} characters Helvetica Bold had")
    return problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("original")
    ap.add_argument("built")
    ap.add_argument("--sheet")
    a = ap.parse_args()
    problems = []

    with zipfile.ZipFile(a.original) as zo, zipfile.ZipFile(a.built) as zb:
        bad = zb.testzip()
        if bad:
            problems.append(f"CRC error in {bad}")
        names_o = [i.filename for i in zo.infolist()]
        names_b = [i.filename for i in zb.infolist()]
        names_o = [n for n in names_o if n == "Firmware.MSE"] + [n for n in names_o if n != "Firmware.MSE"]
        if names_o != names_b:
            problems.append(f"file list differs: {names_o} vs {names_b}")
        for n in names_o:
            if n == "Firmware.MSE" or n not in names_b or zo.read(n) == zb.read(n):
                continue
            if n == "manifest.plist":
                # Allowed: marking the file for the other nano 7G model (UpdaterFamilyID 37 = 2012, 39 = 2015).
                po, pb = plistlib.loads(zo.read(n)), plistlib.loads(zb.read(n))
                fo, fb = po.get("FirmwarePayload", {}), pb.get("FirmwarePayload", {})
                rest_same = ({k: v for k, v in fo.items() if k != "UpdaterFamilyID"} ==
                             {k: v for k, v in fb.items() if k != "UpdaterFamilyID"}) and po.keys() == pb.keys()
                if rest_same and fb.get("UpdaterFamilyID") in (37, 39):
                    print(f"manifest.plist: UpdaterFamilyID {fo.get('UpdaterFamilyID')} -> {fb.get('UpdaterFamilyID')} "
                          f"({ {37: '2012', 39: '2015'}[fb['UpdaterFamilyID']] } model); nothing else changed")
                    continue
            problems.append(f"{n} changed")
        mse_o = zo.read("Firmware.MSE")
        mse_b = zb.read("Firmware.MSE")

    if len(mse_o) != len(mse_b):
        sys.exit(f"FAIL: Firmware.MSE size changed ({len(mse_o)} -> {len(mse_b)})")

    # Map each image's pixel data to its byte ranges in Firmware.MSE.
    rsrc = next(s for s in t.sections(mse_o) if s["name"] == "rsrc")
    fat = t.Fat16(mse_o, rsrc["data"])
    node = next(x for x in fat.walk() if x[0] == t.DB_PATH)
    cluster, size = node[2], node[3]
    chain = []
    c = cluster
    while 2 <= c < 0xFFF8:
        chain.append(c)
        c = struct.unpack_from("<H", mse_o, fat.fat + c * 2)[0]
    db_o = fat.read(cluster, size)
    ranges = []  # (mse_start, mse_end, image)
    images = [im for im in t.images(db_o) if not im["empty"]]
    for im in images:
        pos = 0
        while pos < im["size"]:
            dbo = im["data"] + pos
            within = dbo % fat.cs
            n = min(fat.cs - within, im["size"] - pos)
            start = fat.data + (chain[dbo // fat.cs] - 2) * fat.cs + within
            ranges.append((start, start + n, im))
            pos += n
    # The UI font file, which a build may replace (same size, same clusters).
    font_node = next((x for x in fat.walk() if x[0] == FONT_PATH), None)
    if font_node:
        fchain = []
        c = font_node[2]
        while 2 <= c < 0xFFF8:
            fchain.append(c)
            c = struct.unpack_from("<H", mse_o, fat.fat + c * 2)[0]
        for k in range(0, font_node[3], fat.cs):
            start = fat.data + (fchain[k // fat.cs] - 2) * fat.cs
            ranges.append((start, start + min(fat.cs, font_node[3] - k), FONT))
    ranges.sort(key=lambda r: r[0])
    starts = [r[0] for r in ranges]

    changed = outside = font_changed = 0
    changed_images = {}
    first_outside = None
    # Compare in large blocks; only inspect bytes inside blocks that differ.
    block = 1 << 20
    for b0 in range(0, len(mse_o), block):
        if mse_o[b0:b0 + block] == mse_b[b0:b0 + block]:
            continue
        for i in range(b0, min(b0 + block, len(mse_o))):
            if mse_o[i] == mse_b[i]:
                continue
            changed += 1
            k = bisect.bisect_right(starts, i) - 1
            if k >= 0 and ranges[k][0] <= i < ranges[k][1]:
                im = ranges[k][2]
                if im is FONT:
                    font_changed += 1
                else:
                    changed_images[im["id"]] = im
            else:
                outside += 1
                if first_outside is None:
                    first_outside = i
    if outside:
        problems.append(f"{outside} bytes changed outside image pixel data (first at 0x{first_outside:x})")

    # The database read back from the built disk must parse identically apart from pixel data.
    fat_b = t.Fat16(mse_b, rsrc["data"])
    node_b = next(x for x in fat_b.walk() if x[0] == t.DB_PATH)
    if node_b[2:] != node[2:]:
        problems.append("the database's directory entry changed")
    db_b = fat_b.read(node_b[2], node_b[3])
    for x, y in zip(t.images(db_o), t.images(db_b)):
        if {k: v for k, v in x.items()} != {k: v for k, v in y.items()}:
            problems.append(f"image {x['id']}'s header changed")
            break

    if font_changed:
        node_fb = next((x for x in fat_b.walk() if x[0] == FONT_PATH), None)
        if not node_fb or node_fb[2:] != font_node[2:]:
            problems.append("the font's directory entry changed")
        else:
            font_o = fat.read(font_node[2], font_node[3])
            font_b = fat_b.read(node_fb[2], node_fb[3])
            problems += check_font(font_o, font_b)
            print(f"{FONT_PATH}: {font_changed:,} bytes changed; TrueType, Helvetica Bold's names, all its characters mapped")

    formats = {}
    for im in changed_images.values():
        k = f"{im['format']:#x}"
        formats[k] = formats.get(k, 0) + 1
    print(f"Firmware.MSE: {len(mse_o):,} bytes in both; {changed:,} bytes differ")
    print(f"changed images: {len(changed_images)} {formats}")
    print(f"bytes outside image data{' and the UI font' if font_changed else ''} that changed: {outside}")

    if a.sheet and changed_images:
        from PIL import Image, ImageDraw
        pick = sorted(changed_images)[:120]
        cell, cols = 64, 12
        rows = (len(pick) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cell * 2, rows * (cell + 12)), (40, 40, 46))
        d = ImageDraw.Draw(sheet)
        for k, iid in enumerate(pick):
            im = changed_images[iid]
            x, y = (k % cols) * cell * 2, (k // cols) * (cell + 12)
            for j, src in enumerate((db_o, db_b)):
                pic = Image.frombytes("RGBA", (im["w"], im["h"]), t.decode(src, im))
                pic.thumbnail((cell - 2, cell - 2))
                sheet.paste(pic, (x + j * cell + (cell - pic.width) // 2, y + (cell - pic.height) // 2), pic)
            d.text((x + 2, y + cell), str(iid - 229440000), fill=(200, 200, 200))
        sheet.save(a.sheet)
        print(f"before/after sheet: {a.sheet}")

    if problems:
        print("FAIL")
        for p in problems:
            print("  " + p)
        sys.exit(1)
    print("PASS")


if __name__ == "__main__":
    main()
