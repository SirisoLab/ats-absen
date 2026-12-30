// API khusus admin HRD.
const express = require('express');
const { db, getSettings, setSettings, tx } = require('../db');
const device = require('../device');
const attendance = require('../attendance');
const payroll = require('../payroll');
const files = require('../files');
const auth = require('../auth');
const { h, bad, int, dateRange } = require('./util');
const { cleanEmployee, PRIVATE_FIELDS, guardItEdit } = require('../employees');
const { today, isValidDate, isValidMonth, fmtDate, fmtDateTime } = require('../time');

const router = express.Router();
router.use(auth.requireAdmin);

// Peran IT tidak melihat nominal potongan (bagian dari gaji). Nilainya dinolkan di respons.
const MONEY_KEYS = new Set(['late_deduction', 'day_deduction', 'absent_deduction', 'nodoc_deduction', 'half_deduction']);
function hideMoney(user, obj) {
  if (!user?.isIT) return obj;
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (MONEY_KEYS.has(k)) o[k] = 0; else walk(o[k]); }
  };
  walk(obj);
  return obj;
}
// Penggajian & rekap bernominal: hanya admin HRD.
router.use(['/payroll', '/payroll.csv', '/report.csv'], auth.requireHR);

function stripPrivate(user, e) {
  if (!user?.isIT || !e) return e;
  for (const f of PRIVATE_FIELDS) delete e[f];
  return e;
}

// ---------- Dashboard ----------
// ?branch=<id> | none → hanya karyawan cabang itu
const branchOpt = (req) => {
  const b = String(req.query.branch || '');
  return b === 'none' ? { branchId: 'none' } : /^\d+$/.test(b) ? { branchId: Number(b) } : {};
};

router.get('/dashboard', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  const bo = branchOpt(req);
  const rows = attendance.daily(date, bo);
  const count = (st) => rows.filter((r) => st.includes(r.status)).length;

  const trend = [];
  const d = new Date(`${date}T00:00:00`);
  for (let i = 0; trend.length < 14 && i < 40; i++) {
    const dd = new Date(d); dd.setDate(d.getDate() - i);
    const ds = fmtDate(dd);
    if (!attendance.isAnyWorkDay(ds)) continue;
    const day = attendance.daily(ds, bo).filter((r) => r.shift);
    const present = day.filter((r) => r.status === 'hadir' || r.status === 'terlambat').length;
    const late = day.filter((r) => r.status === 'terlambat').length;
    trend.unshift({ date: ds, total: day.length, present, late });
  }

  const monthRows = attendance.monthly(date.slice(0, 7), bo);
  const sum = (k) => monthRows.reduce((n, r) => n + r[k], 0);
  const month = { workdays: sum('workdays'), hadir: sum('hadir'), terlambat: sum('terlambat'),
    leave: sum('izin') + sum('sakit') + sum('cuti') + sum('dinas'), alpa: sum('alpa'),
    late_deduction: sum('late_deduction') };
  month.ontime = Math.max(0, sum('hadir_kerja') - month.terlambat);
  month.rate = month.workdays ? Math.min(100, Math.round((sum('hadir_kerja') / month.workdays) * 100)) : 0;

  // Paling disiplin: hari tepat waktu di hari kerja terjadwal (scan di hari libur tidak dihitung),
  // lalu persentase terhadap hari kerja, lalu total menit telat paling sedikit.
  const star = monthRows.filter((r) => r.workdays > 0)
    .map((r) => {
      const ontime = Math.max(0, r.hadir_kerja - r.terlambat);
      return { name: r.name, department: r.department, branch: r.branch, pin: r.pin, ontime,
        late_min: r.late_min, rate: Math.min(100, Math.round((ontime / r.workdays) * 100)) };
    })
    .sort((a, b) => b.rate - a.rate || b.ontime - a.ontime || a.late_min - b.late_min)[0] || null;

  const checkedIn = rows.filter((r) => r.in).sort((a, b) => a.in.localeCompare(b.in))
    .map((r) => ({ name: r.name, department: r.department, in: r.in, out: r.out, status: r.status,
      late_min: r.late_min, wfh: r.wfh, online: r.online }));
  const todayShift = rows.find((r) => r.shift)?.shift || null;
  const scansToday = db.prepare('SELECT COUNT(*) AS n FROM logs WHERE ts LIKE ?').get(`${date}%`).n;
  const wfhToday = rows.filter((r) => r.wfh).length;

  res.json(hideMoney(req.user, {
    date, month, star, checkedIn, scansToday, wfhToday, shift: todayShift, holiday: rows.find((r) => r.holiday)?.holiday || '',
    total: rows.filter((r) => r.shift || r.in).length,
    hadir: count(['hadir']), terlambat: count(['terlambat']),
    izin: count(['izin', 'sakit', 'cuti', 'dinas']), belum: count(['belum', 'alpa']),
    late: rows.filter((r) => r.status === 'terlambat').sort((a, b) => b.late_min - a.late_min).slice(0, 5),
    missing: rows.filter((r) => r.status === 'belum' || r.status === 'alpa').slice(0, 8),
    trend, device: device.status(),
  }));
}));

