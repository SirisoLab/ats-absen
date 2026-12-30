// Portal karyawan: absen online (WFH), pengajuan, riwayat, slip gaji, profil.
const express = require('express');
const { db, getSettings, tx } = require('../db');
const auth = require('../auth');
const attendance = require('../attendance');
const payroll = require('../payroll');
const files = require('../files');
const permits = require('../permits');
const { h, bad, REQUEST_TYPES } = require('./util');
const { today, fmtDate, fmtDateTime, isValidDate, isValidMonth } = require('../time');

const router = express.Router();
router.use(auth.requireEmployee);

const me = (req) => db.prepare('SELECT * FROM employees WHERE id = ?').get(req.user.employeeId);

function onlineAllowed(emp, date) {
  const s = getSettings();
  const wfh = db.prepare(`SELECT id FROM requests WHERE employee_id = ? AND type = 'wfh' AND status = 'approved'
    AND date_from <= ? AND date_to >= ?`).get(emp.id, date, date);
  if (wfh) return { ok: true, mode: 'wfh', reason: 'WFH hari ini sudah disetujui.' };
  if (emp.field_work) return { ok: true, mode: 'lapangan', reason: 'Anda karyawan lapangan, jadi boleh absen online dari lokasi kerja.' };
  if (s.online_mode === 'all') return { ok: true, mode: 'online', reason: 'Absen online diizinkan untuk semua karyawan.' };
  return { ok: false, mode: null, reason: 'Absen online hanya untuk hari WFH yang sudah disetujui atasan, atau karyawan lapangan. Silakan absen di mesin kantor, atau ajukan WFH.' };
}

router.get('/today', h((req, res) => {
  const emp = me(req);
  const date = today();
  const s = getSettings();
  const ev = attendance.daily(date, { employeeIds: [emp.id] })[0];
  const scans = db.prepare('SELECT ts, source FROM logs WHERE pin = ? AND ts LIKE ? ORDER BY ts').all(emp.pin, `${date}%`)
    .map((r) => ({ time: r.ts.slice(11, 16), source: r.source }));
  const allowed = onlineAllowed(emp, date);
  const pending = db.prepare("SELECT COUNT(*) AS n FROM requests WHERE employee_id = ? AND status = 'pending'").get(emp.id).n;
  res.json({
    date,
    employee: { name: emp.name, pin: emp.pin, department: emp.department, position: emp.position, photo_id: emp.photo_id },
    schedule: ev?.work || null, permit: ev?.permit || null, last_scan: ev?.last_scan || null,
    status: ev?.status, in: ev?.in, out: ev?.out, late_min: ev?.late_min || 0, late_deduction: ev?.late_deduction || 0,
    wfh: !!ev?.wfh, leave: ev?.leave ? { type: ev.leave.type } : null,
    scans, online: allowed, field: !!emp.field_work,
    visits: emp.field_work ? visitsOf(emp.id, date) : [],
    require_selfie: s.require_selfie === '1', require_location: s.require_location === '1',
    pending,
  });
}));

router.post('/clock', h((req, res) => {
  const emp = me(req);
  const s = getSettings();
  const date = today();
  const allowed = onlineAllowed(emp, date);
  if (!allowed.ok) throw bad(allowed.reason, 403);

  const { lat, lng, accuracy, photo, note } = req.body || {};
  const hasLoc = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && lat !== null && lng !== null;
  if (s.require_location === '1' && !hasLoc) throw bad('Lokasi wajib diaktifkan untuk absen online.');
  if (s.require_selfie === '1' && !photo) throw bad('Swafoto wajib untuk absen online.');

  const lastOnline = db.prepare('SELECT ts FROM online_logs WHERE employee_id = ? ORDER BY id DESC LIMIT 1').get(emp.id);
  if (lastOnline && Date.now() - new Date(lastOnline.ts.replace(' ', 'T')).getTime() < 60 * 1000) {
    throw bad('Anda baru saja absen. Tunggu 1 menit.');
  }

  const ts = fmtDateTime(new Date());
  tx(() => {
    const selfieId = photo ? files.saveDataUrl(photo, { employeeId: emp.id, kind: 'selfie' }) : null;
    db.prepare("INSERT OR IGNORE INTO logs(pin, ts, source) VALUES (?, ?, 'online')").run(emp.pin, ts);
    db.prepare('INSERT INTO online_logs(employee_id, ts, lat, lng, accuracy, selfie_id, mode, note, ip) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(emp.id, ts, hasLoc ? Number(lat) : null, hasLoc ? Number(lng) : null,
        Number.isFinite(Number(accuracy)) ? Number(accuracy) : null, selfieId, allowed.mode, String(note || '').slice(0, 200), req.ip || '');
  });
  res.json({ ok: true, time: ts.slice(11, 16) });
}));

