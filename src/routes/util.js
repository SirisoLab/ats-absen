const { db } = require('../db');
const { fmtDate } = require('../time');

// Bungkus handler (sync maupun async) supaya error dikirim sebagai JSON.
// new Promise(...) juga menangkap throw sinkron, tidak seperti Promise.resolve(fn()).
const h = (fn) => (req, res) => new Promise((resolve) => resolve(fn(req, res))).catch((e) => {
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Terjadi kesalahan di server.' });
});
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

const int = (v) => {
  const n = Math.round(Number(String(v ?? '').replace(/[^\d-]/g, '')));
  return Number.isFinite(n) ? n : 0;
};

// Daftar tanggal dari..sampai (inklusif)
function dateRange(from, to) {
  const out = [];
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  while (d <= end && out.length < 400) { out.push(fmtDate(d)); d.setDate(d.getDate() + 1); }
  return out;
}

// Hari kerja karyawan pada rentang tanggal (berdasarkan jadwal shift-nya)
function workDatesFor(employeeId, from, to) {
  const emp = db.prepare('SELECT shift_id FROM employees WHERE id = ?').get(employeeId);
  const shiftId = emp?.shift_id || db.prepare('SELECT MIN(id) AS id FROM shifts').get().id;
  const dows = new Set(db.prepare('SELECT dow FROM shift_days WHERE shift_id = ?').all(shiftId).map((r) => r.dow));
  const off = new Set(db.prepare('SELECT date FROM holidays WHERE date >= ? AND date <= ?').all(from, to).map((r) => r.date));
  return dateRange(from, to).filter((d) => !off.has(d) && dows.has(new Date(`${d}T00:00:00`).getDay()));
}

const REQUEST_TYPES = { wfh: 'WFH', izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti', dinas: 'Dinas luar',
  telat: 'Izin telat', setengah: 'Izin setengah hari' };

module.exports = { h, bad, int, dateRange, workDatesFor, REQUEST_TYPES };
