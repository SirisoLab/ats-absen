const path = require('node:path');
const express = require('express');
const { db, getSettings } = require('./src/db');
const device = require('./src/device');
const auth = require('./src/auth');
const files = require('./src/files');
const approvals = require('./src/routes/approvals');

const PORT = Number(process.env.PORT) || 8080;
const app = express();
app.disable('x-powered-by');
// Di balik reverse proxy HTTPS (Cloudflare Tunnel, Nginx), set TRUST_PROXY=1
if (process.env.TRUST_PROXY) app.set('trust proxy', true);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  // Kamera & lokasi hanya untuk halaman ini sendiri
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  next();
});

// Endpoint push dari mesin (tanpa login, mesin tidak bisa login)
app.use('/iclock', require('./src/adms'));

// Service worker harus di root agar mencakup seluruh aplikasi
app.get('/sw.js', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, p) => { if (/\.(js|css|html|webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); },
}));
app.use('/fonts', express.static(path.join(__dirname, 'node_modules', '@fontsource-variable', 'outfit', 'files'), { maxAge: '30d' }));

const api = express.Router();
app.use('/api', api);
api.use(express.json({ limit: '15mb' })); // foto KTP / swafoto dikirim sebagai base64

// Perlindungan CSRF: semua perubahan data wajib datang dari fetch aplikasi ini
api.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (req.get('X-Requested-With') !== 'fetch') return res.status(403).json({ error: 'Permintaan ditolak.' });
  next();
});

api.post('/login', auth.login);
api.post('/logout', auth.logout);
api.use(auth.requireAuth);

api.get('/me', (req, res) => {
  const s = getSettings();
  res.json({
    company: s.company_name,
    user: { name: req.user.name, role: req.user.role, isAdmin: req.user.isAdmin, isIT: !!req.user.isIT,
      employeeId: req.user.employeeId, superAdmin: req.user.superAdmin },
    defaultPassword: req.user.superAdmin && auth.isDefaultPassword(),
    pendingApprovals: approvals.pendingCount(req.user),
    // Atasan yang membawahi karyawan lapangan melihat menu Kunjungan
    fieldTeam: !req.user.isAdmin && req.user.role === 'atasan'
      ? db.prepare('SELECT COUNT(*) AS n FROM employees WHERE supervisor_id = ? AND field_work = 1 AND active = 1').get(req.user.employeeId).n : 0,
  });
});

api.get('/files/:id', files.serve);
api.use('/self', require('./src/routes/self'));
api.use('/approvals', approvals.router);
api.use('/visits', require('./src/routes/visits'));
api.use('/excel', require('./src/routes/excel'));
api.use('/', require('./src/routes/admin'));

api.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan.' }));

// Jaring pengaman: error apa pun dikirim sebagai JSON singkat, tanpa jejak kode/path server.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  const msg = err.type === 'entity.too.large' ? 'Berkas terlalu besar.'
    : err.type === 'entity.parse.failed' ? 'Format data tidak valid.'
    : status < 500 && err.message ? err.message : 'Terjadi kesalahan di server.';
  res.status(status).json({ error: msg });
});

// Jaring pengaman proses: error jaringan dari koneksi mesin (socket node-zklib) tidak boleh
// mematikan server. Dicatat di konsol, server tetap melayani.
const NET_CODES = /^(ECONNRESET|ETIMEDOUT|EPIPE|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|EADDRINUSE|ECONNABORTED|ERR_SOCKET_\w+)$/;
process.on('uncaughtException', (err) => {
  const net = NET_CODES.test(err?.code || '') || /zklib|TIMEOUT_ON|socket/i.test(`${err?.stack || err}`);
  console.error(`[${new Date().toLocaleString('id-ID')}] ${net ? 'Error koneksi mesin (server tetap jalan)' : 'Error tak tertangani'}:`, err?.message || err);
  if (!net) { console.error(err?.stack || err); process.exitCode = 1; setTimeout(() => process.exit(1), 200); }
});
process.on('unhandledRejection', (err) => {
  console.error(`[${new Date().toLocaleString('id-ID')}] Promise ditolak tanpa penanganan (server tetap jalan):`, err?.message || err);
});

app.listen(PORT, () => {
  device.scheduleAutoSync();
  console.log(`Web absensi berjalan di http://localhost:${PORT}`);
  if (getSettings().device_mode === 'demo') console.log('Mode demo aktif.');
  for (const d of device.listDevices()) {
    console.log(`Mesin: ${d.name}${d.branch ? ` (${d.branch})` : ''}  |  ${d.mode === 'tcp' ? `TCP ${d.ip}:${d.port}` : `Push/ADMS SN ${d.serial}`}${d.approved ? '' : '  |  menunggu persetujuan'}`);
  }
});
