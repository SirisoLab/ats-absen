// Membuat logo.svg dan ikon aplikasi (PNG) tanpa dependensi, dari bentuk logo perusahaan.
// Jalankan: node scripts/make-icons.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const WHITE = [255, 255, 255];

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

// Bentuk logo perusahaan (koordinat gambar aslinya). Satu sumber untuk SVG dan semua PNG.
const VIEW = { x: 174, y: 107, size: 1640 };
const BLACK = [0, 0, 0], RED = [255, 0, 0];
const BARS = [
  [[709, 146], [745, 170], [313, 1452], [275, 1434]],
  [[758, 174], [881, 239], [445, 1517], [330, 1458]],
  [[904, 251], [1285, 436], [863, 1708], [478, 1528]],
];
const ROOF = [[1285, 436], [1713, 1200], [1324, 1020], [1177, 763]];
const SHADE = { poly: [[863, 1708], [1039, 1180], [1120, 1134], [1345, 1420]], from: [863, 1708], to: [1301, 1364], alpha: 0.92 };

function svg() {
  const pts = (p) => p.map((c) => c.join(',')).join(' ');
  const { from, to, alpha, poly } = SHADE;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.size} ${VIEW.size}">
<defs><linearGradient id="s" gradientUnits="userSpaceOnUse" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}"><stop offset="0" stop-opacity="${alpha}"/><stop offset="1" stop-opacity="0"/></linearGradient></defs>
<polygon points="${pts(poly)}" fill="url(#s)"/>
<polygon points="${pts(ROOF)}" fill="#f00"/>
${BARS.map((p) => `<polygon points="${pts(p)}"/>`).join('\n')}
</svg>
`;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v) => Math.max(0, Math.min(1, v));
function inPoly(p, x, y) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function logoColor(x, y) { // warna logo di atas latar putih
  if (BARS.some((p) => inPoly(p, x, y))) return BLACK;
  if (inPoly(ROOF, x, y)) return RED;
  if (inPoly(SHADE.poly, x, y)) {
    const [ax, ay] = SHADE.from, dx = SHADE.to[0] - ax, dy = SHADE.to[1] - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    return mix(WHITE, BLACK, SHADE.alpha * (1 - t));
  }
  return WHITE;
}

// Ubin putih dengan logo di tengah. maskable = latar penuh, logo di zona aman.
function icon(size, { maskable = false, scale = 0.8 } = {}) {
  const radius = maskable ? 0 : size * 0.22;
  const N = 6; // supersampling supaya tepi miring halus
  return png(size, (px, py) => {
    const qx = Math.max(Math.abs(px - size / 2) - (size / 2 - radius), 0);
    const qy = Math.max(Math.abs(py - size / 2) - (size / 2 - radius), 0);
    const inside = maskable ? 1 : clamp(0.5 - (Math.hypot(qx, qy) - radius));
    const sum = [0, 0, 0];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = px - 0.5 + (i + 0.5) / N, y = py - 0.5 + (j + 0.5) / N;
      const c = logoColor(VIEW.x + VIEW.size * ((x / size - 0.5) / scale + 0.5), VIEW.y + VIEW.size * ((y / size - 0.5) / scale + 0.5));
      for (let k = 0; k < 3; k++) sum[k] += c[k];
    }
    return [...sum.map((v) => Math.round(v / (N * N))), Math.round(inside * 255)];
  });
}

const out = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
const save = (name, data) => fs.writeFileSync(path.join(out, name), data);
save('logo.svg', svg());
save('icon-192.png', icon(192));
save('icon-512.png', icon(512));
save('maskable-512.png', icon(512, { maskable: true, scale: 0.6 }));
save('apple-touch-icon.png', icon(180, { maskable: true, scale: 0.74 }));
save('favicon-32.png', icon(32, { scale: 0.96 }));
console.log('Ikon dibuat di', out);
