"""Reference reader for an iPod nano 7G IPSW, independent of the website's JavaScript.

usage:
  python tools/inspect_ipsw.py FILE.ipsw                 print a JSON summary
  python tools/inspect_ipsw.py FILE.ipsw --png OUTDIR    also write every artwork image as PNG
  python tools/inspect_ipsw.py FILE.ipsw --hash ID ...   SHA-256 of the decoded RGBA pixels of each ID

Decoding matches site/js/pixels.js exactly, so the pixel hashes can be compared with the
site. Only reads the file. Don't commit anything it writes: it's derived from Apple firmware.
Container and database formats as documented by silverutil and ipodhax.
"""
import argparse
import hashlib
import json
import struct
import sys
import zipfile
from pathlib import Path

DB_PATH = "/Resources/UI/SilverImagesDB.LE.bin"


def sections(mse):
    out = []
    for i in range(16):
        e = mse[0x5000 + i * 40:0x5000 + (i + 1) * 40]
        if e[:8] == b"\0" * 8:
            continue
        off, length, _, header = struct.unpack_from("<IIII", e, 12)
        out.append({"name": e[4:8][::-1].decode("latin-1"), "offset": off, "length": length,
                    "data": off + 0x1000 + header})
    return out


class Fat16:
    def __init__(self, d, base):
        self.d = d
        bps, spc, res, nf, root_n, _, _, fatsz = struct.unpack_from("<HBHBHHBH", d, base + 11)
        assert bps == 512, "not a FAT16 boot sector"
        self.fat = base + res * bps
        self.root = self.fat + nf * fatsz * bps
        self.data = self.root + root_n * 32
        self.cs = spc * bps

    def read(self, c, size=None):
        out = bytearray()
        while 2 <= c < 0xFFF8:
            o = self.data + (c - 2) * self.cs
            out += self.d[o:o + self.cs]
            c = struct.unpack_from("<H", self.d, self.fat + c * 2)[0]
        return bytes(out if size is None else out[:size])

    def entries(self, raw):
        lfn, out = {}, []
        for i in range(0, len(raw) - 31, 32):
            e = raw[i:i + 32]
            if e[0] == 0:
                break
            if e[0] == 0xE5:
                lfn = {}
                continue
            if e[11] == 0x0F:
                units = struct.unpack_from("<13H", e[1:11] + e[14:26] + e[28:32])
                lfn[(e[0] & 0x1F) - 1] = units
                continue
            if e[11] & 0x08:
                lfn = {}
                continue
            if lfn:
                name = ""
                for k in sorted(lfn):
                    for u in lfn[k]:
                        if u in (0, 0xFFFF):
                            break
                        name += chr(u)
            else:
                b, x = e[:8].decode("latin-1").rstrip(), e[8:11].decode("latin-1").rstrip()
                name = f"{b}.{x}" if x else b
            lfn = {}
            if name in (".", ".."):
                continue
            out.append((name, bool(e[11] & 0x10), *struct.unpack_from("<HI", e, 26)))
        return out

    def walk(self, raw=None, prefix=""):
        if raw is None:
            raw = self.d[self.root:self.data]
        for name, is_dir, c, size in self.entries(raw):
            path = f"{prefix}/{name}"
            yield path, is_dir, c, size
            if is_dir:
                yield from self.walk(self.read(c), path)


def images(db):
    assert db[:4] == b"\3\0\0\0" and db[12:16] == b"paMB", "not an image database"
    count, _, table = struct.unpack_from("<III", db, 16)
    base = table + count * 12
    for i in range(count):
        iid, off, size = struct.unpack_from("<III", db, table + i * 12)
        if not size:
            yield {"id": iid, "empty": True}
            continue
        p = base + off
        fmt, _, stride, bpp = struct.unpack_from("<HHHH", db, p)
        h, w, fid, dsize = struct.unpack_from("<IIII", db, p + 16)
        ok = fid == iid and dsize + 32 == size
        yield {"id": iid, "empty": False, "format": fmt, "w": w, "h": h, "stride": stride,
               "bpp": bpp, "data": p + 32, "size": dsize, "ok": ok}


