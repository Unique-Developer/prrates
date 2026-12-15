// Generates the PWA icons in public/icons/ (no dependencies).
// Run: node scripts/make-icons.js
// Design: citrus leaf with a forest midrib on a forest background (Proud Root palette).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const FOREST = [0x19, 0x3d, 0x30];
const CITRUS = [0xd6, 0xe5, 0x6b];

// Leaf = lens (intersection of two circles), half-length H, half-width W.
const H = 0.36, W = 0.18;
const R = (W + (H * H) / W) / 2; // circle radius
const D = R - W;                 // circle centre offset
const SHIFT = 0.04;              // leaf moved up the axis to leave room for the stem

// Colour of a point in icon space ([-0.5, 0.5], y down). `scale` < 1 shrinks the art (maskable safe zone).
function shade(x, y, scale) {
  x /= scale; y /= scale;
  const v = (x - y) / Math.SQRT2 - SHIFT; // along the leaf axis (pointing up-right)
  const u = (x + y) / Math.SQRT2;         // across the leaf
  const inLeaf = (u - D) ** 2 + v ** 2 < R * R && (u + D) ** 2 + v ** 2 < R * R;
  if (inLeaf) {
    const vein = Math.abs(u) < 0.014 && v > -H + 0.05 && v < H * 0.72;
    return vein ? FOREST : CITRUS;
  }
  const stem = Math.abs(u) < 0.019 && v > -H - 0.09 && v <= -H + 0.02;
  return stem ? CITRUS : FOREST;
}

function render(size, scale) {
  const SS = 4; // 4x4 supersampling for smooth edges
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte 0 + RGBA
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = shade((px + (sx + 0.5) / SS) / size - 0.5, (py + (sy + 0.5) / SS) / size - 0.5, scale);
        r += c[0]; g += c[1]; b += c[2];
      }
      const n = SS * SS, o = 1 + px * 4;
      row[o] = Math.round(r / n); row[o + 1] = Math.round(g / n); row[o + 2] = Math.round(b / n); row[o + 3] = 255;
    }
    rows.push(row);
  }
  return png(size, size, Buffer.concat(rows));
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(w, h, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = 'public/icons';
mkdirSync(out, { recursive: true });
const icons = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-192.png', 192, 0.78],
  ['icon-maskable-512.png', 512, 0.78],
  ['apple-touch-icon.png', 180, 0.86],
  ['favicon-32.png', 32, 1.1],
];
for (const [name, size, scale] of icons) {
  writeFileSync(`${out}/${name}`, render(size, scale));
  console.log(`wrote ${out}/${name}`);
}