// ---------- Kehadiran ----------
router.get('/attendance', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  res.json(hideMoney(req.user, { date, rows: attendance.daily(date, branchOpt(req)) }));
}));

router.get('/logs', h((req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : today();
  const bo = branchOpt(req);
  const where = bo.branchId === 'none' ? 'AND e.branch_id IS NULL' : bo.branchId ? 'AND e.branch_id = ?' : '';
  const rows = db.prepare(`
    SELECT l.id, l.pin, l.ts, l.source, e.name, e.id AS employee_id,
      o.lat, o.lng, o.accuracy, o.selfie_id, o.mode, o.note,
      d.name AS device, db.name AS device_branch
    FROM logs l
    LEFT JOIN employees e ON e.pin = l.pin
    LEFT JOIN online_logs o ON o.employee_id = e.id AND o.ts = l.ts
    LEFT JOIN devices d ON d.id = l.device_id
    LEFT JOIN branches db ON db.id = d.branch_id
    WHERE l.ts LIKE ? ${where} ORDER BY l.ts DESC`).all(`${date}%`, ...(typeof bo.branchId === 'number' ? [bo.branchId] : []));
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
// Izin telat / setengah hari yang dicatat HRD langsung
router.post('/permits', h((req, res) => {
  const { employee_id, date, type, detail, note } = req.body || {};
  if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(Number(employee_id))) throw bad('Karyawan tidak ditemukan.', 404);
  res.json({ id: permits.record(Number(employee_id), type, date, detail, note, req.user.name) });
}));
router.delete('/permits/:id', h((req, res) => {
  const r = db.prepare("UPDATE requests SET status = 'cancelled', approver_name = ?, decided_at = ? WHERE id = ? AND type IN ('telat','setengah') AND status = 'approved'")
    .run(req.user.name, fmtDateTime(new Date()), Number(req.params.id));
  if (!r.changes) throw bad('Izin tidak ditemukan.', 404);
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
      e.employment_status, e.photo_id, e.supervisor_id, e.salary_basic, e.field_work, e.branch_id,
      (e.password_hash IS NOT NULL) AS has_password,
      s.name AS shift_name, sup.name AS supervisor_name, b.name AS branch,
      (SELECT MAX(ts) FROM logs WHERE pin = e.pin) AS last_scan
    FROM employees e
    LEFT JOIN shifts s ON s.id = e.shift_id
    LEFT JOIN employees sup ON sup.id = e.supervisor_id
    LEFT JOIN branches b ON b.id = e.branch_id
    ORDER BY e.active DESC, e.name COLLATE NOCASE`).all();
  if (req.user.isIT) for (const r of rows) { delete r.nik; delete r.phone; delete r.salary_basic; }
  res.json({ rows });
}));

router.get('/employees/:id', h((req, res) => {
  const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(req.params.id));
  if (!e) throw bad('Karyawan tidak ditemukan.', 404);
  e.has_password = !!e.password_hash;
  delete e.password_hash;
  res.json({ employee: stripPrivate(req.user, e), restricted: !!req.user.isIT });
}));


function saveEmployee(id, b, user) {
  const existing = id ? db.prepare('SELECT * FROM employees WHERE id = ?').get(id) : null;
  if (id && !existing) throw bad('Karyawan tidak ditemukan.', 404);
  if (user?.isIT) {
    // IT tidak boleh membaca/mengubah data pribadi & gaji: pakai nilai yang tersimpan, abaikan isian dari form.
    b = { ...b };
    for (const f of PRIVATE_FIELDS) b[f] = existing ? existing[f] : undefined;
    delete b.ktp_data; delete b.ktp_remove;
  }
  const v = cleanEmployee(b, id);
  guardItEdit(user, existing, v);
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

router.post('/employees', h((req, res) => res.json({ id: saveEmployee(null, req.body || {}, req.user) })));
router.put('/employees/:id', h((req, res) => res.json({ id: saveEmployee(Number(req.params.id), req.body || {}, req.user) })));
router.delete('/employees/:id', h((req, res) => {
  const id = Number(req.params.id);
  guardItEdit(req.user, db.prepare('SELECT role FROM employees WHERE id = ?').get(id), null);
  for (const f of db.prepare('SELECT id FROM files WHERE employee_id = ?').all(id)) files.removeFile(f.id);
  db.prepare('UPDATE employees SET supervisor_id = NULL WHERE supervisor_id = ?').run(id);
  db.prepare('DELETE FROM employees WHERE id = ?').run(id);
  res.json({ ok: true });
}));

router.post('/employees/import-device', h(async (req, res) => {
  if (getSettings().device_mode === 'demo') throw bad('Impor dari mesin tidak tersedia di mode demo.');
  const users = await device.fetchDeviceUsers(req.body?.device_id ? Number(req.body.device_id) : null);
  const ins = db.prepare('INSERT OR IGNORE INTO employees(pin, name, shift_id, branch_id) VALUES (?, ?, (SELECT MIN(id) FROM shifts), ?)');
  const added = tx(() => users.reduce((n, u) => n + Number(ins.run(u.pin, u.name || `Pengguna ${u.pin}`, u.branch_id ?? null).changes), 0));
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
router.post('/shifts', h((req, res) => {
  const v = attendance.cleanShift(req.body || {});
  res.json({ id: tx(() => attendance.saveShift(null, v)) });
}));
router.put('/shifts/:id', h((req, res) => {
  const v = attendance.cleanShift(req.body || {});
  tx(() => attendance.saveShift(Number(req.params.id), v));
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
  const rows = attendance.cleanLateRules(req.body?.rows);
  tx(() => attendance.replaceLateRules(rows));
  res.json({ rows: attendance.getLateRules() });
}));

// ---------- Laporan ----------
router.get('/report', h((req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : today().slice(0, 7);
  res.json(hideMoney(req.user, { month, rows: attendance.monthly(month, branchOpt(req)) }));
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
      'Tanpa Scan Pulang', 'Izin Telat', 'Izin Setengah Hari', 'Izin', 'Sakit', 'Cuti', 'Dinas', 'Alpa', 'Tanpa Surat', 'Potongan Tidak Masuk', ...days],
    ...rows.map((r) => [r.pin, r.name, r.department, r.workdays, r.hadir, r.wfh, r.terlambat, r.late_min, r.late_deduction,
      r.tanpa_pulang, r.izin_telat, r.setengah, r.izin, r.sakit, r.cuti, r.dinas, r.alpa, r.nodoc, r.absent_deduction + r.nodoc_deduction + r.half_deduction,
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
const optId = (v) => (v ? Number(v) : null);
router.get('/device/status', (req, res) => res.json(device.status()));
router.post('/device/test', h(async (req, res) => res.json(await device.testConnection(optId(req.body?.device_id)))));
router.post('/device/sync', h(async (req, res) => res.json(await device.syncNow(optId(req.body?.device_id)))));
router.get('/device/history', h((req, res) => {
  const id = optId(req.query.device_id);
  res.json({ rows: db.prepare(`SELECT h.*, d.name AS device FROM sync_history h LEFT JOIN devices d ON d.id = h.device_id
    ${id ? 'WHERE h.device_id = ?' : ''} ORDER BY h.id DESC LIMIT 30`).all(...(id ? [id] : [])) });
}));

const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
function cleanDevice(b, existing) {
  const v = {
    name: String(b.name ?? existing?.name ?? '').trim().slice(0, 60),
    serial: String(b.serial ?? existing?.serial ?? '').trim().toUpperCase().slice(0, 32),
    branch_id: 'branch_id' in b ? optId(b.branch_id) : existing?.branch_id ?? null,
    mode: b.mode ?? existing?.mode ?? 'tcp',
    ip: String(b.ip ?? existing?.ip ?? '').trim(),
    port: int(b.port ?? existing?.port ?? 4370) || 4370,
    approved: 'approved' in b ? (b.approved ? 1 : 0) : existing?.approved ?? 1,
  };
  if (!v.name) throw bad('Nama mesin wajib diisi.');
  if (!['tcp', 'adms'].includes(v.mode)) throw bad('Mode mesin tidak valid.');
  if (v.serial && !/^[A-Z0-9_-]{4,32}$/.test(v.serial)) throw bad('Nomor seri hanya huruf/angka.');
  if (v.mode === 'tcp' && !IP_RE.test(v.ip)) throw bad('Alamat IP mesin tidak valid.');
  if (v.mode === 'adms' && !v.serial) throw bad('Mesin Push/ADMS wajib diisi nomor serinya (label SN di mesin).');
  if (v.port < 1 || v.port > 65535) throw bad('Port tidak valid.');
  if (v.branch_id && !db.prepare('SELECT 1 FROM branches WHERE id = ?').get(v.branch_id)) throw bad('Cabang tidak ditemukan.');
  return v;
}
const saveErr = (e) => { if (/UNIQUE/.test(e.message)) throw bad('Nomor seri sudah dipakai mesin lain.'); throw e; };

router.post('/devices', h((req, res) => {
  const v = cleanDevice(req.body || {}, null);
  try {
    const id = db.prepare('INSERT INTO devices(name, serial, branch_id, mode, ip, port, approved) VALUES (?,?,?,?,?,?,?)')
      .run(v.name, v.serial, v.branch_id, v.mode, v.ip, v.port, 1).lastInsertRowid;
    device.scheduleAutoSync();
    res.json({ id: Number(id) });
  } catch (e) { saveErr(e); }
}));
router.put('/devices/:id', h((req, res) => {
  const existing = device.getDevice(Number(req.params.id));
  const v = cleanDevice(req.body || {}, existing);
  try {
    db.prepare('UPDATE devices SET name = ?, serial = ?, branch_id = ?, mode = ?, ip = ?, port = ?, approved = ? WHERE id = ?')
      .run(v.name, v.serial, v.branch_id, v.mode, v.ip, v.port, v.approved, existing.id);
  } catch (e) { saveErr(e); }
  device.scheduleAutoSync();
  res.json({ ok: true });
}));
router.delete('/devices/:id', h((req, res) => {
  const d = device.getDevice(Number(req.params.id));
  db.prepare('DELETE FROM devices WHERE id = ?').run(d.id); // log tetap ada, hanya tanda mesinnya dilepas
  res.json({ ok: true });
}));

// ---------- Hari libur ----------
const holidays = require('../holidays');
const permits = require('../permits');
router.get('/holidays', h((req, res) => {
  const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : today().slice(0, 4);
  res.json({ year, rows: holidays.list(year), kinds: holidays.KINDS, presetYears: Object.keys(holidays.PRESETS) });
}));
// Satu tanggal, atau rentang (date..date_to) dengan keterangan yang sama, mis. libur bersama perusahaan
router.post('/holidays', h((req, res) => {
  const b = req.body || {};
  const v = holidays.clean(b);
  const to = b.date_to ? holidays.clean({ ...b, date: b.date_to }).date : v.date;
  if (to < v.date) throw bad('Tanggal akhir harus setelah tanggal mulai.');
  const days = dateRange(v.date, to);
  if (days.length > 31) throw bad('Rentang libur maksimal 31 hari.');
  const added = tx(() => days.reduce((n, d) => n + (holidays.upsert({ ...v, date: d }) ? 1 : 0), 0));
  res.json({ added, days: days.length });
}));
router.post('/holidays/preset', h((req, res) => {
  const list = holidays.PRESETS[req.body?.year];
  if (!list) throw bad('Daftar resmi untuk tahun itu belum tersedia. Tambahkan manual atau impor dari Excel.');
  const added = tx(() => list.reduce((n, [date, name, kind]) => n + (holidays.upsert({ date, name, kind }) ? 1 : 0), 0));
  res.json({ added, total: list.length });
}));
router.delete('/holidays/:id', h((req, res) => {
  db.prepare('DELETE FROM holidays WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
}));

// ---------- Cabang ----------
router.get('/branches', h((req, res) => {
  res.json({ rows: db.prepare(`SELECT b.*,
      (SELECT COUNT(*) FROM employees e WHERE e.branch_id = b.id AND e.active = 1) AS employees,
      (SELECT COUNT(*) FROM devices d WHERE d.branch_id = b.id AND d.approved = 1) AS devices
    FROM branches b ORDER BY b.name COLLATE NOCASE`).all(),
    unassigned: db.prepare('SELECT COUNT(*) AS n FROM employees WHERE branch_id IS NULL AND active = 1').get().n });
}));
function cleanBranch(b) {
  const v = { name: String(b.name || '').trim().slice(0, 60), address: String(b.address || '').trim().slice(0, 200) };
  if (!v.name) throw bad('Nama cabang wajib diisi.');
  return v;
}
const branchErr = (e) => { if (/UNIQUE/.test(e.message)) throw bad('Nama cabang sudah ada.'); throw e; };
router.post('/branches', h((req, res) => {
  const v = cleanBranch(req.body || {});
  try { res.json({ id: Number(db.prepare('INSERT INTO branches(name, address) VALUES (?, ?)').run(v.name, v.address).lastInsertRowid) }); }
  catch (e) { branchErr(e); }
}));
router.put('/branches/:id', h((req, res) => {
  const v = cleanBranch(req.body || {});
  try { db.prepare('UPDATE branches SET name = ?, address = ? WHERE id = ?').run(v.name, v.address, Number(req.params.id)); }
  catch (e) { branchErr(e); }
  res.json({ ok: true });
}));
router.delete('/branches/:id', h((req, res) => {
  db.prepare('DELETE FROM branches WHERE id = ?').run(Number(req.params.id)); // karyawan & mesinnya jadi "tanpa cabang"
  res.json({ ok: true });
}));
// Isi cabang karyawan yang belum punya cabang: cabang mesin tempat ia paling sering scan (60 hari terakhir).
router.post('/branches/auto-assign', h((req, res) => {
  const since = fmtDate(new Date(Date.now() - 60 * 864e5));
  const rows = db.prepare(`SELECT e.id, d.branch_id, COUNT(*) AS n FROM logs l
      JOIN employees e ON e.pin = l.pin JOIN devices d ON d.id = l.device_id
    WHERE e.branch_id IS NULL AND d.branch_id IS NOT NULL AND l.ts >= ?
    GROUP BY e.id, d.branch_id ORDER BY e.id, n DESC`).all(`${since} 00:00:00`);
  const best = new Map();
  for (const r of rows) if (!best.has(r.id)) best.set(r.id, r.branch_id);
  const up = db.prepare('UPDATE employees SET branch_id = ? WHERE id = ? AND branch_id IS NULL');
  const n = tx(() => [...best].reduce((a, [id, b]) => a + Number(up.run(b, id).changes), 0));
  res.json({ assigned: n });
}));

// ---------- Pengaturan ----------
router.get('/settings', (req, res) => res.json(getSettings()));
router.put('/settings', h((req, res) => {
  const b = { ...(req.body || {}) };
  if (b.device_ip && !/^(\d{1,3}\.){3}\d{1,3}$/.test(b.device_ip)) throw bad('Alamat IP mesin tidak valid.');
  if (b.device_mode && !['tcp', 'adms', 'demo'].includes(b.device_mode)) throw bad('Mode tidak valid.');
  if (b.online_mode && !['wfh', 'all'].includes(b.online_mode)) throw bad('Mode absen online tidak valid.');
  for (const k of ['deduct_absent_per_day', 'deduct_nodoc_per_day', 'deduct_half_day']) if (k in b) b[k] = Math.max(0, int(b[k]));
  for (const k of ['require_selfie', 'require_location', 'late_permit_free']) if (k in b) b[k] = b[k] === true || b[k] === '1' ? '1' : '0';
  if ('break_start' in b || 'break_end' in b) {
    const cur = getSettings();
    const start = String(b.break_start ?? cur.break_start).slice(0, 5);
    const end = String(b.break_end ?? cur.break_end).slice(0, 5);
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!hhmm.test(start) || !hhmm.test(end)) throw bad('Jam istirahat harus berformat JJ:MM.');
    if (end <= start) throw bad('Jam selesai istirahat harus setelah jam mulai.');
    b.break_start = start; b.break_end = end;
  }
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
