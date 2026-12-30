// Laporan kunjungan sales / karyawan lapangan. Admin melihat semua; atasan melihat bawahan langsung.
const express = require('express');
const { db } = require('../db');
const { requireApprover } = require('../auth');
const { h, bad } = require('./util');
const { today, isValidDate } = require('../time');

const router = express.Router();
router.use(requireApprover);

function scope(user) {
  if (user.isAdmin) return { where: '1 = 1', args: [] };
  return { where: 'e.supervisor_id = ? AND e.id <> ?', args: [user.employeeId, user.employeeId] };
}

function range(q) {
  const t = today();
  const from = isValidDate(q.from) ? q.from : `${t.slice(0, 7)}-01`;
  const to = isValidDate(q.to) ? q.to : t;
  if (to < from) throw bad('Tanggal akhir harus setelah tanggal awal.');
  if ((new Date(to) - new Date(from)) / 86400000 > 92) throw bad('Rentang maksimal 3 bulan.');
  return { from, to };
}

const minutes = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b.replace(' ', 'T')) - new Date(a.replace(' ', 'T'))) / 60000)) : null);

function query(user, q) {
  const { from, to } = range(q);
  const s = scope(user);
  const args = [`${from} 00:00:00`, `${to} 23:59:59`, ...s.args];
  let extra = '';
  if (q.employee_id) { extra = ' AND v.employee_id = ?'; args.push(Number(q.employee_id)); }
  const rows = db.prepare(`
    SELECT v.*, e.name, e.pin, e.position, e.department
    FROM visits v JOIN employees e ON e.id = v.employee_id
    WHERE v.started_at >= ? AND v.started_at <= ? AND ${s.where}${extra}
    ORDER BY v.started_at DESC LIMIT 2000`).all(...args)
    .map((r) => ({ ...r, duration_min: minutes(r.started_at, r.ended_at) }));
  return { from, to, rows };
}

router.get('/', h((req, res) => {
  const { from, to, rows } = query(req.user, req.query);
  const byEmp = new Map();
  for (const r of rows) {
    const x = byEmp.get(r.employee_id) || { employee_id: r.employee_id, name: r.name, position: r.position,
      visits: 0, customers: new Set(), days: new Set(), total_min: 0, open: 0 };
    x.visits++; x.customers.add(r.customer.toLowerCase()); x.days.add(r.started_at.slice(0, 10));
    if (r.duration_min != null) x.total_min += r.duration_min; else x.open++;
    byEmp.set(r.employee_id, x);
  }
  const summary = [...byEmp.values()].map((x) => ({ ...x, customers: x.customers.size, days: x.days.size,
    avg_per_day: x.days.size ? Math.round((x.visits / x.days.size) * 10) / 10 : 0 }))
    .sort((a, b) => b.visits - a.visits);
  const s = scope(req.user);
  const people = db.prepare(`SELECT e.id, e.name FROM employees e WHERE e.field_work = 1 AND e.active = 1 AND ${s.where}
    ORDER BY e.name COLLATE NOCASE`).all(...s.args);
  res.json({ from, to, rows, summary, people });
}));

router.get('/visits.csv', h((req, res) => {
  const { from, to, rows } = query(req.user, req.query);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Tanggal', 'Mulai', 'Selesai', 'Durasi (menit)', 'ID', 'Nama', 'Toko / Pelanggan', 'Tujuan', 'Hasil', 'Lokasi', 'Peta'],
    ...rows.map((r) => [r.started_at.slice(0, 10), r.started_at.slice(11, 16), r.ended_at ? r.ended_at.slice(11, 16) : '',
      r.duration_min ?? '', r.pin, r.name, r.customer, r.purpose, r.result,
      r.lat != null ? `${r.lat},${r.lng}` : '', r.lat != null ? `https://www.google.com/maps?q=${r.lat},${r.lng}` : ''])];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="kunjungan-${from}_${to}.csv"`);
  res.send('\uFEFF' + lines.map((l) => l.map(esc).join(';')).join('\r\n'));
}));

module.exports = router;
