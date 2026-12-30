// Izin sebagian hari: izin telat & izin setengah hari.
// Disimpan di tabel requests (type + detail), jadi alurnya sama dengan pengajuan lain.
// Karyawan tetap wajib hadir di sisa harinya, sehingga TIDAK dicatat di tabel leaves.
//   telat    -> detail = jam datang paling lambat, "HH:MM"
//   setengah -> detail = "pagi" (izin paginya, masuk setelah istirahat) | "siang" (pulang saat istirahat)
const { db } = require('./db');
const { bad, workDatesFor } = require('./routes/util');
const { isValidDate, fmtDateTime } = require('./time');

const PARTIAL = ['telat', 'setengah'];
const isPartial = (type) => PARTIAL.includes(type);

function describe(type, detail) {
  if (type === 'telat') return `Datang paling lambat ${detail}`;
  if (type === 'setengah') return detail === 'pagi' ? 'Masuk siang, setelah istirahat' : 'Pulang siang, saat istirahat';
  return '';
}

// Validasi; mengembalikan detail yang sudah bersih.
function clean(employeeId, type, date, detail) {
  if (!isPartial(type)) throw bad('Jenis izin tidak valid.');
  if (!isValidDate(date)) throw bad('Tanggal tidak valid.');
  if (!workDatesFor(employeeId, date, date).length) throw bad('Tanggal itu bukan hari kerja.');
  const v = String(detail || '').trim();
  if (type === 'setengah') {
    if (!['pagi', 'siang'].includes(v)) throw bad('Pilih masuk siang atau pulang siang.');
    return v;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad('Isi jam datang, mis. 09:30.');
  const dow = new Date(`${date}T00:00:00`).getDay();
  const sh = db.prepare(`SELECT start_time, end_time FROM shift_days WHERE dow = ?
    AND shift_id = COALESCE((SELECT shift_id FROM employees WHERE id = ?), (SELECT MIN(id) FROM shifts))`).get(dow, employeeId);
  if (sh && (v <= sh.start_time || v >= sh.end_time)) throw bad(`Jam datang harus di antara ${sh.start_time} dan ${sh.end_time}.`);
  return v;
}

// Pengajuan lain yang bentrok. WFH boleh digabung dengan izin sebagian hari.
function findOverlap(employeeId, type, from, to) {
  const rows = db.prepare(`SELECT type FROM requests WHERE employee_id = ? AND status IN ('pending','approved')
    AND date_from <= ? AND date_to >= ?`).all(employeeId, to, from);
  return rows.find((r) => !((r.type === 'wfh' && isPartial(type)) || (type === 'wfh' && isPartial(r.type)))) || null;
}

// HRD mencatat izin langsung (tanpa pengajuan dari karyawan): otomatis disetujui.
function record(employeeId, type, date, detail, note, byName) {
  const v = clean(employeeId, type, date, detail);
  if (db.prepare('SELECT 1 FROM leaves WHERE employee_id = ? AND date = ?').get(employeeId, date)
    || findOverlap(employeeId, type, date, date)) throw bad('Sudah ada izin atau pengajuan lain di tanggal tersebut.');
  return Number(db.prepare(`INSERT INTO requests(employee_id, type, date_from, date_to, detail, reason, status, approver_name, decided_at)
    VALUES (?,?,?,?,?,?,'approved',?,?)`).run(employeeId, type, date, date, v, String(note || '').trim().slice(0, 500) || 'Dicatat HRD',
    byName, fmtDateTime(new Date())).lastInsertRowid);
}

module.exports = { PARTIAL, isPartial, describe, clean, findOverlap, record };
