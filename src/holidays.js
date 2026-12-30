// Hari libur nasional, cuti bersama, dan libur perusahaan.
// Tanggal yang tercatat di sini bukan hari kerja: tidak dihitung alpa, tidak dipotong, tidak masuk "hari kerja".
const { db } = require('./db');

const KINDS = { nasional: 'Libur nasional', cuti_bersama: 'Cuti bersama', perusahaan: 'Libur perusahaan' };

// Daftar resmi SKB 3 Menteri (setneg.go.id). Tahun lain diisi manual atau lewat impor Excel.
const PRESETS = {
  2027: [
    ['2027-01-01', 'Tahun Baru 2027 Masehi', 'nasional'],
    ['2027-01-05', 'Isra Mikraj Nabi Muhammad SAW (1448 H)', 'nasional'],
    ['2027-02-05', 'Cuti bersama Tahun Baru Imlek', 'cuti_bersama'],
    ['2027-02-06', 'Tahun Baru Imlek 2578 Kongzili', 'nasional'],
    ['2027-03-08', 'Hari Suci Nyepi (Tahun Baru Saka 1949)', 'nasional'],
    ['2027-03-09', 'Cuti bersama Idulfitri', 'cuti_bersama'],
    ['2027-03-10', 'Idulfitri 1448 H', 'nasional'],
    ['2027-03-11', 'Idulfitri 1448 H', 'nasional'],
    ['2027-03-12', 'Cuti bersama Idulfitri', 'cuti_bersama'],
    ['2027-03-15', 'Cuti bersama Idulfitri', 'cuti_bersama'],
    ['2027-03-25', 'Cuti bersama Wafat Yesus Kristus', 'cuti_bersama'],
    ['2027-03-26', 'Wafat Yesus Kristus', 'nasional'],
    ['2027-03-28', 'Kebangkitan Yesus Kristus (Paskah)', 'nasional'],
    ['2027-05-01', 'Hari Buruh Internasional', 'nasional'],
    ['2027-05-06', 'Kenaikan Yesus Kristus', 'nasional'],
    ['2027-05-17', 'Iduladha 1448 H', 'nasional'],
    ['2027-05-18', 'Cuti bersama Iduladha', 'cuti_bersama'],
    ['2027-05-19', 'Cuti bersama Waisak', 'cuti_bersama'],
    ['2027-05-20', 'Hari Raya Waisak 2571 BE', 'nasional'],
    ['2027-06-01', 'Hari Lahir Pancasila', 'nasional'],
    ['2027-06-06', '1 Muharam Tahun Baru Islam 1449 H', 'nasional'],
    ['2027-08-15', 'Maulid Nabi Muhammad SAW', 'nasional'],
    ['2027-08-17', 'Proklamasi Kemerdekaan', 'nasional'],
    ['2027-12-24', 'Cuti bersama Natal', 'cuti_bersama'],
    ['2027-12-25', 'Kelahiran Yesus Kristus (Natal)', 'nasional'],
    ['2027-12-26', 'Isra Mikraj Nabi Muhammad SAW (1449 H)', 'nasional'],
  ],
};

// Map tanggal -> baris libur, untuk rentang tanggal
function holidayMap(from, to) {
  return new Map(db.prepare('SELECT * FROM holidays WHERE date >= ? AND date <= ?').all(from, to).map((h) => [h.date, h]));
}
const isHoliday = (date) => !!db.prepare('SELECT 1 FROM holidays WHERE date = ?').get(date);

function list(year) {
  return db.prepare('SELECT * FROM holidays WHERE date LIKE ? ORDER BY date').all(`${year}-%`);
}

function clean(b) {
  const { bad } = require('./routes/util');
  const date = String(b.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00`).getTime())) throw bad('Tanggal libur tidak valid.');
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) throw bad('Keterangan libur wajib diisi.');
  const kind = KINDS[b.kind] ? b.kind : 'nasional';
  return { date, name, kind };
}

// Simpan (tambah atau timpa keterangan bila tanggalnya sudah ada). Mengembalikan true bila baris baru.
function upsert(v) {
  const ex = db.prepare('SELECT id FROM holidays WHERE date = ?').get(v.date);
  if (ex) db.prepare('UPDATE holidays SET name = ?, kind = ? WHERE id = ?').run(v.name, v.kind, ex.id);
  else db.prepare('INSERT INTO holidays(date, name, kind) VALUES (?,?,?)').run(v.date, v.name, v.kind);
  return !ex;
}

module.exports = { KINDS, PRESETS, holidayMap, isHoliday, list, clean, upsert };
