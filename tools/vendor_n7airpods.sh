#!/usr/bin/env bash
# vendor_n7airpods.sh - build the n7airpods AirPods app and its runtime WITHOUT Apple's artwork, and copy
# them into site/nanoapps/ for the site's apps download. Run on Linux or WSL (it uses NanoApps' own build).
#
#   bash tools/vendor_n7airpods.sh [--no-volume-fix] [TAG]        (default v0.1.0, with the volume fix)
#
# Steps, all with upstream tools:
#   1. clone github.com/danfragoso/n7airpods at TAG into a work directory
#   2. ./install.sh --build-only --no-apple-art: fetches NanoApps at the commit n7airpods pins, applies its patch,
#      builds the app (aap_art_none.c instead of Apple's renders, no icon art) and the patched resident
#   2b. applies nano-builder's AirPods volume fix (patches/vol.diff, see docs/airpods-volume-notes.md) to the
#      resident modules and rebuilds the resident: it sends AVRCP SetAbsoluteVolume when AirPods connect at
#      volume 0. Built from v0.1.0 this matches a resident tested on a 2012 nano byte for byte (minus
#      the version trailer). --no-volume-fix skips it.
#   3. NanoApps' ./start package aap_ctl          -> AirPods.nanoapp
#   4. NanoApps' tools/wrap_resident_slot.py       -> Library/resident.hbapp (stamped with a fixed version)
#   5. writes site/nanoapps/n7airpods-<ver>-noart[-volfix].zip (same layout as n7airpods' prebuilt zip), n7airpods.json
#      and the licences
#
# n7airpods is MIT (Danilo Fragoso); its app fonts are Inter (SIL OFL 1.1); NanoApps is MIT.
set -euo pipefail
VOLFIX=1
if [ "${1:-}" = "--no-volume-fix" ]; then VOLFIX=0; shift; fi
TAG="${1:-v0.1.0}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$HERE/site/nanoapps"
WORK="${N7_WORK:-$HOME/.cache/nano-builder/n7airpods-$TAG-noart}"

if [ ! -d "$WORK/.git" ]; then git clone --quiet https://github.com/danfragoso/n7airpods.git "$WORK"; fi
git -C "$WORK" fetch --quiet --tags
git -C "$WORK" checkout --quiet "$TAG"
COMMIT="$(git -C "$WORK" rev-parse HEAD)"
[ -z "$(git -C "$WORK" status --porcelain)" ] || { echo "work tree $WORK has local changes; refusing"; exit 1; }

(cd "$WORK" && ./install.sh --build-only --no-apple-art --nanoapps "$WORK/.nanoapps")
N="$WORK/.nanoapps"
NA_COMMIT="$(git -C "$N" rev-parse HEAD)"
PATCH="$HERE/patches/vol.diff"
PATCH_SHA=""
if [ "$VOLFIX" = 1 ]; then
    # Applied after install.sh's build, then rebuilt; reverted on exit so the next install.sh run starts clean.
    (cd "$N" && patch -p0 --dry-run -s < "$PATCH" && patch -p0 -s < "$PATCH")
    trap '(cd "$N" && patch -R -p0 -s < "$PATCH") || true' EXIT
    make -s -C "$N/system/silver_resident" PYTHON=python3
    PATCH_SHA="$(sha256sum "$PATCH" | cut -d' ' -f1)"
fi

# A fixed version stamp makes rebuilds identical: the n7airpods tag's commit time, but never older than the
# NanoApps commit it builds on (NanoApps: "do not backdate runtime updates").
T_TAG="$(git -C "$WORK" log -1 --format=%ct "$COMMIT")"
T_NA="$(git -C "$N" log -1 --format=%ct HEAD)"
export SOURCE_DATE_EPOCH=$(( T_TAG > T_NA ? T_TAG : T_NA + 1 ))

(cd "$N" && ./start package aap_ctl)
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"; if [ "$VOLFIX" = 1 ]; then (cd "$N" && patch -R -p0 -s < "$PATCH") || true; fi' EXIT
mkdir -p "$STAGE/Library"
python3 -c "import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$N/build/packages/aap_ctl.zip" "$STAGE/Apps"
(cd "$N" && python3 tools/wrap_resident_slot.py system/silver_resident/build/silver_resident.hbapp "$STAGE/Library/resident.hbapp")

VER="${TAG#v}"
ZIP="n7airpods-$VER-noart$([ "$VOLFIX" = 1 ] && echo -volfix).zip"
rm -f "$OUT"/n7airpods-*-noart*.zip
python3 - "$STAGE" "$OUT/$ZIP" "$OUT/n7airpods.json" "$TAG" "$COMMIT" "$NA_COMMIT" "$SOURCE_DATE_EPOCH" "$PATCH_SHA" <<'EOF'
import hashlib, json, struct, sys, time, zipfile
from pathlib import Path
stage, zip_path, json_path, tag, commit, na_commit, epoch, patch_sha = sys.argv[1:]
stage = Path(stage)
files = sorted(p for p in stage.rglob("*") if p.is_file())
dt = time.gmtime(int(epoch))[:6]
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:      # fixed order and dates: reproducible
    for p in files:
        info = zipfile.ZipInfo(p.relative_to(stage).as_posix(), dt)
        info.compress_type, info.external_attr, info.create_system = zipfile.ZIP_DEFLATED, 0o644 << 16, 3
        z.writestr(info, p.read_bytes())
data = Path(zip_path).read_bytes()
res = (stage / "Library/resident.hbapp").read_bytes()
magic, abi, fw, ver, _ = struct.unpack_from("<5I", res, len(res) - 20)
assert magic == 0x52564248, "resident has no HBVR version trailer"
apps = sorted({p.relative_to(stage).parts[1] for p in files if p.relative_to(stage).parts[0] == "Apps"})
Path(json_path).write_text(json.dumps({
    "repo": "danfragoso/n7airpods", "tag": tag, "source_commit": commit, "nanoapps_commit": na_commit,
    "apple_art": False,
    "patches": [{"file": "patches/vol.diff", "sha256": patch_sha,
                 "what": "nano-builder's AirPods volume fix in the resident (docs/airpods-volume-notes.md); modified from upstream"}] if patch_sha else [],
    "file": Path(zip_path).name, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data),
    "app_folders": apps, "runtime": True, "resident_abi": abi, "resident_firmware": hex(fw), "resident_version": ver,
    "built_with": "tools/vendor_n7airpods.sh (n7airpods ./install.sh --build-only --no-apple-art, NanoApps ./start package, wrap_resident_slot.py)",
    "licence": "MIT (LICENSE-n7airpods.txt); app fonts are Inter, SIL OFL 1.1 (LICENSE-Inter-OFL.txt); NanoApps MIT",
}, indent=2) + "\n")
print(f"wrote {zip_path}: {len(data):,} bytes, apps {apps}, resident ABI {abi} version {ver}")
EOF
cp "$WORK/LICENSE" "$OUT/LICENSE-n7airpods.txt"
cp "$WORK/docs/fonts/Inter-OFL.txt" "$OUT/LICENSE-Inter-OFL.txt"
echo "n7airpods $TAG ($COMMIT) on NanoApps ${NA_COMMIT:0:12}, without Apple artwork$([ "$VOLFIX" = 1 ] && echo ', with the volume fix'): done"
