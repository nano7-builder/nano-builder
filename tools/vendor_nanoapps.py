"""Copy a NanoApps release's disk files into the site, unchanged.

usage: python tools/vendor_nanoapps.py [--tag TAG]     (default: the latest release)

Downloads NanoApps-disk.zip, SHA256SUMS and build.json from github.com/nfzerox/NanoApps releases,
checks the zip against the release's published SHA-256, and writes:
  site/nanoapps/NanoApps-disk.zip       the release asset, byte for byte
  site/nanoapps/release.json            tag, source commit, SHA-256, loader hash, app folders
  site/nanoapps/LICENSE-NanoApps.txt    NanoApps' licence at the release's source commit

The page can't fetch release assets itself: GitHub serves them without CORS headers.
NanoApps is MIT licensed (nfzerox and contributors); its firmware builder is GPLv3.
"""
import argparse
import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

REPO = "nfzerox/NanoApps"
OUT = Path(__file__).resolve().parent.parent / "site" / "nanoapps"


def get(url):
    # curl uses the system's certificate store (Python's own store can fail on Windows) and
    # still verifies certificates. It ships with Windows 10+, macOS and Linux.
    r = subprocess.run(["curl", "-fsSL", "--retry", "2", "-A", "nano-builder-vendor", url], capture_output=True)
    if r.returncode:
        sys.exit(f"download failed ({r.returncode}): {url}\n{r.stderr.decode(errors='replace')}")
    return r.stdout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag")
    a = ap.parse_args()
    api = f"https://api.github.com/repos/{REPO}/releases/" + (f"tags/{a.tag}" if a.tag else "latest")
    rel = json.loads(get(api))
    tag = rel["tag_name"]
    assets = {x["name"]: x["browser_download_url"] for x in rel["assets"]}
    for need in ("NanoApps-disk.zip", "SHA256SUMS", "build.json"):
        if need not in assets:
            sys.exit(f"release {tag} has no {need}")
    sums = {}
    for line in get(assets["SHA256SUMS"]).decode().splitlines():
        if line.strip():
            h, name = line.split(None, 1)
            sums[name.strip().lstrip("*")] = h
    build = json.loads(get(assets["build.json"]))
    data = get(assets["NanoApps-disk.zip"])
    digest = hashlib.sha256(data).hexdigest()
    if digest != sums.get("NanoApps-disk.zip") or digest != build["files"]["NanoApps-disk.zip"]:
        sys.exit(f"NanoApps-disk.zip SHA-256 {digest} doesn't match the release's published checksum")

    z = zipfile.ZipFile(io.BytesIO(data))
    if z.testzip():
        sys.exit("zip CRC error")
    apps = sorted({n.split("/")[1] for n in z.namelist() if n.startswith("Apps/") and n.count("/") >= 2 and n.split("/")[1]})
    commit = build["source_commit"]
    licence = get(f"https://raw.githubusercontent.com/{REPO}/{commit}/LICENSE")

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "NanoApps-disk.zip").write_bytes(data)
    (OUT / "LICENSE-NanoApps.txt").write_bytes(licence)
    (OUT / "release.json").write_text(json.dumps({
        "repo": REPO,
        "tag": tag,
        "source_commit": commit,
        "published": rel.get("published_at"),
        "file": "NanoApps-disk.zip",
        "sha256": digest,
        "size": len(data),
        "firmware": build.get("firmware"),
        "loader_sha256": build.get("runtime_files", {}).get("loader.hbapp"),
        "resident_version": build.get("resident_version"),
        "app_folders": apps,
        # The release's firmware files: the page links to them (pinned to this tag) and accepts them as a base.
        "ipsw": {
            model: {"file": f"NanoApps-{model}-Model.ipsw",
                    "url": f"https://github.com/{REPO}/releases/download/{tag}/NanoApps-{model}-Model.ipsw",
                    "sha256": build["files"][f"NanoApps-{model}-Model.ipsw"],
                    "size": next(x["size"] for x in rel["assets"] if x["name"] == f"NanoApps-{model}-Model.ipsw")}
            for model in ("2012", "2015")
        },
        "licence": "MIT (LICENSE-NanoApps.txt); NanoApps' firmware builder is GPLv3",
    }, indent=2) + "\n")
    print(f"vendored {REPO} {tag} (commit {commit[:12]}): {len(apps)} apps, {len(data):,} bytes, sha256 {digest}")


if __name__ == "__main__":
    main()
