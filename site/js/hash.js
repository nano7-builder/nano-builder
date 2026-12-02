// SHA-256 and the list of firmware files this editor knows about.
// `buildable` files can be themed and saved; any other file can still be previewed.
// Only NanoApps' IPSWs are buildable: Apple's own 1.1.2 doesn't start with a changed resource disk
// (artwork or font; device-tested 2026-12-02), while the same changes on a NanoApps base do.

// Apple's 1.1.2 update: recognised for preview only.
const APPLE_SHA256 = "960d570aa073f278f21b2c99d1aa3601ef136539353492b71cc71f462870a252";

export const KNOWN = {
  [APPLE_SHA256]: {
    name: "iPod_1.1.2_39A10023.ipsw",
    label: "iPod nano 7th generation, software 1.1.2",
    buildable: false,
    nanoapps: false,
  },
  // An earlier NanoApps build of 1.1.2 (2026-11): same loader and font as the release files, same artwork.
  "fc283c6efb77e52a8c8e7d76ed7aa4425752bb60d9763c928c1ff1bb074c60c0": {
    name: "NanoApps-2012-Model.ipsw",
    label: "NanoApps build of software 1.1.2",
    buildable: true,
    nanoapps: true,
  },
};

// The vendored NanoApps release's IPSWs (nanoapps/release.json) are added at startup. Checked for that release:
// artwork database identical to Apple's; only /NanoApps/loader.hbapp and Helvetica.ttf differ on the disk.
export function addKnown(sha256, info) {
  KNOWN[sha256] = info;
}

export async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
