// Penyimpanan berkas: foto profil, foto KTP, surat dokter, swafoto absen.
// Berkas tidak bisa diakses publik; hanya lewat /api/files/:id dengan cek izin.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, uploadDir } = require('./db');

const MAX = 6 * 1024 * 1024;
const TYPES = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  'image/png': { ext: 'png', magic: (b) => b[0] === 0x89 && b[1] === 0x50 },
  'image/webp': { ext: 'webp', magic: (b) => b.slice(8, 12).toString() === 'WEBP' },
  'application/pdf': { ext: 'pdf', magic: (b) => b.slice(0, 4).toString() === '%PDF' },
};

const bad = (m) => Object.assign(new Error(m), { status: 400 });

// data = "data:image/jpeg;base64,...."
function saveDataUrl(dataUrl, { employeeId, kind, name = '' }) {
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!m) throw bad('Format berkas tidak dikenali.');
  const mime = m[1].toLowerCase();
  const t = TYPES[mime];
  if (!t) throw bad('Hanya foto (JPG/PNG/WEBP) atau PDF yang diterima.');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw bad('Berkas kosong.');
  if (buf.length > MAX) throw bad('Ukuran berkas maksimal 6 MB.');
  if (!t.magic(buf)) throw bad('Isi berkas tidak sesuai jenisnya.');
  const file = `${crypto.randomBytes(16).toString('hex')}.${t.ext}`;
  fs.writeFileSync(path.join(uploadDir, file), buf);
  const r = db.prepare('INSERT INTO files(employee_id, kind, path, mime, size, original_name) VALUES (?,?,?,?,?,?)')
    .run(employeeId ?? null, kind, file, mime, buf.length, String(name).slice(0, 120));
  return Number(r.lastInsertRowid);
}

function removeFile(id) {
  if (!id) return;
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  if (!f) return;
  try { fs.unlinkSync(path.join(uploadDir, f.path)); } catch {}
  db.prepare('DELETE FROM files WHERE id = ?').run(id);
}

// Siapa boleh melihat: admin HRD; pemilik; atasan langsung pemilik;
// IT hanya foto profil & swafoto absen (bukan KTP atau surat dokter/lampiran).
function canView(user, file) {
  if (user.isAdmin && !user.isIT) return true;
  if (!user.employeeId) return false;
  if (file.employee_id === user.employeeId) return true;
  if (user.isIT) return ['photo', 'selfie'].includes(file.kind);
  if (user.role === 'atasan') {
    const emp = db.prepare('SELECT supervisor_id FROM employees WHERE id = ?').get(file.employee_id);
    return emp?.supervisor_id === user.employeeId && ['doc', 'selfie'].includes(file.kind);
  }
  return false;
}

function serve(req, res) {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(Number(req.params.id));
  if (!f || !canView(req.user, f)) return res.status(404).json({ error: 'Berkas tidak ditemukan.' });
  res.setHeader('Content-Type', f.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', `inline; filename="${f.kind}-${f.id}.${TYPES[f.mime]?.ext || 'bin'}"`);
  fs.createReadStream(path.join(uploadDir, f.path)).on('error', () => res.status(404).end()).pipe(res);
}

module.exports = { saveDataUrl, removeFile, serve };
