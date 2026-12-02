"""Prepare the open-licence UI fonts offered by the site (site/fonts/).

usage: python tools/make_ui_fonts.py [--cache DIR]

The iPod nano 7G draws almost all of its interface text with /Resources/Fonts/HelveticaBold.ttf.
This tool turns a few SIL Open Font License fonts into files shaped like that one:

- downloaded from google/fonts at a pinned commit, checked by SHA-256 (curl, cached in --cache);
- variable fonts instanced at a fixed weight (other axes at their defaults);
- scaled to 2048 units per em, like the iPod's Helvetica;
- OpenType layout and variation tables dropped, and a format 0 'kern' table built from GPOS pairs
  (ASCII), since the iPod's text engine reads old-style kerning;
- Helvetica Bold's vertical metrics (ascent 1577, descent -471, no line gap) so text sits where the
  firmware's layouts expect it;
- an honest name ("<Font> for iPod"). The firmware finds its UI font by name, so the website copies
  the name table from the user's own HelveticaBold.ttf at build time, along with any characters the
  font lacks. Nothing of Apple's is stored here.

Fonts whose licence declares a Reserved Font Name are refused: a modified copy can't carry that name.
Output is deterministic: running it again gives the same bytes.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.scaleUpem import scale_upem
from fontTools.ttLib.tables._k_e_r_n import KernTable_format_0
from fontTools.varLib.instancer import instantiateVariableFont

COMMIT = "659809eda7ec80537c26fcc286990c183a71dab0"  # google/fonts
BASE = f"https://raw.githubusercontent.com/google/fonts/{COMMIT}/ofl"
SLOT = 493_332  # bytes of the iPod's HelveticaBold.ttf; the site pads to this
ASC, DESC = 1577, -471

FONTS = [
    {"id": "inter", "label": "Inter", "kind": "Modern sans",
     "font": ("inter/Inter%5Bopsz,wght%5D.ttf", "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031"),
     "ofl": ("inter/OFL.txt", "5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57"),
     "axes": {"wght": 700}},
    {"id": "manrope", "label": "Manrope", "kind": "Geometric sans",
     "font": ("manrope/Manrope%5Bwght%5D.ttf", "3ae11c49db0455a3cc33e37d380f20fdb8c7f8b41dc07625c177e3d87a9d6ae6"),
     "ofl": ("manrope/OFL.txt", "58172e0c0fac2cda8a37b348164bb55e44b0e69051e557e92b1d3f6910141f7b"),
     "axes": {"wght": 700}},
    {"id": "nunito", "label": "Nunito", "kind": "Rounded sans",
     "font": ("nunito/Nunito%5Bwght%5D.ttf", "bb55a5ca5c2042335b3991af27c4d0705d0ef41cac6164ac737fd8f2a1e85207"),
     "ofl": ("nunito/OFL.txt", "580df76c95a1ec5ab878ceb25bb3d85c6a076804e9c970c8c6972aea775fdf65"),
     "axes": {"wght": 700}},
    {"id": "literata", "label": "Literata", "kind": "Serif",
     "font": ("literata/Literata%5Bopsz,wght%5D.ttf", "b41138c9373112f32abb589cc22e8674b06ed4048b0c513be922bdd26f274440"),
     "ofl": ("literata/OFL.txt", "8742963604cd89dc81437811a850018fc03b2bfad686d7422c8235967c87614e"),
     "axes": {"wght": 600}},
]


def sha(b):
    return hashlib.sha256(b).hexdigest()


def fetch(cache, rel, want):
    path = cache / rel.replace("/", "__").replace("%5B", "[").replace("%5D", "]")
    if not path.exists():
        tmp = path.with_suffix(path.suffix + ".part")
        subprocess.run(["curl", "-sSLf", "-o", str(tmp), f"{BASE}/{rel}"], check=True)
        tmp.replace(path)
    data = path.read_bytes()
    if want and sha(data) != want:
        sys.exit(f"{rel}: SHA-256 {sha(data)} doesn't match the pinned {want}")
    if not want:
        print(f"  unpinned {rel}: {sha(data)}")
    return data


def kern_pairs(f):
    cmap = f.getBestCmap()
    ascii_glyphs = {cmap[c] for c in range(0x20, 0x7F) if c in cmap}
    pairs = {}
    if "GPOS" not in f:
        return pairs
    for lookup in f["GPOS"].table.LookupList.Lookup:
        if lookup.LookupType == 9:
            subs = [s.ExtSubTable for s in lookup.SubTable]
        elif lookup.LookupType == 2:
            subs = lookup.SubTable
        else:
            continue
        for st in subs:
            if getattr(st, "LookupType", 2) != 2 or not hasattr(st, "Format"):
                continue
            cov = st.Coverage.glyphs
            if st.Format == 1:
                for g1, ps in zip(cov, st.PairSet):
                    if g1 not in ascii_glyphs:
                        continue
                    for pvr in ps.PairValueRecord:
                        v = getattr(pvr.Value1, "XAdvance", 0) if pvr.Value1 else 0
                        if v and pvr.SecondGlyph in ascii_glyphs:
                            pairs.setdefault((g1, pvr.SecondGlyph), v)
            elif st.Format == 2:
                cd1 = st.ClassDef1.classDefs if st.ClassDef1 else {}
                cd2 = st.ClassDef2.classDefs if st.ClassDef2 else {}
                for g1 in cov:
                    if g1 not in ascii_glyphs:
                        continue
                    row = st.Class1Record[cd1.get(g1, 0)]
                    for g2 in sorted(ascii_glyphs):
                        rec = row.Class2Record[cd2.get(g2, 0)]
                        v = getattr(rec.Value1, "XAdvance", 0) if rec.Value1 else 0
                        if v:
                            pairs.setdefault((g1, g2), v)
    return pairs


def prepare(src, spec, out):
    f = TTFont(src, recalcTimestamp=False)
    if "fvar" in f:
        pin = {a.axisTag: a.defaultValue for a in f["fvar"].axes}
        pin.update(spec["axes"])
        f = instantiateVariableFont(f, pin)
    if "glyf" not in f:
        sys.exit(f"{spec['id']}: needs TrueType outlines")
    if f["head"].unitsPerEm != 2048:
        scale_upem(f, 2048)
    pairs = kern_pairs(f)
    for tag in ("GSUB", "GPOS", "GDEF", "meta", "STAT", "DSIG", "HVAR", "VVAR", "MVAR", "avar", "fvar", "gvar", "cvar",
                "BASE", "JSTF", "MATH", "COLR", "CPAL", "vhea", "vmtx", "hdmx", "LTSH", "VDMX"):
        if tag in f:
            del f[tag]
    kern = newTable("kern")
    kern.version = 0
    kt = KernTable_format_0()
    kt.version, kt.coverage, kt.format = 0, 1, 0
    kt.kernTable = dict(sorted(pairs.items()))
    kern.kernTables = [kt]
    f["kern"] = kern

    h, o = f["hhea"], f["OS/2"]
    h.ascent, h.descent, h.lineGap = ASC, DESC, 0
    o.sTypoAscender, o.sTypoDescender, o.sTypoLineGap = ASC, DESC, 0
    o.usWinAscent, o.usWinDescent = ASC, -DESC
    o.fsSelection = (o.fsSelection & ~0xC1) | 0x20  # bold; not regular/italic; no USE_TYPO_METRICS
    o.usWeightClass = 700
    f["head"].macStyle = 1
    f["head"].modified = f["head"].created

    family = f"{spec['label']} for iPod"
    nm = f["name"]
    copyright_ = nm.getDebugName(0) or ""
    nm.names = []
    for pid, eid, lid in ((3, 1, 0x409), (1, 0, 0)):
        for nid, s in ((0, copyright_), (1, family), (2, "Bold"), (3, f"{family} Bold; nano-builder"),
                       (4, f"{family} Bold"), (5, "Version 1.000"), (6, f"{spec['label']}ForiPod-Bold"),
                       (13, "SIL Open Font License, Version 1.1"), (14, "https://openfontlicense.org")):
            if s:
                nm.setName(s, nid, pid, eid, lid)
    post = f["post"]
    post.formatType = 2.0
    post.extraNames, post.mapping = [], {}
    f.save(out)
    return f, len(pairs)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=str(Path(tempfile.gettempdir()) / "nano-builder-fonts"))
    a = ap.parse_args()
    cache = Path(a.cache)
    cache.mkdir(parents=True, exist_ok=True)
    out_dir = Path(__file__).resolve().parent.parent / "site" / "fonts"
    out_dir.mkdir(exist_ok=True)
    listing = []
    for spec in FONTS:
        print(spec["label"])
        ofl = fetch(cache, *spec["ofl"])
        if b'Reserved Font Name "' in ofl or b"Reserved Font Names" in ofl.split(b"\n\n")[0]:
            sys.exit(f"{spec['id']}: the licence reserves a font name; a modified copy can't be offered")
        src = cache / spec["font"][0].replace("/", "__").replace("%5B", "[").replace("%5D", "]")
        fetch(cache, *spec["font"])
        out = out_dir / f"{spec['id']}.ttf"
        f, kerns = prepare(str(src), spec, str(out))
        (out_dir / f"{spec['id']}-OFL.txt").write_bytes(ofl)
        data = out.read_bytes()
        chars = len(f.getBestCmap())
        print(f"  {len(data):,} bytes, {f['maxp'].numGlyphs} glyphs, {chars} characters, {kerns} kern pairs")
        if len(data) > SLOT:
            sys.exit(f"{spec['id']}: too big for the iPod's font slot")
        listing.append({
            "id": spec["id"], "label": spec["label"], "kind": spec["kind"], "file": out.name,
            "sha256": sha(data), "licence": f"{spec['id']}-OFL.txt",
            "source": f"https://github.com/google/fonts/tree/{COMMIT}/ofl/{spec['font'][0].split('/')[0]}",
            "weight": spec["axes"]["wght"],
        })
    (out_dir / "fonts.json").write_bytes((json.dumps(listing, indent=2) + "\n").encode())
    print(f"wrote {len(listing)} fonts to {out_dir}")


if __name__ == "__main__":
    main()
