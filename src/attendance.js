// Mengubah log mentah (scan mesin / absen online) menjadi kehadiran harian,
// lengkap dengan jadwal per hari, potongan telat bertingkat, dan potongan tidak masuk.
const { db, getSettings } = require('./db');
const { today, toMinutes, daysOfMonth } = require('./time');

// Aturan scan pulang:
// - scan pertama = masuk;
// - scan terakhir sejak jam pulang jadwal (mis. 17:00, Sabtu 16:00) = pulang;
// - scan lain sebelum jam pulang = aktivitas biasa / istirahat, tidak pernah dihitung pulang;
// - masuk di hari libur (tanpa jam pulang): scan terakhir sejak selesai istirahat = pulang;
// - pulang minimal 30 menit setelah scan masuk.
// Izin sebagian hari (permits.js) menggeser jam kerja hari itu: izin telat menggeser batas telat,
// setengah hari menggeser jam masuk ke selesai istirahat, atau jam pulang ke mulai istirahat.
const MIN_GAP_OUT = 30;
const LEAVE_NO_DEDUCT = ['cuti', 'dinas']; // tidak dipotong walau tanpa surat

function getLateRules() {
  return db.prepare('SELECT * FROM late_rules ORDER BY from_min').all();
}
function lateAmount(lateMin, rules) {
  if (lateMin <= 0) return 0;
  const r = rules.find((x) => lateMin >= x.from_min && (x.to_min == null || lateMin <= x.to_min));
  return r ? r.amount : 0;
}

function loadShifts() {
  const shifts = db.prepare('SELECT * FROM shifts ORDER BY id').all();
  const days = db.prepare('SELECT * FROM shift_days').all();
  for (const s of shifts) {
    s.days = new Map(days.filter((d) => d.shift_id === s.id).map((d) => [d.dow, { start: d.start_time, end: d.end_time }]));
  }
  return { shifts, shiftById: new Map(shifts.map((s) => [s.id, s])) };
}

// Hari ini termasuk hari kerja di shift mana pun? (dipakai untuk grafik tren)
function isAnyWorkDay(date) {
  if (require('./holidays').isHoliday(date)) return false;
  const dow = new Date(`${date}T00:00:00`).getDay();
  return !!db.prepare('SELECT 1 FROM shift_days WHERE dow = ? LIMIT 1').get(dow);
}

function loadContext(from, to, { employeeIds = null, includeInactive = false, branchId = null } = {}) {
  const { shifts, shiftById } = loadShifts();
  let employees = db.prepare(`SELECT e.id, e.pin, e.name, e.department, e.position, e.shift_id, e.active, e.supervisor_id,
      e.branch_id, b.name AS branch
    FROM employees e LEFT JOIN branches b ON b.id = e.branch_id
    ${includeInactive ? '' : 'WHERE e.active = 1'} ORDER BY e.name COLLATE NOCASE`).all();
  if (employeeIds) { const set = new Set(employeeIds); employees = employees.filter((e) => set.has(e.id)); }
  if (branchId === 'none') employees = employees.filter((e) => !e.branch_id);
  else if (branchId) employees = employees.filter((e) => e.branch_id === Number(branchId));

  const scans = new Map(); // "pin|date" -> [{t, source}]
  const rows = db.prepare('SELECT pin, ts, source FROM logs WHERE ts >= ? AND ts <= ? ORDER BY ts')
    .all(`${from} 00:00:00`, `${to} 23:59:59`);
  for (const r of rows) {
    const key = `${r.pin}|${r.ts.slice(0, 10)}`;
    if (!scans.has(key)) scans.set(key, []);
    scans.get(key).push({ t: r.ts.slice(11, 19), source: r.source });
  }

  const leaves = new Map();
  for (const l of db.prepare('SELECT * FROM leaves WHERE date >= ? AND date <= ?').all(from, to)) {
    leaves.set(`${l.employee_id}|${l.date}`, l);
  }

  const wfh = db.prepare(`SELECT employee_id, date_from, date_to FROM requests
    WHERE type = 'wfh' AND status = 'approved' AND date_to >= ? AND date_from <= ?`).all(from, to);

  const permits = new Map();
  for (const p of db.prepare(`SELECT id, employee_id, date_from AS date, type, detail, reason FROM requests
    WHERE type IN ('telat','setengah') AND status = 'approved' AND date_from >= ? AND date_from <= ?`).all(from, to)) {
    permits.set(`${p.employee_id}|${p.date}`, p);
  }

  const s = getSettings();
  const hhmm = (v, def) => (/^\d\d:\d\d/.test(v || '') ? toMinutes(v) : def);
  return {
    shifts, shiftById, employees, scans, leaves, wfh, permits,
    holidays: require('./holidays').holidayMap(from, to),
    rules: getLateRules(),
    absentRate: Number(s.deduct_absent_per_day) || 0,
    nodocRate: Number(s.deduct_nodoc_per_day) || 0,
    halfRate: Number(s.deduct_half_day) || 0,
    latePermitFree: s.late_permit_free !== '0',
    breakStart: hhmm(s.break_start, 12 * 60),
    breakEnd: hhmm(s.break_end, 13 * 60),
  };
}

