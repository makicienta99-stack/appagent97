// Dev script (not published): node scripts/generate-icons.mjs
// Writes icon-192, icon-512, maskable-512 and apple-touch-icon-180 PNGs using only node built-ins (zlib). Brand color #0E7C86.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Coverage (0..1) of the artwork at (x,y) in unit square coordinates [-0.5, 0.5].
const BRAND = [0x0e, 0x7c, 0x86];
const star = (x, y, cx, cy, r) => { const a = Math.abs(x - cx) / r, b = Math.abs(y - cy) / r; return a ** (2 / 3) + b ** (2 / 3) <= 1; }; // 4-point sparkle (astroid)
const art = (x, y, scale) => star(x / scale, y / scale, 0.02, 0.04, 0.34) || star(x / scale, y / scale, 0.27, -0.27, 0.12) || star(x / scale, y / scale, -0.28, -0.2, 0.08);
function render(size, { rounded, scale }) {
  const buf = Buffer.alloc(size * size * 4); const SS = 3;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let bg = 0; let fg = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const x = (px + (sx + 0.5) / SS) / size - 0.5, y = (py + (sy + 0.5) / SS) / size - 0.5;
      let inBg = 1;
      if (rounded) { const r = 0.22, qx = Math.abs(x) - (0.5 - r), qy = Math.abs(y) - (0.5 - r); inBg = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) <= r ? 1 : 0; }
      bg += inBg; if (inBg && art(x, y, scale)) fg++;
    }
    const n = SS * SS, i = (py * size + px) * 4, a = bg / n, f = fg / Math.max(bg, 1);
    for (let k = 0; k < 3; k++) buf[i + k] = Math.round(BRAND[k] * (1 - f) + 255 * f);
    buf[i + 3] = Math.round(a * 255);
  }
  return png(size, size, buf);
}
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
writeFileSync(join(dir, 'icon-192.png'), render(192, { rounded: true, scale: 1 }));
writeFileSync(join(dir, 'icon-512.png'), render(512, { rounded: true, scale: 1 }));
writeFileSync(join(dir, 'maskable-512.png'), render(512, { rounded: false, scale: 0.72 })); // content inside the 80% safe zone
writeFileSync(join(dir, 'apple-touch-icon-180.png'), render(180, { rounded: false, scale: 0.9 }));      // iOS rounds the corners itself
console.log('icons written');
