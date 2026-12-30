// API khusus admin HRD.
const express = require('express');
const { db, getSettings, setSettings, tx } = require('../db');
const device = require('../device');
const attendance = require('../attendance');
const payroll = require('../payroll');
const files = require('../files');
const auth = require('../auth');
const { h, bad, int } = require('./util');
const { today, isValidDate, isValidMonth, fmtDate } = require('../time');

const router = express.Router();
router.use(auth.requireAdmin);

// ---------- Dashboard ----------
router.get('/dashboard', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  const rows = attendance.daily(date);
  const count = (st) => rows.filter((r) => st.includes(r.status)).length;

  const trend = [];
  const d = new Date(`${date}T00:00:00`);
  for (let i = 0; trend.length < 14 && i < 40; i++) {
    const dd = new Date(d); dd.setDate(d.getDate() - i);
    const ds = fmtDate(dd);
    if (!attendance.isAnyWorkDay(ds)) continue;
    const day = attendance.daily(ds).filter((r) => r.shift);
    const present = day.filter((r) => r.status === 'hadir' || r.status === 'terlambat').length;
    const late = day.filter((r) => r.status === 'terlambat').length;
    trend.unshift({ date: ds, total: day.length, present, late });
  }

  const monthRows = attendance.monthly(date.slice(0, 7));
  const sum = (k) => monthRows.reduce((n, r) => n + r[k], 0);
  const month = { workdays: sum('workdays'), hadir: sum('hadir'), terlambat: sum('terlambat'),
    leave: sum('izin') + sum('sakit') + sum('cuti') + sum('dinas'), alpa: sum('alpa'),
    late_deduction: sum('late_deduction') };
  month.ontime = month.hadir - month.terlambat;
  month.rate = month.workdays ? Math.round((month.hadir / month.workdays) * 100) : 0;

  const star = monthRows.filter((r) => r.workdays > 0)
    .map((r) => ({ name: r.name, department: r.department, pin: r.pin, ontime: r.hadir - r.terlambat,
      late_min: r.late_min, rate: Math.round(((r.hadir - r.terlambat) / r.workdays) * 100) }))
    .sort((a, b) => b.ontime - a.ontime || a.late_min - b.late_min)[0] || null;

  const checkedIn = rows.filter((r) => r.in).sort((a, b) => a.in.localeCompare(b.in))
    .map((r) => ({ name: r.name, department: r.department, in: r.in, out: r.out, status: r.status,
      late_min: r.late_min, wfh: r.wfh, online: r.online }));
  const todayShift = rows.find((r) => r.shift)?.shift || null;
  const scansToday = db.prepare('SELECT COUNT(*) AS n FROM logs WHERE ts LIKE ?').get(`${date}%`).n;
  const wfhToday = rows.filter((r) => r.wfh).length;

  res.json({
    date, month, star, checkedIn, scansToday, wfhToday, shift: todayShift,
    total: rows.filter((r) => r.shift || r.in).length,
    hadir: count(['hadir']), terlambat: count(['terlambat']),
    izin: count(['izin', 'sakit', 'cuti', 'dinas']), belum: count(['belum', 'alpa']),
    late: rows.filter((r) => r.status === 'terlambat').sort((a, b) => b.late_min - a.late_min).slice(0, 5),
    missing: rows.filter((r) => r.status === 'belum' || r.status === 'alpa').slice(0, 8),
    trend, device: device.status(),
  });
}));

// ---------- Kehadiran ----------
router.get('/attendance', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  res.json({ date, rows: attendance.daily(date) });
}));

router.get('/logs', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  const rows = db.prepare(`
    SELECT l.id, l.pin, l.ts, l.source, e.name, e.id AS employee_id,
      o.lat, o.lng, o.accuracy, o.selfie_id, o.mode, o.note
    FROM logs l
    LEFT JOIN employees e ON e.pin = l.pin
    LEFT JOIN online_logs o ON o.employee_id = e.id AND o.ts = l.ts
    WHERE l.ts LIKE ? ORDER BY l.ts DESC`).all(`${date}%`);
  res.json({ date, rows });
}));