const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Jam kerja yang berlaku hari itu (menit), setelah izin setengah hari.
function workHours(sched, permit, ctx) {
  let start = toMinutes(sched.start), end = toMinutes(sched.end);
  if (permit?.type === 'setengah') {
    const mid = Math.round((start + end) / 2); // jadwal yang tidak melewati jam istirahat: pakai titik tengah
    const inside = (m) => (m > start && m < end ? m : mid);
    if (permit.detail === 'pagi') start = inside(ctx.breakEnd); else end = inside(ctx.breakStart);
  }
  return { start, end };
}

function evaluate(emp, date, ctx) {
  const shift = ctx.shiftById.get(emp.shift_id) || ctx.shifts[0];
  const dow = new Date(`${date}T00:00:00`).getDay();
  const holiday = ctx.holidays?.get(date) || null; // libur nasional / cuti bersama / libur perusahaan
  const sched = holiday ? null : shift?.days.get(dow) || null; // null = libur
  const list = ctx.scans.get(`${emp.pin}|${date}`) || [];
  const times = list.map((x) => x.t);
  const leave = ctx.leaves.get(`${emp.id}|${date}`) || null;
  const isWfh = ctx.wfh.some((w) => w.employee_id === emp.id && date >= w.date_from && date <= w.date_to);
  const permit = (sched && ctx.permits.get(`${emp.id}|${date}`)) || null;
  const work = sched ? workHours(sched, permit, ctx) : null;
  const now = today();

  const first = times[0] || null;
  const last = times.length > 1 ? times[times.length - 1] : null;
  const outFrom = work ? work.end : ctx.breakEnd;
  const out = last && toMinutes(last) >= outFrom && toMinutes(last) - toMinutes(first) >= MIN_GAP_OUT ? last : null;
  // Scan sore sebelum jam pulang: bukan pulang, tapi ditampilkan supaya HRD bisa menilai.
  const lastScan = !out && last && toMinutes(last) >= ctx.breakEnd ? last : null;

  let status, lateMin = 0, lateDeduction = 0, dayDeduction = 0, deductReason = '';
  if (first) {
    if (sched) {
      const dueIn = permit?.type === 'telat' && ctx.latePermitFree ? toMinutes(permit.detail) : work.start;
      lateMin = Math.max(0, toMinutes(first) - dueIn);
      status = lateMin > shift.late_tolerance ? 'terlambat' : 'hadir';
      if (status === 'terlambat') lateDeduction = lateAmount(lateMin, ctx.rules);
      else lateMin = 0;
      if (permit?.type === 'setengah' && ctx.halfRate) { dayDeduction = ctx.halfRate; deductReason = 'Izin setengah hari'; }
    } else {
      status = 'hadir'; // masuk di hari libur
    }
  } else if (leave) {
    status = leave.type;
    if (!leave.has_document && !LEAVE_NO_DEDUCT.includes(leave.type) && sched) {
      dayDeduction = ctx.nodocRate; deductReason = 'Tanpa surat';
    }
  } else if (!sched) {
    status = 'libur';
  } else if (date >= now) {
    status = 'belum';
  } else {
    status = 'alpa';
    dayDeduction = ctx.absentRate; deductReason = 'Tanpa keterangan';
  }

  return {
    employee_id: emp.id, pin: emp.pin, name: emp.name, department: emp.department, branch: emp.branch || '',
    shift: sched ? { name: shift.name, start: sched.start, end: sched.end } : null,
    work: work ? { start: hm(work.start), end: hm(work.end) } : null,
    permit: permit ? { id: permit.id, type: permit.type, detail: permit.detail, reason: permit.reason } : null,
    date, in: first ? first.slice(0, 5) : null, out: out ? out.slice(0, 5) : null, last_scan: lastScan ? lastScan.slice(0, 5) : null,
    scans: times.length, online: list.some((x) => x.source === 'online'), wfh: isWfh,
    status, late_min: lateMin, leave, holiday: holiday ? holiday.name : '',
    late_deduction: lateDeduction, day_deduction: dayDeduction, deduct_reason: deductReason,
  };
}

function daily(date, opts) {
  const ctx = loadContext(date, date, opts);
  return ctx.employees.map((e) => evaluate(e, date, ctx));
}

