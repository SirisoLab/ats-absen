// Persetujuan pengajuan oleh atasan langsung (atau admin HRD).
const express = require('express');
const { db, tx } = require('../db');
const { requireApprover } = require('../auth');
const { h, bad, workDatesFor } = require('./util');
const { fmtDateTime } = require('../time');
const { isPartial } = require('../permits');

const router = express.Router();
router.use(requireApprover);

function scopeSql(user) {
  // admin: semua; atasan: bawahan langsung (bukan dirinya sendiri)
  if (user.isAdmin) return { where: '1 = 1', args: [] };
  return { where: 'e.supervisor_id = ? AND r.employee_id <> ?', args: [user.employeeId, user.employeeId] };
}

function pendingCount(user) {
  if (!user.isAdmin && user.role !== 'atasan') return 0;
  const s = scopeSql(user);
  return db.prepare(`SELECT COUNT(*) AS n FROM requests r JOIN employees e ON e.id = r.employee_id
    WHERE r.status = 'pending' AND ${s.where}`).get(...s.args).n;
}

router.get('/', h((req, res) => {
  const s = scopeSql(req.user);
  const pending = req.query.status !== 'history';
  const rows = db.prepare(`
    SELECT r.*, e.name, e.pin, e.department, e.position, e.photo_id,
      (SELECT name FROM employees WHERE id = e.supervisor_id) AS supervisor_name
    FROM requests r JOIN employees e ON e.id = r.employee_id
    WHERE ${pending ? "r.status = 'pending'" : "r.status <> 'pending'"} AND ${s.where}
    ORDER BY ${pending ? 'r.created_at ASC' : 'r.decided_at DESC'} LIMIT 200`).all(...s.args);
  res.json({ rows });
}));

router.post('/:id/decide', h((req, res) => {
  const action = req.body?.action;
  if (!['approve', 'reject'].includes(action)) throw bad('Aksi tidak valid.');
  const note = String(req.body?.note || '').slice(0, 300);
  const s = scopeSql(req.user);
  const r = db.prepare(`SELECT r.* FROM requests r JOIN employees e ON e.id = r.employee_id
    WHERE r.id = ? AND ${s.where}`).get(Number(req.params.id), ...s.args);
  if (!r) throw bad('Pengajuan tidak ditemukan.', 404);
  if (r.status !== 'pending') throw bad('Pengajuan ini sudah diproses.');
  if (action === 'reject' && !note) throw bad('Tuliskan alasan penolakan.');

  tx(() => {
    db.prepare(`UPDATE requests SET status = ?, approver_name = ?, decided_at = ?, decision_note = ? WHERE id = ?`)
      .run(action === 'approve' ? 'approved' : 'rejected', req.user.name, fmtDateTime(new Date()), note, r.id);
    if (action === 'approve' && r.type !== 'wfh' && !isPartial(r.type)) {
      // Izin/sakit/cuti/dinas → dicatat sebagai keterangan di hari kerja yang tercakup
      const up = db.prepare(`INSERT INTO leaves(employee_id, date, type, note, has_document, request_id) VALUES (?,?,?,?,?,?)
        ON CONFLICT(employee_id, date) DO UPDATE SET type = excluded.type, note = excluded.note,
          has_document = excluded.has_document, request_id = excluded.request_id`);
      for (const d of workDatesFor(r.employee_id, r.date_from, r.date_to)) {
        up.run(r.employee_id, d, r.type, r.reason.slice(0, 200), r.attachment_id ? 1 : 0, r.id);
      }
    }
  });
  res.json({ ok: true });
}));

module.exports = { router, pendingCount };