const LEAVE_TYPES = ['izin', 'sakit', 'cuti', 'dinas'];
router.post('/leaves', h((req, res) => {
  const { employee_id, date, type, note, has_document } = req.body || {};
  if (!isValidDate(date)) throw bad('Tanggal tidak valid.');
  if (!LEAVE_TYPES.includes(type)) throw bad('Jenis keterangan tidak valid.');
  db.prepare(`INSERT INTO leaves(employee_id, date, type, note, has_document) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(employee_id, date) DO UPDATE SET type = excluded.type, note = excluded.note, has_document = excluded.has_document`)
    .run(Number(employee_id), date, type, String(note || '').slice(0, 200), has_document ? 1 : 0);
  res.json({ ok: true });
}));
router.delete('/leaves/:id', h((req, res) => {
  db.prepare('DELETE FROM leaves WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
}));

// ---------- Karyawan ----------
router.get('/employees', h((req, res) => {
  const rows = db.prepare(`
    SELECT e.id, e.pin, e.nik, e.name, e.department, e.position, e.shift_id, e.active, e.role, e.phone,
      e.employment_status, e.photo_id, e.supervisor_id, e.salary_basic, e.field_work,
      (e.password_hash IS NOT NULL) AS has_password,
      s.name AS shift_name, sup.name AS supervisor_name,
      (SELECT MAX(ts) FROM logs WHERE pin = e.pin) AS last_scan
    FROM employees e
    LEFT JOIN shifts s ON s.id = e.shift_id
    LEFT JOIN employees sup ON sup.id = e.supervisor_id
    ORDER BY e.active DESC, e.name COLLATE NOCASE`).all();
  res.json({ rows });
}));

router.get('/employees/:id', h((req, res) => {
  const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(req.params.id));
  if (!e) throw bad('Karyawan tidak ditemukan.', 404);
  e.has_password = !!e.password_hash;
  delete e.password_hash;
  res.json({ employee: e });
}));

const TEXT_FIELDS = ['name', 'department', 'position', 'nik', 'birth_place', 'birth_date', 'gender', 'religion',
  'marital_status', 'address', 'phone', 'email', 'join_date', 'employment_status', 'bank_name', 'bank_account',
  'bank_holder', 'npwp', 'bpjs_kes', 'bpjs_tk', 'emergency_name', 'emergency_phone', 'notes'];
const MONEY_FIELDS = ['salary_basic', 'allow_position', 'allow_transport', 'allow_meal', 'allow_other'];

function cleanEmployee(b, id = null) {
  const v = {};
  v.pin = String(b.pin || '').trim();
  if (!v.pin) throw bad('ID karyawan (ID mesin) wajib diisi.');
  if (!/^[0-9A-Za-z]{1,24}$/.test(v.pin)) throw bad('ID karyawan hanya boleh huruf/angka.');
  for (const f of TEXT_FIELDS) v[f] = String(b[f] ?? '').trim().slice(0, f === 'address' || f === 'notes' ? 500 : 120);
  if (!v.name) throw bad('Nama wajib diisi.');
  if (v.nik && !/^\d{16}$/.test(v.nik)) throw bad('NIK KTP harus 16 digit angka.');
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) throw bad('Format email tidak valid.');
  for (const f of ['birth_date', 'join_date']) if (v[f] && !isValidDate(v[f])) throw bad('Format tanggal tidak valid.');
  for (const f of MONEY_FIELDS) { v[f] = int(b[f]); if (v[f] < 0) throw bad('Nominal gaji tidak boleh negatif.'); }
  v.shift_id = b.shift_id ? Number(b.shift_id) : null;
  v.supervisor_id = b.supervisor_id ? Number(b.supervisor_id) : null;
  if (id && v.supervisor_id === Number(id)) throw bad('Atasan tidak boleh dirinya sendiri.');
  v.role = ['karyawan', 'atasan', 'admin'].includes(b.role) ? b.role : 'karyawan';
  v.active = b.active === false || b.active === 0 || b.active === '0' ? 0 : 1;
  v.field_work = b.field_work === true || b.field_work === 1 || b.field_work === '1' || b.field_work === 'on' ? 1 : 0;
  return v;
}