def decode(db, im):
    """RGBA bytes, row by row, using the stride. Masks become opaque grey."""
    w, h, stride, fmt, p = im["w"], im["h"], im["stride"], im["format"], im["data"]
    out = bytearray(w * h * 4)
    pal = None
    if fmt in (0x64, 0x65):
        n = struct.unpack_from("<I", db, p)[0]
        pal = [(db[p + 6 + i * 4], db[p + 5 + i * 4], db[p + 4 + i * 4], db[p + 7 + i * 4]) for i in range(n)]
        p += 4 + n * 4
    for y in range(h):
        row = p + y * stride
        for x in range(w):
            if fmt == 0x64:
                c = pal[db[row + x]] if db[row + x] < len(pal) else (255, 0, 255, 255)
            elif fmt == 0x65:
                k = struct.unpack_from("<H", db, row + x * 2)[0]
                c = pal[k] if k < len(pal) else (255, 0, 255, 255)
            elif fmt == 0x1888:
                b, g, r, a = db[row + x * 4:row + x * 4 + 4]
                c = (r, g, b, a)
            elif fmt == 0x565:
                v = struct.unpack_from("<H", db, row + x * 2)[0]
                r5, g6, b5 = v >> 11, (v >> 5) & 63, v & 31
                c = ((r5 << 3) | (r5 >> 2), (g6 << 2) | (g6 >> 4), (b5 << 3) | (b5 >> 2), 255)
            elif fmt == 0x8:
                v = db[row + x]
                c = (v, v, v, 255)
            elif fmt == 0x4:
                byte = db[row + (x >> 1)]
                v = ((byte & 15) if x & 1 else (byte >> 4)) * 17
                c = (v, v, v, 255)
            else:
                raise ValueError(f"unknown format {fmt:#x}")
            o = (y * w + x) * 4
            out[o:o + 4] = bytes(c)
    return bytes(out)


def load(path):
    raw = Path(path).read_bytes()
    with zipfile.ZipFile(path) as z:
        members = [(i.filename, i.compress_type, i.file_size) for i in z.infolist()]
        mse = z.read("Firmware.MSE")
    secs = sections(mse)
    rsrc = next(s for s in secs if s["name"] == "rsrc")
    fat = Fat16(mse, rsrc["data"])
    tree = list(fat.walk())
    node = next(t for t in tree if t[0] == DB_PATH)
    db = fat.read(node[2], node[3])
    return raw, members, secs, tree, db


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ipsw")
    ap.add_argument("--png", metavar="OUTDIR")
    ap.add_argument("--hash", nargs="*", type=int, default=[])
    a = ap.parse_args()
    raw, members, secs, tree, db = load(a.ipsw)
    ims = list(images(db))
    formats = {}
    for im in ims:
        if not im["empty"]:
            k = f"{im['format']:#x}"
            formats[k] = formats.get(k, 0) + 1
    summary = {
        "sha256": hashlib.sha256(raw).hexdigest(),
        "zip": members,
        "sections": [[s["name"], s["offset"], s["length"]] for s in secs],
        "files": sum(1 for t in tree if not t[1]),
        "folders": sum(1 for t in tree if t[1]),
        "dbSize": len(db),
        "images": len(ims),
        "empty": sum(1 for im in ims if im["empty"]),
        "problems": sum(1 for im in ims if not im["empty"] and not im["ok"]),
        "formats": formats,
    }
    by_id = {im["id"]: im for im in ims}
    if a.hash:
        summary["pixelHashes"] = {str(i): hashlib.sha256(decode(db, by_id[i])).hexdigest() for i in a.hash}
    print(json.dumps(summary, indent=1))
    if a.png:
        from PIL import Image
        out = Path(a.png)
        out.mkdir(parents=True, exist_ok=True)
        for im in ims:
            if im["empty"] or not im["ok"]:
                continue
            Image.frombytes("RGBA", (im["w"], im["h"]), decode(db, im)).save(
                out / f"{im['id']}_{im['format']:x}_{im['w']}x{im['h']}.png")
        print(f"wrote PNGs to {out}", file=sys.stderr)


if __name__ == "__main__":
    main()