// ---------- Kunjungan (karyawan lapangan) ----------
const visitsOf = (empId, date) => db.prepare(`SELECT id, customer, purpose, started_at, ended_at, result, lat, lng, selfie_id
  FROM visits WHERE employee_id = ? AND started_at LIKE ? ORDER BY started_at`).all(empId, `${date}%`);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

router.get('/visits', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  res.json({ date, rows: visitsOf(req.user.employeeId, date) });
}));

router.post('/visits', h((req, res) => {
  const emp = me(req);
  const s = getSettings();
  if (!emp.field_work) throw bad('Fitur kunjungan khusus karyawan lapangan. Hubungi HRD.', 403);
  const date = today();
  const clockedIn = db.prepare('SELECT 1 FROM logs WHERE pin = ? AND ts LIKE ? LIMIT 1').get(emp.pin, `${date}%`);
  if (!clockedIn) throw bad('Absen masuk dulu sebelum check-in kunjungan.');
  const open = db.prepare('SELECT customer FROM visits WHERE employee_id = ? AND ended_at IS NULL').get(emp.id);
  if (open) throw bad(`Selesaikan dulu kunjungan ke ${open.customer}.`);
  const { customer, purpose, lat, lng, accuracy, photo } = req.body || {};
  const name = String(customer || '').trim();
  if (!name) throw bad('Isi nama toko / pelanggan.');
  if (num(lat) === null || num(lng) === null) throw bad('Lokasi GPS wajib untuk check-in kunjungan.');
  if (s.require_selfie === '1' && !photo) throw bad('Swafoto di lokasi wajib untuk check-in kunjungan.');
  const ts = fmtDateTime(new Date());
  const id = tx(() => {
    const selfieId = photo ? files.saveDataUrl(photo, { employeeId: emp.id, kind: 'selfie' }) : null;
    return Number(db.prepare(`INSERT INTO visits(employee_id, customer, purpose, started_at, lat, lng, accuracy, selfie_id)
      VALUES (?,?,?,?,?,?,?,?)`).run(emp.id, name.slice(0, 120), String(purpose || '').trim().slice(0, 300), ts,
      num(lat), num(lng), num(accuracy), selfieId).lastInsertRowid);
  });
  res.json({ id, time: ts.slice(11, 16) });
}));

router.post('/visits/:id/end', h((req, res) => {
  const v = db.prepare('SELECT * FROM visits WHERE id = ? AND employee_id = ?').get(Number(req.params.id), req.user.employeeId);
  if (!v) throw bad('Kunjungan tidak ditemukan.', 404);
  if (v.ended_at) throw bad('Kunjungan ini sudah selesai.');
  const { result, lat, lng } = req.body || {};
  const ts = fmtDateTime(new Date());
  db.prepare('UPDATE visits SET ended_at = ?, end_lat = ?, end_lng = ?, result = ? WHERE id = ?')
    .run(ts, num(lat), num(lng), String(result || '').trim().slice(0, 500), v.id);
  res.json({ ok: true, time: ts.slice(11, 16) });
}));

// ---------- Pengajuan ----------
router.get('/requests', h((req, res) => {
  const rows = db.prepare('SELECT * FROM requests WHERE employee_id = ? ORDER BY created_at DESC LIMIT 100').all(req.user.employeeId);
  res.json({ rows });
}));

