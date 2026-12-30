// Login multi-pengguna:
//  - akun "admin" (super admin HRD, kata sandi di tabel settings)
//  - karyawan: masuk dengan ID karyawan / NIK / email + kata sandi yang diberikan admin
// Sesi disimpan di database (hash token) agar tidak hilang saat server restart.
const crypto = require('node:crypto');
const { db } = require('./db');

const DEFAULT_PASSWORD = 'admin123';
const TTL_ADMIN = 12 * 60 * 60 * 1000;
const TTL_EMPLOYEE = 30 * 24 * 60 * 60 * 1000; // aplikasi di HP: tetap masuk 30 hari

function hash(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
}
function verify(pw, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, h] = stored.split(':');
  const a = Buffer.from(h, 'hex');
  const b = crypto.scryptSync(String(pw), salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const getAdminHash = () => db.prepare("SELECT value FROM settings WHERE key = 'admin_hash'").get()?.value;
if (!getAdminHash()) db.prepare("INSERT INTO settings(key, value) VALUES ('admin_hash', ?)").run(hash(DEFAULT_PASSWORD));

function isDefaultPassword() { return verify(DEFAULT_PASSWORD, getAdminHash()); }
function setAdminPassword(pw) {
  db.prepare("UPDATE settings SET value = ? WHERE key = 'admin_hash'").run(hash(pw));
  db.prepare("DELETE FROM sessions WHERE kind = 'admin'").run();
}
function setEmployeePassword(id, pw) {
  db.prepare('UPDATE employees SET password_hash = ? WHERE id = ?').run(hash(pw), id);
  db.prepare("DELETE FROM sessions WHERE kind = 'employee' AND employee_id = ?").run(id);
}

// ---------- Pembatas percobaan login (per IP) ----------
const attempts = new Map(); // ip -> {n, until}
function tooMany(ip) {
  const a = attempts.get(ip);
  return a && a.n >= 8 && a.until > Date.now();
}
function fail(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  if (a.until < Date.now()) { a.n = 0; }
  a.n++; a.until = Date.now() + 15 * 60 * 1000;
  attempts.set(ip, a);
}

function tokenFrom(req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{48})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
function setCookie(req, res, token, ttl) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(ttl / 1000)}${secure}`);
}

function login(req, res) {
  const ip = req.ip || '';
  if (tooMany(ip)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
  const username = String(req.body?.username || '').trim();
  const pw = String(req.body?.password || '');
  if (!username || !pw) return res.status(400).json({ error: 'Isi ID dan kata sandi.' });

  let kind, employeeId = null, ttl;
  if (username.toLowerCase() === 'admin') {
    if (!verify(pw, getAdminHash())) { fail(ip); return res.status(401).json({ error: 'ID atau kata sandi salah.' }); }
    kind = 'admin'; ttl = TTL_ADMIN;
  } else {
    const emp = db.prepare(`SELECT id, password_hash FROM employees
      WHERE active = 1 AND (pin = ? OR (nik <> '' AND nik = ?) OR (email <> '' AND lower(email) = lower(?)))`)
      .get(username, username, username);
    if (!emp || !verify(pw, emp.password_hash)) { fail(ip); return res.status(401).json({ error: 'ID atau kata sandi salah.' }); }
    kind = 'employee'; employeeId = emp.id; ttl = TTL_EMPLOYEE;
  }
  attempts.delete(ip);
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions(token_hash, kind, employee_id, expires_at) VALUES (?,?,?,?)')
    .run(sha(token), kind, employeeId, Date.now() + ttl);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  setCookie(req, res, token, ttl);
  res.json({ ok: true });
}

function logout(req, res) {
  const t = tokenFrom(req);
  if (t) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(t));
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
}

// Mengisi req.user = { isAdmin, role, employeeId, name }
function requireAuth(req, res, next) {
  const t = tokenFrom(req);
  const s = t && db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha(t));
  if (!s || s.expires_at < Date.now()) {
    if (s) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(s.token_hash);
    return res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
  }
  if (s.kind === 'admin') {
    req.user = { isAdmin: true, role: 'admin', employeeId: null, name: 'Admin HRD', superAdmin: true };
  } else {
    const e = db.prepare('SELECT id, name, role, active FROM employees WHERE id = ?').get(s.employee_id);
    if (!e || !e.active) return res.status(401).json({ error: 'Akun tidak aktif.' });
    // Peran IT: membuka semua menu admin, kecuali data pribadi & gaji karyawan lain.
    req.user = { isAdmin: e.role === 'admin' || e.role === 'it', isIT: e.role === 'it', role: e.role,
      employeeId: e.id, name: e.name, superAdmin: false };
  }
  next();
}

const requireAdmin = (req, res, next) => (req.user?.isAdmin ? next() : res.status(403).json({ error: 'Khusus admin.' }));
const requireHR = (req, res, next) => (req.user?.isAdmin && !req.user.isIT ? next() : res.status(403).json({ error: 'Khusus admin HRD.' }));
const requireApprover = (req, res, next) =>
  (req.user?.isAdmin || req.user?.role === 'atasan' ? next() : res.status(403).json({ error: 'Khusus atasan.' }));
const requireEmployee = (req, res, next) =>
  (req.user?.employeeId ? next() : res.status(403).json({ error: 'Menu ini untuk akun karyawan.' }));

module.exports = {
  login, logout, requireAuth, requireAdmin, requireHR, requireApprover, requireEmployee,
  setAdminPassword, setEmployeePassword, verify, getAdminHash, isDefaultPassword,
};
