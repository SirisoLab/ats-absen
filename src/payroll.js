// Penggajian bulanan: gaji pokok + tunjangan + bonus − potongan (telat, tidak masuk, manual).
const { db } = require('./db');
const attendance = require('./attendance');

const ADD_KINDS = ['bonus', 'lembur', 'tunjangan'];
const SUB_KINDS = ['potongan', 'kasbon'];

function compute(month, { employeeIds = null } = {}) {
  const att = attendance.monthly(month, { employeeIds });
  const salaries = new Map(db.prepare(`SELECT id, salary_basic, allow_position, allow_transport, allow_meal, allow_other,
      bank_name, bank_account, bank_holder, position, nik FROM employees`).all().map((e) => [e.id, e]));
  const adjAll = db.prepare('SELECT * FROM payroll_adjustments WHERE month = ? ORDER BY id').all(month);

  return att.map((a) => {
    const s = salaries.get(a.employee_id) || {};
    const adj = adjAll.filter((x) => x.employee_id === a.employee_id);
    const earnings = [
      { label: 'Gaji pokok', amount: s.salary_basic || 0 },
      { label: 'Tunjangan jabatan', amount: s.allow_position || 0 },
      { label: 'Tunjangan transport', amount: s.allow_transport || 0 },
      { label: 'Tunjangan makan', amount: s.allow_meal || 0 },
      { label: 'Tunjangan lain', amount: s.allow_other || 0 },
      ...adj.filter((x) => ADD_KINDS.includes(x.kind)).map((x) => ({ id: x.id, kind: x.kind, label: x.label || cap(x.kind), amount: x.amount })),
    ].filter((x) => x.amount || x.id);
    const deductions = [
      a.late_deduction ? { label: `Terlambat (${a.terlambat}×, ${a.late_min} menit)`, amount: a.late_deduction, auto: true } : null,
      a.absent_deduction ? { label: `Tidak masuk tanpa keterangan (${a.alpa} hari)`, amount: a.absent_deduction, auto: true } : null,
      a.nodoc_deduction ? { label: `Izin/sakit tanpa surat (${a.nodoc} hari)`, amount: a.nodoc_deduction, auto: true } : null,
      a.half_deduction ? { label: `Izin setengah hari (${a.setengah} kali)`, amount: a.half_deduction, auto: true } : null,
      ...adj.filter((x) => SUB_KINDS.includes(x.kind)).map((x) => ({ id: x.id, kind: x.kind, label: x.label || cap(x.kind), amount: x.amount })),
    ].filter(Boolean);
    const gross = earnings.reduce((n, x) => n + x.amount, 0);
    const cut = deductions.reduce((n, x) => n + x.amount, 0);
    const bonus = adj.filter((x) => ADD_KINDS.includes(x.kind)).reduce((n, x) => n + x.amount, 0);
    const allowances = (s.allow_position || 0) + (s.allow_transport || 0) + (s.allow_meal || 0) + (s.allow_other || 0);
    return {
      employee_id: a.employee_id, pin: a.pin, name: a.name, department: a.department, position: s.position || '',
      nik: s.nik || '', bank: [s.bank_name, s.bank_account, s.bank_holder].filter(Boolean).join(' · '),
      basic: s.salary_basic || 0, allowances, bonus,
      late_deduction: a.late_deduction, absent_deduction: a.absent_deduction + a.nodoc_deduction + a.half_deduction,
      other_deduction: cut - a.late_deduction - a.absent_deduction - a.nodoc_deduction - a.half_deduction,
      gross, deductions_total: cut, net: gross - cut,
      earnings, deductions,
      attendance: { workdays: a.workdays, hadir: a.hadir, terlambat: a.terlambat, late_min: a.late_min,
        alpa: a.alpa, izin: a.izin, sakit: a.sakit, cuti: a.cuti, dinas: a.dinas, wfh: a.wfh, nodoc: a.nodoc,
        izin_telat: a.izin_telat, setengah: a.setengah },
    };
  });
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

module.exports = { compute, ADD_KINDS, SUB_KINDS };