function monthly(month, opts) {
  const days = daysOfMonth(month);
  const ctx = loadContext(days[0], days[days.length - 1], opts);
  const now = today();
  return ctx.employees.map((e) => {
    const r = { employee_id: e.id, pin: e.pin, name: e.name, department: e.department, position: e.position, branch: e.branch || '',
      workdays: 0, hadir: 0, hadir_kerja: 0, terlambat: 0, late_min: 0, tanpa_pulang: 0, izin_telat: 0, setengah: 0, wfh: 0,
      izin: 0, sakit: 0, cuti: 0, dinas: 0, alpa: 0, nodoc: 0,
      late_deduction: 0, absent_deduction: 0, nodoc_deduction: 0, half_deduction: 0, days: [] };
    for (const d of days) {
      const ev = evaluate(e, d, ctx);
      r.days.push({ date: d, status: ev.status, in: ev.in, out: ev.out, last_scan: ev.last_scan, permit: ev.permit, late_min: ev.late_min, holiday: ev.holiday,
        late_deduction: ev.late_deduction, day_deduction: ev.day_deduction, deduct_reason: ev.deduct_reason,
        wfh: ev.wfh, online: ev.online, shift: ev.shift, leave: ev.leave ? { type: ev.leave.type, has_document: ev.leave.has_document } : null });
      if (d > now) continue;
      if (ev.shift) r.workdays++;
      if (ev.status === 'hadir' || ev.status === 'terlambat') { r.hadir++; if (ev.shift) r.hadir_kerja++; if (ev.wfh) r.wfh++; }
      if (ev.status === 'terlambat') { r.terlambat++; r.late_min += ev.late_min; r.late_deduction += ev.late_deduction; }
      if (d < now && ev.shift && ev.in && !ev.out) r.tanpa_pulang++;
      if (ev.in && ev.permit) r[ev.permit.type === 'telat' ? 'izin_telat' : 'setengah']++;
      if (['izin', 'sakit', 'cuti', 'dinas', 'alpa'].includes(ev.status)) r[ev.status]++;
      if (ev.status === 'alpa') r.absent_deduction += ev.day_deduction;
      else if (ev.in && ev.day_deduction) r.half_deduction += ev.day_deduction;
      else if (ev.day_deduction) { r.nodoc++; r.nodoc_deduction += ev.day_deduction; }
    }
    return r;
  });
}

// Validasi & simpan master potongan telat (dipakai halaman Pengaturan dan impor Excel).
function cleanLateRules(input) {
  const { bad, int } = require('./routes/util');
  const rows = (Array.isArray(input) ? input : []).map((r) => ({
    from_min: int(r.from_min), to_min: r.to_min === '' || r.to_min == null ? null : int(r.to_min), amount: int(r.amount),
  })).sort((a, b) => a.from_min - b.from_min);
  rows.forEach((r, i) => {
    if (r.from_min < 1) throw bad('Menit telat mulai dari 1.');
    if (r.to_min != null && r.to_min < r.from_min) throw bad(`Baris ${i + 1}: batas akhir harus ≥ batas awal.`);
    if (r.amount < 0) throw bad('Nominal potongan tidak boleh negatif.');
    const next = rows[i + 1];
    if (next && (r.to_min == null || next.from_min <= r.to_min)) throw bad('Rentang menit tidak boleh tumpang tindih.');
  });
  return rows;
}
function replaceLateRules(rows) {
  db.prepare('DELETE FROM late_rules').run();
  const ins = db.prepare('INSERT INTO late_rules(from_min, to_min, amount) VALUES (?,?,?)');
  for (const r of rows) ins.run(r.from_min, r.to_min, r.amount);
}

// Validasi & simpan jadwal kerja (shift) beserta jam per hari.
function cleanShift(b) {
  const { bad, int } = require('./routes/util');
  const re = /^([01]\d|2[0-3]):[0-5]\d$/;
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) throw bad('Nama shift wajib diisi.');
  const days = (Array.isArray(b.days) ? b.days : []).filter((d) => d && Number(d.dow) >= 0 && Number(d.dow) <= 6);
  if (!days.length) throw bad('Pilih minimal satu hari kerja.');
  for (const d of days) {
    if (!re.test(d.start) || !re.test(d.end)) throw bad('Format jam harus HH:MM.');
    if (d.end <= d.start) throw bad('Jam pulang harus setelah jam masuk.');
  }
  return { name, tol: Math.max(0, Math.min(120, int(b.late_tolerance))), days };
}
function saveShift(id, v) {
  if (id) {
    db.prepare('UPDATE shifts SET name=?, start_time=?, end_time=?, late_tolerance=? WHERE id=?')
      .run(v.name, v.days[0].start, v.days[0].end, v.tol, id);
  } else {
    id = Number(db.prepare('INSERT INTO shifts(name, start_time, end_time, late_tolerance) VALUES (?,?,?,?)')
      .run(v.name, v.days[0].start, v.days[0].end, v.tol).lastInsertRowid);
  }
  db.prepare('DELETE FROM shift_days WHERE shift_id = ?').run(id);
  const ins = db.prepare('INSERT INTO shift_days(shift_id, dow, start_time, end_time) VALUES (?,?,?,?)');
  for (const d of v.days) ins.run(id, Number(d.dow), d.start, d.end);
  return id;
}

module.exports = { daily, monthly, loadShifts, isAnyWorkDay, getLateRules, lateAmount, cleanLateRules, replaceLateRules,
  cleanShift, saveShift };