router.post('/requests', h((req, res) => {
  const emp = me(req);
  const { type, date_from, reason, attachment, attachment_name } = req.body || {};
  const date_to = permits.isPartial(type) ? date_from : req.body?.date_to; // izin sebagian hari: satu tanggal
  if (!REQUEST_TYPES[type]) throw bad('Jenis pengajuan tidak valid.');
  if (!isValidDate(date_from) || !isValidDate(date_to)) throw bad('Tanggal tidak valid.');
  if (date_to < date_from) throw bad('Tanggal selesai tidak boleh sebelum tanggal mulai.');
  const days = (new Date(date_to) - new Date(date_from)) / 86400000 + 1;
  if (days > 31) throw bad('Maksimal 31 hari per pengajuan.');
  const back = new Date(); back.setDate(back.getDate() - 30);
  if (date_from < fmtDate(back)) throw bad('Pengajuan paling lama 30 hari ke belakang.');
  if (!String(reason || '').trim()) throw bad('Tuliskan alasan pengajuan.');
  const detail = permits.isPartial(type) ? permits.clean(emp.id, type, date_from, req.body?.detail) : '';
  if (permits.findOverlap(emp.id, type, date_from, date_to)) throw bad('Sudah ada pengajuan lain di tanggal tersebut.');

  const id = tx(() => {
    const fileId = attachment ? files.saveDataUrl(attachment, { employeeId: emp.id, kind: 'doc', name: attachment_name }) : null;
    return Number(db.prepare(`INSERT INTO requests(employee_id, type, date_from, date_to, detail, reason, attachment_id) VALUES (?,?,?,?,?,?,?)`)
      .run(emp.id, type, date_from, date_to, detail, String(reason).trim().slice(0, 500), fileId).lastInsertRowid);
  });
  res.json({ id });
}));

router.delete('/requests/:id', h((req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ? AND employee_id = ?').get(Number(req.params.id), req.user.employeeId);
  if (!r) throw bad('Pengajuan tidak ditemukan.', 404);
  if (r.status !== 'pending') throw bad('Hanya pengajuan yang menunggu persetujuan yang bisa dibatalkan.');
  db.prepare("UPDATE requests SET status = 'cancelled', decided_at = ? WHERE id = ?").run(fmtDateTime(new Date()), r.id);
  res.json({ ok: true });
}));

// ---------- Riwayat & slip ----------
router.get('/attendance', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  const r = attendance.monthly(month, { employeeIds: [req.user.employeeId] })[0];
  res.json({ month, data: r, rules: attendance.getLateRules() });
}));

router.get('/payslip', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  const r = payroll.compute(month, { employeeIds: [req.user.employeeId] })[0];
  res.json({ month, slip: r, final: month < today().slice(0, 7), company: getSettings().company_name });
}));

// ---------- Profil ----------
router.get('/profile', h((req, res) => {
  const e = me(req);
  delete e.password_hash;
  const sup = e.supervisor_id ? db.prepare('SELECT name, position FROM employees WHERE id = ?').get(e.supervisor_id) : null;
  const { shiftById, shifts } = attendance.loadShifts();
  const sh = shiftById.get(e.shift_id) || shifts[0];
  res.json({ employee: e, supervisor: sup,
    shift: sh ? { name: sh.name, days: [...sh.days].map(([dow, v]) => ({ dow, ...v })).sort((a, b) => ((a.dow + 6) % 7) - ((b.dow + 6) % 7)) } : null });
}));

router.put('/password', h((req, res) => {
  const { current, next } = req.body || {};
  const e = me(req);
  if (!auth.verify(String(current || ''), e.password_hash)) throw bad('Kata sandi lama salah.');
  if (String(next || '').length < 8) throw bad('Kata sandi baru minimal 8 karakter.');
  auth.setEmployeePassword(e.id, String(next));
  res.json({ ok: true });
}));

module.exports = router;