function saveEmployee(id, b) {
  const v = cleanEmployee(b, id);
  const cols = Object.keys(v);
  try {
    return tx(() => {
      let empId = id;
      if (id) {
        db.prepare(`UPDATE employees SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => v[c]), id);
      } else {
        empId = Number(db.prepare(`INSERT INTO employees(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
          .run(...cols.map((c) => v[c])).lastInsertRowid);
      }
      const cur = db.prepare('SELECT photo_id, ktp_id FROM employees WHERE id = ?').get(empId);
      for (const [field, kind] of [['photo', 'photo'], ['ktp', 'ktp']]) {
        if (b[`${field}_data`]) {
          const fid = files.saveDataUrl(b[`${field}_data`], { employeeId: empId, kind });
          files.removeFile(cur[`${field}_id`]);
          db.prepare(`UPDATE employees SET ${field}_id = ? WHERE id = ?`).run(fid, empId);
        } else if (b[`${field}_remove`]) {
          files.removeFile(cur[`${field}_id`]);
          db.prepare(`UPDATE employees SET ${field}_id = NULL WHERE id = ?`).run(empId);
        }
      }
      if (b.password) {
        if (String(b.password).length < 8) throw bad('Kata sandi minimal 8 karakter.');
        auth.setEmployeePassword(empId, String(b.password));
      }
      return empId;
    });
  } catch (e) {
    if (/UNIQUE/.test(e.message)) throw bad(/nik/i.test(e.message) ? 'NIK sudah dipakai karyawan lain.' : 'ID karyawan sudah dipakai.');
    throw e;
  }
}

router.post('/employees', h((req, res) => res.json({ id: saveEmployee(null, req.body || {}) })));
router.put('/employees/:id', h((req, res) => res.json({ id: saveEmployee(Number(req.params.id), req.body || {}) })));
router.delete('/employees/:id', h((req, res) => {
  const id = Number(req.params.id);
  for (const f of db.prepare('SELECT id FROM files WHERE employee_id = ?').all(id)) files.removeFile(f.id);
  db.prepare('UPDATE employees SET supervisor_id = NULL WHERE supervisor_id = ?').run(id);
  db.prepare('DELETE FROM employees WHERE id = ?').run(id);
  res.json({ ok: true });
}));

router.post('/employees/import-device', h(async (req, res) => {
  if (getSettings().device_mode !== 'tcp') throw bad('Impor dari mesin hanya tersedia di mode TCP/IP.');
  const users = await device.fetchDeviceUsers();
  const ins = db.prepare('INSERT OR IGNORE INTO employees(pin, name, shift_id) VALUES (?, ?, (SELECT MIN(id) FROM shifts))');
  const added = tx(() => users.reduce((n, u) => n + Number(ins.run(u.pin, u.name || `Pengguna ${u.pin}`).changes), 0));
  res.json({ found: users.length, added });
}));

router.get('/employees-unknown-pins', h((req, res) => {
  const rows = db.prepare(`SELECT pin, COUNT(*) AS scans, MAX(ts) AS last_scan FROM logs
    WHERE pin NOT IN (SELECT pin FROM employees) GROUP BY pin ORDER BY last_scan DESC`).all();
  res.json({ rows });
}));

// ---------- Shift & jadwal per hari ----------
router.get('/shifts', h((req, res) => {
  const { shifts } = attendance.loadShifts();
  res.json({ rows: shifts.map((s) => ({ id: s.id, name: s.name, late_tolerance: s.late_tolerance,
    days: [...s.days].map(([dow, v]) => ({ dow, start: v.start, end: v.end })) })) });
}));
function cleanShift(b) {
  const re = /^([01]\d|2[0-3]):[0-5]\d$/;
  const name = String(b.name || '').trim();
  if (!name) throw bad('Nama shift wajib diisi.');
  const days = (Array.isArray(b.days) ? b.days : []).filter((d) => d && Number(d.dow) >= 0 && Number(d.dow) <= 6);
  if (!days.length) throw bad('Pilih minimal satu hari kerja.');
  for (const d of days) {
    if (!re.test(d.start) || !re.test(d.end)) throw bad('Format jam harus HH:MM.');
    if (d.end <= d.start) throw bad('Jam pulang harus setelah jam masuk.');
  }
  return { name, tol: Math.max(0, Math.min(120, int(b.late_tolerance))), days };
}
function writeDays(id, days) {
  db.prepare('DELETE FROM shift_days WHERE shift_id = ?').run(id);
  const ins = db.prepare('INSERT INTO shift_days(shift_id, dow, start_time, end_time) VALUES (?,?,?,?)');
  for (const d of days) ins.run(id, Number(d.dow), d.start, d.end);
}
router.post('/shifts', h((req, res) => {
  const v = cleanShift(req.body || {});
  const id = tx(() => {
    const id = Number(db.prepare('INSERT INTO shifts(name, start_time, end_time, late_tolerance) VALUES (?,?,?,?)')
      .run(v.name, v.days[0].start, v.days[0].end, v.tol).lastInsertRowid);
    writeDays(id, v.days); return id;
  });
  res.json({ id });
}));
router.put('/shifts/:id', h((req, res) => {
  const v = cleanShift(req.body || {});
  const id = Number(req.params.id);
  tx(() => {
    db.prepare('UPDATE shifts SET name=?, start_time=?, end_time=?, late_tolerance=? WHERE id=?')
      .run(v.name, v.days[0].start, v.days[0].end, v.tol, id);
    writeDays(id, v.days);
  });
  res.json({ ok: true });
}));
router.delete('/shifts/:id', h((req, res) => {
  if (db.prepare('SELECT COUNT(*) AS n FROM shifts').get().n <= 1) throw bad('Minimal harus ada satu shift.');
  db.prepare('DELETE FROM shifts WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
}));

// ---------- Master potongan telat ----------
router.get('/late-rules', h((req, res) => res.json({ rows: attendance.getLateRules() })));
router.put('/late-rules', h((req, res) => {
  const rows = (Array.isArray(req.body?.rows) ? req.body.rows : []).map((r) => ({
    from_min: int(r.from_min), to_min: r.to_min === '' || r.to_min == null ? null : int(r.to_min), amount: int(r.amount),
  })).sort((a, b) => a.from_min - b.from_min);
  rows.forEach((r, i) => {
    if (r.from_min < 1) throw bad('Menit telat mulai dari 1.');
    if (r.to_min != null && r.to_min < r.from_min) throw bad(`Baris ${i + 1}: batas akhir harus ≥ batas awal.`);
    if (r.amount < 0) throw bad('Nominal potongan tidak boleh negatif.');
    const next = rows[i + 1];
    if (next && (r.to_min == null || next.from_min <= r.to_min)) throw bad('Rentang menit tidak boleh tumpang tindih.');
  });
  tx(() => {
    db.prepare('DELETE FROM late_rules').run();
    const ins = db.prepare('INSERT INTO late_rules(from_min, to_min, amount) VALUES (?,?,?)');
    for (const r of rows) ins.run(r.from_min, r.to_min, r.amount);
  });
  res.json({ rows: attendance.getLateRules() });
}));

// ---------- Laporan ----------
router.get('/report', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  res.json({ month, rows: attendance.monthly(month) });
}));

