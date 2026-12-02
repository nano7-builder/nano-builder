// Read-only FAT16 volume reader for the disk image inside the MSE "rsrc" section.

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

export class Fat16 {
  constructor(bytes, base) {
    this.d = bytes;
    this.base = base;
    const b = base + 11;
    this.bytesPerSector = u16(bytes, b);
    this.sectorsPerCluster = bytes[b + 2];
    this.reserved = u16(bytes, b + 3);
    this.fats = bytes[b + 5];
    this.rootEntries = u16(bytes, b + 6);
    this.fatSectors = u16(bytes, b + 11);
    if (this.bytesPerSector !== 512 || !this.sectorsPerCluster || !this.fats || !this.fatSectors) {
      throw new Error("The rsrc section doesn't start with a FAT16 boot sector.");
    }
    this.fat = base + this.reserved * this.bytesPerSector;
    this.root = this.fat + this.fats * this.fatSectors * this.bytesPerSector;
    this.data = this.root + this.rootEntries * 32;
    this.clusterSize = this.sectorsPerCluster * this.bytesPerSector;
  }

  chain(cluster) {
    const out = [];
    const seen = new Set();
    while (cluster >= 2 && cluster < 0xfff8) {
      if (seen.has(cluster)) throw new Error("Loop in FAT cluster chain.");
      seen.add(cluster);
      out.push(cluster);
      cluster = u16(this.d, this.fat + cluster * 2);
    }
    return out;
  }

  clusterOffset(c) {
    return this.data + (c - 2) * this.clusterSize;
  }

  read(cluster, size) {
    const clusters = this.chain(cluster);
    const total = size ?? clusters.length * this.clusterSize;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of clusters) {
      if (pos >= total) break;
      const n = Math.min(this.clusterSize, total - pos);
      const off = this.clusterOffset(c);
      out.set(this.d.subarray(off, off + n), pos);
      pos += n;
    }
    if (pos < total) throw new Error("File is shorter than its directory entry says.");
    return out;
  }

  parseDir(raw) {
    const entries = [];
    let lfn = [];
    for (let i = 0; i + 32 <= raw.length; i += 32) {
      const first = raw[i];
      if (first === 0) break;
      if (first === 0xe5) { lfn = []; continue; }
      const attr = raw[i + 11];
      if (attr === 0x0f) {
        const parts = [];
        for (const [a, b] of [[1, 11], [14, 26], [28, 32]]) {
          for (let k = i + a; k < i + b; k += 2) parts.push(u16(raw, k));
        }
        lfn[(first & 0x1f) - 1] = parts;
        continue;
      }
      if (attr & 0x08) { lfn = []; continue; } // volume label
      let name = "";
      if (lfn.length) {
        for (const units of lfn) {
          for (const u of units ?? []) {
            if (u === 0 || u === 0xffff) break;
            name += String.fromCharCode(u);
          }
        }
      } else {
        const base = String.fromCharCode(...raw.subarray(i, i + 8)).trimEnd();
        const ext = String.fromCharCode(...raw.subarray(i + 8, i + 11)).trimEnd();
        name = ext ? `${base}.${ext}` : base;
      }
      lfn = [];
      if (name === "." || name === "..") continue;
      entries.push({
        name,
        dir: !!(attr & 0x10),
        cluster: u16(raw, i + 26),
        size: u32(raw, i + 28),
      });
    }
    return entries;
  }

  // Whole tree: [{name, path, dir, cluster, size, children?}]
  tree() {
    const walk = (raw, prefix, depth) => this.parseDir(raw).map((e) => {
      const node = { ...e, path: `${prefix}/${e.name}` };
      if (e.dir) {
        if (depth > 32) throw new Error("Folder tree is too deep.");
        node.children = walk(this.read(e.cluster), node.path, depth + 1);
      }
      return node;
    });
    return walk(this.d.subarray(this.root, this.data), "", 0);
  }

  find(tree, path) {
    let level = tree;
    let node;
    for (const part of path.split("/").filter(Boolean)) {
      node = level?.find((n) => n.name === part);
      if (!node) return null;
      level = node.children;
    }
    return node ?? null;
  }
}
