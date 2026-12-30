// Membuat ikon aplikasi (PNG) tanpa dependensi: kotak navy membulat + simbol sidik jari sederhana.
// Jalankan: node scripts/make-icons.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const NAVY = [29, 61, 120], BLUE = [77, 134, 238], WHITE = [255, 255, 255], BG = [238, 243, 251];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, px) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = px(x + 0.5, y + 0.5);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const clamp = (v) => Math.max(0, Math.min(1, v));

// Simbol: beberapa busur konsentris (sidik jari) di atas latar navy
function symbol(nx, ny) { // koordinat ternormalisasi -1..1
  const cx = 0, cy = 0.02;
  const d = Math.hypot((nx - cx) * 1.12, (ny - cy) * 0.86); // oval tegak seperti ujung jari
  const ang = Math.atan2(ny - cy, nx - cx);
  const rings = [0.12, 0.26, 0.4, 0.54, 0.68];
  let cover = 0;
  rings.forEach((r, i) => {
    const w = 0.05;
    const c = clamp((w - Math.abs(d - r)) / 0.02 + 0.5);
    // celah berbeda tiap garis agar terlihat seperti alur sidik jari
    const gapCenter = i % 2 ? Math.PI * 0.62 : Math.PI * 0.4;
    const gap = Math.abs(ang - gapCenter) < 0.22 + i * 0.03;
    const bottomCut = i >= 3 && ang > Math.PI * 0.3 && ang < Math.PI * 0.85;
    if (!gap && !bottomCut) cover = Math.max(cover, c);
  });
  return cover;
}

function icon(size, { maskable = false, transparent = false } = {}) {
  const pad = maskable ? 0 : size * 0.06;
  const radius = maskable ? 0 : size * 0.22;
  const inner = size - pad * 2;
  const symScale = maskable ? 0.58 : 0.72;
  return png(size, (x, y) => {
    // rounded rect coverage (anti-alias sederhana)
    const qx = Math.max(Math.abs(x - size / 2) - (inner / 2 - radius), 0);
    const qy = Math.max(Math.abs(y - size / 2) - (inner / 2 - radius), 0);
    const dist = Math.hypot(qx, qy) - radius;
    const inside = clamp(0.5 - dist);
    if (inside <= 0) return transparent ? [0, 0, 0, 0] : [...BG, 255];
    const t = y / size;
    let col = mix(BLUE, NAVY, 0.55 + t * 0.45);
    const nx = ((x - size / 2) / (inner / 2)) / symScale;
    const ny = ((y - size / 2) / (inner / 2)) / symScale;
    const s = symbol(nx, ny);
    col = mix(col, WHITE, s);
    if (transparent) return [...col, Math.round(inside * 255)];
    return [...mix(BG, col, inside), 255];
  });
}

const out = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), icon(192, { transparent: true }));
fs.writeFileSync(path.join(out, 'icon-512.png'), icon(512, { transparent: true }));
fs.writeFileSync(path.join(out, 'maskable-512.png'), icon(512, { maskable: true }));
fs.writeFileSync(path.join(out, 'apple-touch-icon.png'), icon(180, { maskable: true }));
fs.writeFileSync(path.join(out, 'favicon-32.png'), icon(32, { transparent: true }));
console.log('Ikon dibuat di', out);