const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function sendCsv(res, name, lines) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send('\uFEFF' + lines.map((l) => l.map(csvEsc).join(';')).join('\r\n'));
}

router.get('/report.csv', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  const rows = attendance.monthly(month);
  const days = rows[0]?.days.map((d) => d.date.slice(8)) || [];
  const code = { alpa: 'A', izin: 'I', sakit: 'S', cuti: 'C', dinas: 'D', libur: 'L' };
  sendCsv(res, `rekap-absensi-${month}.csv`, [
    ['ID', 'Nama', 'Departemen', 'Hari Kerja', 'Hadir', 'WFH', 'Terlambat', 'Total Telat (menit)', 'Potongan Telat',
      'Pulang Awal', 'Izin', 'Sakit', 'Cuti', 'Dinas', 'Alpa', 'Tanpa Surat', 'Potongan Tidak Masuk', ...days],
    ...rows.map((r) => [r.pin, r.name, r.department, r.workdays, r.hadir, r.wfh, r.terlambat, r.late_min, r.late_deduction,
      r.pulang_awal, r.izin, r.sakit, r.cuti, r.dinas, r.alpa, r.nodoc, r.absent_deduction + r.nodoc_deduction,
      ...r.days.map((d) => (d.in ? `${d.in}-${d.out || ''}` : code[d.status] || ''))]),
  ]);
}));

// ---------- Penggajian ----------
router.get('/payroll', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  res.json({ month, rows: payroll.compute(month), company: getSettings().company_name });
}));
router.post('/payroll/adjustments', h((req, res) => {
  const { employee_id, month, kind, label, amount } = req.body || {};
  if (!isValidMonth(month)) throw bad('Bulan tidak valid.');
  if (![...payroll.ADD_KINDS, ...payroll.SUB_KINDS].includes(kind)) throw bad('Jenis tidak valid.');
  const amt = int(amount);
  if (amt <= 0) throw bad('Nominal harus lebih dari 0.');
  db.prepare('INSERT INTO payroll_adjustments(employee_id, month, kind, label, amount) VALUES (?,?,?,?,?)')
    .run(Number(employee_id), month, kind, String(label || '').trim().slice(0, 80), amt);
  res.json({ ok: true });
}));
router.delete('/payroll/adjustments/:id', h((req, res) => {
  db.prepare('DELETE FROM payroll_adjustments WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
}));
router.get('/payroll.csv', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  const rows = payroll.compute(month);
  sendCsv(res, `penggajian-${month}.csv`, [
    ['ID', 'Nama', 'Departemen', 'Jabatan', 'Rekening', 'Gaji Pokok', 'Tunjangan', 'Bonus/Lembur', 'Pendapatan Kotor',
      'Potongan Telat', 'Potongan Tidak Masuk', 'Potongan Lain', 'Total Potongan', 'Gaji Bersih'],
    ...rows.map((r) => [r.pin, r.name, r.department, r.position, r.bank, r.basic, r.allowances, r.bonus, r.gross,
      r.late_deduction, r.absent_deduction, r.other_deduction, r.deductions_total, r.net]),
  ]);
}));

// ---------- Mesin ----------
router.get('/device/status', (req, res) => res.json(device.status()));
router.post('/device/test', h(async (req, res) => res.json(await device.testConnection())));
router.post('/device/sync', h(async (req, res) => res.json(await device.syncNow())));
router.get('/device/history', h((req, res) => {
  res.json({ rows: db.prepare('SELECT * FROM sync_history ORDER BY id DESC LIMIT 20').all() });
}));

// ---------- Pengaturan ----------
router.get('/settings', (req, res) => res.json(getSettings()));
router.put('/settings', h((req, res) => {
  const b = { ...(req.body || {}) };
  if (b.device_ip && !/^(\d{1,3}\.){3}\d{1,3}$/.test(b.device_ip)) throw bad('Alamat IP mesin tidak valid.');
  if (b.device_mode && !['tcp', 'adms', 'demo'].includes(b.device_mode)) throw bad('Mode tidak valid.');
  if (b.online_mode && !['wfh', 'all'].includes(b.online_mode)) throw bad('Mode absen online tidak valid.');
  for (const k of ['deduct_absent_per_day', 'deduct_nodoc_per_day']) if (k in b) b[k] = Math.max(0, int(b[k]));
  for (const k of ['require_selfie', 'require_location']) if (k in b) b[k] = b[k] === true || b[k] === '1' ? '1' : '0';
  setSettings(b);
  device.scheduleAutoSync();
  res.json(getSettings());
}));
router.put('/password', h((req, res) => {
  if (!req.user.superAdmin) throw bad('Hanya akun admin utama.');
  const { current, next } = req.body || {};
  if (!auth.verify(String(current || ''), auth.getAdminHash())) throw bad('Kata sandi lama salah.');
  if (String(next || '').length < 8) throw bad('Kata sandi baru minimal 8 karakter.');
  auth.setAdminPassword(String(next));
  res.json({ ok: true });
}));
router.post('/demo/seed', h((req, res) => res.json({ ok: true, logs: require('../demo').seed() })));

module.exports = router;
