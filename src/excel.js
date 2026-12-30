// Ekspor & impor Excel (.xlsx) untuk semua jenis data.
// Setiap jenis data punya daftar kolom yang dipakai bersama untuk ekspor, template, dan impor,
// jadi berkas hasil ekspor bisa langsung diedit lalu diimpor kembali.
const ExcelJS = require('exceljs');
const { db, getSettings } = require('./db');
const attendance = require('./attendance');
const payroll = require('./payroll');
const { cleanEmployee, guardItEdit } = require('./employees');
const { bad, dateRange, REQUEST_TYPES } = require('./routes/util');
const permits = require('./permits');
const { pad, today, isValidDate, isValidMonth, daysOfMonth, fmtDateTime } = require('./time');

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_IMPORT_ROWS = 200000;

// ---------------------------------------------------------------------------
// Pilihan (enum): kode di database ↔ label yang tampil di Excel
// ---------------------------------------------------------------------------
const ENUM = {
  role: { karyawan: 'Karyawan', atasan: 'Atasan', admin: 'Admin HRD', it: 'IT' },
  employment: { tetap: 'Tetap', kontrak: 'Kontrak', magang: 'Magang', harian: 'Harian lepas' },
  gender: { L: 'Laki-laki', P: 'Perempuan' },
  religion: { Islam: 'Islam', Kristen: 'Kristen', Katolik: 'Katolik', Hindu: 'Hindu', Buddha: 'Buddha', Konghucu: 'Konghucu' },
  marital: { lajang: 'Belum menikah', menikah: 'Menikah', cerai: 'Cerai' },
  leave: { izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti', dinas: 'Dinas luar' },
  adjust: { bonus: 'Bonus', lembur: 'Lembur', tunjangan: 'Tunjangan', potongan: 'Potongan', kasbon: 'Kasbon' },
  day: { 1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis', 5: 'Jumat', 6: 'Sabtu', 0: 'Minggu' },
};
const ENUM_ALIAS = {
  gender: { laki: 'L', pria: 'L', male: 'L', m: 'L', wanita: 'P', female: 'P', f: 'P', w: 'P' },
  marital: { belummenikah: 'lajang', single: 'lajang', kawin: 'menikah', belumkawin: 'lajang', janda: 'cerai', duda: 'cerai' },
  day: { ahad: 0, sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, wed: 3,
    thursday: 4, thu: 4, jumat: 5, friday: 5, fri: 5, saturday: 6, sat: 6, sen: 1, sel: 2, rab: 3, kam: 4, jum: 5, sab: 6, min: 0 },
  role: { adminhrd: 'admin', hrd: 'admin', supervisor: 'atasan', employee: 'karyawan', staff: 'karyawan' },
};
const STATUS = { hadir: 'Tepat waktu', terlambat: 'Terlambat', izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti',
  dinas: 'Dinas luar', alpa: 'Tanpa keterangan', belum: 'Belum absen', libur: 'Libur' };
const REQ_STATUS = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan' };
const SOURCE = { tcp: 'Mesin (TCP/IP)', adms: 'Mesin (push)', online: 'Absen online', demo: 'Demo', import: 'Impor Excel' };
const ONLINE_MODE = { wfh: 'WFH', lapangan: 'Lapangan', online: 'Online' };
const DAY_CODE = { alpa: 'A', izin: 'I', sakit: 'S', cuti: 'C', dinas: 'D', libur: 'L', belum: '' };

// ---------------------------------------------------------------------------
// Membaca nilai sel
// ---------------------------------------------------------------------------
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
function raw(v) {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return raw(v.result);                // rumus → hasilnya
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return raw(v.text);                    // tautan
    if ('error' in v) return null;
    return String(v);
  }
  return v;
}
const isBlank = (v) => { v = raw(v); return v == null || (typeof v === 'string' && v.trim() === ''); };
const isClear = (v) => typeof raw(v) === 'string' && raw(v).trim() === '-';   // "-" = kosongkan isian
const dateStr = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const timeStr = (d, sec) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${sec ? `:${pad(d.getUTCSeconds())}` : ''}`;
const serialToDate = (n) => new Date(Math.round((n - 25569) * 86400000)); // nomor seri tanggal Excel → UTC

function text(v) {
  v = raw(v);
  if (v == null) return '';
  if (v instanceof Date) return dateStr(v);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

// ID/NIK/rekening: harus teks. Angka > 15 digit sudah dibulatkan Excel (digit akhir jadi 0).
function parseId(v) {
  v = raw(v);
  if (typeof v === 'number') {
    if (!Number.isInteger(v) || Math.abs(v) >= 1e15) {
      throw bad('angka terlalu panjang sehingga dibulatkan Excel. Format kolom sebagai Teks, lalu ketik ulang.');
    }
    return String(v);
  }
  if (v instanceof Date) throw bad('berisi tanggal, seharusnya teks/angka.');
  return String(v ?? '').trim();
}

const MONTHS = { jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3,
  apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, agustus: 8,
  aug: 8, august: 8, sep: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12 };
function ymdCheck(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2100 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function parseDate(v) {
  v = raw(v);
  if (v instanceof Date) return dateStr(v);
  if (typeof v === 'number') {
    if (v > 1 && v < 80000) return dateStr(serialToDate(v));
    throw bad(`tanggal "${v}" tidak dikenali.`);
  }
  const s = String(v ?? '').trim();
  let m, out = null;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s))) out = ymdCheck(m[1], m[2], m[3]);
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s))) out = ymdCheck(m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]);
  else if ((m = /^(\d{1,2})[\s-]+([a-z]+)[\s-]+(\d{4})$/i.exec(s)) && MONTHS[m[2].toLowerCase()]) out = ymdCheck(m[3], MONTHS[m[2].toLowerCase()], m[1]);
  if (!out) throw bad(`tanggal "${s}" tidak dikenali. Pakai YYYY-MM-DD atau DD/MM/YYYY.`);
  return out;
}
function parseTime(v, sec = false) {
  v = raw(v);
  if (v instanceof Date) return timeStr(v, sec);
  if (typeof v === 'number' && v >= 0 && v < 1) {
    const t = Math.round(v * 86400);
    return `${pad(Math.floor(t / 3600))}:${pad(Math.floor(t / 60) % 60)}${sec ? `:${pad(t % 60)}` : ''}`;
  }
  const m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*(am|pm)?$/i.exec(String(v ?? '').trim());
  if (!m) throw bad(`jam "${text(v)}" tidak dikenali. Pakai HH:MM.`);
  let h = Number(m[1]);
  if (m[4]) { if (h === 12) h = 0; if (m[4].toLowerCase() === 'pm') h += 12; }
  if (h > 23 || Number(m[2]) > 59 || Number(m[3] || 0) > 59) throw bad(`jam "${text(v)}" tidak valid.`);
  return `${pad(h)}:${m[2]}${sec ? `:${m[3] || '00'}` : ''}`;
}
function parseDateTime(v) {
  v = raw(v);
  if (v instanceof Date) return `${dateStr(v)} ${timeStr(v, true)}`;
  if (typeof v === 'number') {
    if (v > 1 && v < 80000) { const d = serialToDate(v); return `${dateStr(d)} ${timeStr(d, true)}`; }
    throw bad(`waktu "${v}" tidak dikenali.`);
  }
  const s = String(v ?? '').trim();
  const m = /^(.+?)[\sT]+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:am|pm)?)$/i.exec(s);
  if (!m) throw bad(`waktu "${s}" harus berisi tanggal dan jam, mis. 2026-01-05 08:01:30.`);
  return `${parseDate(m[1])} ${parseTime(m[2], true)}`;
}
function parseMonth(v) {
  v = raw(v);
  if (v instanceof Date) return dateStr(v).slice(0, 7);
  const s = String(v ?? '').trim();
  let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(s)) && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[1]}-${pad(Number(m[2]))}`;
  if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(s)) && Number(m[1]) >= 1 && Number(m[1]) <= 12) return `${m[2]}-${pad(Number(m[1]))}`;
  if ((m = /^([a-z]+)[\s-]+(\d{4})$/i.exec(s)) && MONTHS[m[1].toLowerCase()]) return `${m[2]}-${pad(MONTHS[m[1].toLowerCase()])}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(0, 7);
  throw bad(`bulan "${s}" tidak dikenali. Pakai YYYY-MM, mis. 2026-01.`);
}
function parseMoney(v) {
  v = raw(v);
  if (typeof v === 'number') { if (v < 0) throw bad('tidak boleh negatif.'); return Math.round(v); }
  let s = String(v ?? '').replace(/rp\.?/i, '').replace(/\s/g, '');
  if (s.startsWith('-')) throw bad('tidak boleh negatif.');
  s = s.replace(/[.,]\d{1,2}$/, '');          // buang sen: 1.500.000,00 / 1500000.50
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) throw bad(`"${text(v)}" bukan angka.`);
  return Number(digits);
}
function parseInteger(v) {
  v = raw(v);
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw bad(`"${text(v)}" bukan angka.`);
  return Math.round(n);
}
function parseNumber(v) {
  v = raw(v);
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw bad(`"${text(v)}" bukan angka.`);
  return n;
}
function parseBool(v) {
  v = raw(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = norm(v);
  if (['ya', 'y', 'yes', '1', 'true', 'aktif', 'benar', 'ada', 'v', 'x'].includes(n) || String(v).trim() === '✓') return 1;
  if (['tidak', 't', 'tdk', 'no', 'n', '0', 'false', 'nonaktif', 'tidakaktif', 'tidakada', 'salah'].includes(n)) return 0;
  throw bad(`isi "Ya" atau "Tidak" (bukan "${text(v)}").`);
}
function parseEnum(name, v) {
  const map = ENUM[name];
  const n = norm(text(v));
  for (const [code, label] of Object.entries(map)) if (n === norm(code) || n === norm(label)) return code;
  const alias = ENUM_ALIAS[name]?.[n];
  if (alias != null) return String(alias);
  for (const [code, label] of Object.entries(map)) if (n.startsWith(norm(label))) return code;
  throw bad(`"${text(v)}" tidak dikenal. Pilihan: ${Object.values(map).join(', ')}.`);
}

function parseCell(c, v) {
  try {
    switch (c.type) {
      case 'id': return parseId(v);
      case 'date': return parseDate(v);
      case 'time': return parseTime(v);
      case 'datetime': return parseDateTime(v);
      case 'month': return parseMonth(v);
      case 'money': return parseMoney(v);
      case 'int': return parseInteger(v);
      case 'num': return parseNumber(v);
      case 'bool': return parseBool(v);
      case 'enum': return parseEnum(c.enum, v);
      default: return text(v).slice(0, c.max || 200);
    }
  } catch (e) {
    throw bad(`Kolom "${c.h}": ${e.message}`);
  }
}

// Nilai yang ditulis ke sel saat ekspor
function outValue(c, v) {
  if (c.type === 'bool') return v == null || v === '' ? '' : (Number(v) ? 'Ya' : 'Tidak');
  if (c.type === 'enum') return v == null || v === '' ? '' : (ENUM[c.enum][v] ?? v);
  if (c.type === 'money' || c.type === 'int') return v == null || v === '' ? null : Number(v);
  if (c.type === 'num') return v == null || v === '' ? null : Number(v);
  return v == null ? '' : v;
}

function fmtHint(c) {
  switch (c.type) {
    case 'id': return 'Teks (simpan kolom sebagai Teks agar angka nol di depan / digit panjang tidak berubah)';
    case 'date': return 'Tanggal: YYYY-MM-DD atau DD/MM/YYYY';
    case 'time': return 'Jam: HH:MM, mis. 08:00';
    case 'datetime': return 'Tanggal & jam: YYYY-MM-DD HH:MM:SS atau DD/MM/YYYY HH:MM';
    case 'month': return 'Bulan: YYYY-MM, mis. 2026-01';
    case 'money': return 'Angka rupiah tanpa titik, mis. 5000000';
    case 'int': return 'Angka bulat';
    case 'num': return 'Angka desimal (titik), mis. -6.914744';
    case 'bool': return 'Ya / Tidak';
    case 'enum': return `Pilih salah satu: ${Object.values(ENUM[c.enum]).join(', ')}`;
    default: return 'Teks';
  }
}

// ---------------------------------------------------------------------------
// Bantuan umum
// ---------------------------------------------------------------------------
const empByPin = () => {
  const st = db.prepare('SELECT id, pin, name, role FROM employees WHERE pin = ?');
  return (pin) => st.get(pin);
};
function needEmployee(lookup, v) {
  const pin = parseCell({ h: 'ID', type: 'id' }, v);
  if (!pin) throw bad('Kolom "ID" wajib diisi.');
  const e = lookup(pin);
  if (!e) throw bad(`Karyawan dengan ID ${pin} belum terdaftar. Impor data karyawan dulu.`);
  return e;
}
function required(c, v) {
  if (isBlank(v)) throw bad(`Kolom "${c.h}" wajib diisi.`);
  return parseCell(c, v);
}
const mapUrl = (lat, lng) => (lat != null && lng != null ? `https://www.google.com/maps?q=${lat},${lng}` : '');
const col = (cols, key) => cols.find((c) => c.key === key);

function checkRange(q, maxDays) {
  const t = today();
  const from = isValidDate(q.from) ? q.from : `${t.slice(0, 7)}-01`;
  const to = isValidDate(q.to) ? q.to : t;
  if (from > to) throw bad('Tanggal awal harus sebelum tanggal akhir.');
  if (dateRange(from, to).length > maxDays) throw bad(`Rentang maksimal ${maxDays} hari.`);
  return { from, to };
}
const checkMonth = (q) => (isValidMonth(q.month) ? q.month : today().slice(0, 7));

// ---------------------------------------------------------------------------
// Definisi jenis data
// ---------------------------------------------------------------------------
const EMP_COLS = [
  { h: 'ID', key: 'pin', type: 'id', req: true, width: 10, ex: '102', aliases: ['ID Karyawan', 'ID Mesin', 'PIN', 'ID Personil', 'No ID', 'User ID', 'AC-No'] },
  { h: 'Nama', key: 'name', req: true, width: 26, ex: 'Hanz Pratama', aliases: ['Nama Karyawan', 'Nama Lengkap', 'Nama Personil', 'Name'], note: 'Wajib untuk karyawan baru.' },
  { h: 'Departemen', key: 'department', width: 16, ex: 'Penjualan', aliases: ['Divisi', 'Bagian', 'Department'] },
  { h: 'Cabang', key: 'branch', width: 16, ex: 'Kantor Pusat', aliases: ['Branch', 'Lokasi', 'Kantor', 'Area'], note: 'Nama cabang. Cabang baru dibuat otomatis. Isi "-" untuk mengosongkan.' },
  { h: 'Jabatan', key: 'position', width: 18, ex: 'Sales Lapangan', aliases: ['Posisi', 'Position'] },
  { h: 'Jadwal kerja', key: 'shift', width: 14, ex: 'Reguler', aliases: ['Shift', 'Jadwal'], note: 'Nama jadwal yang sudah ada di Pengaturan.' },
  { h: 'ID atasan', key: 'supervisor', type: 'id', width: 10, ex: '17', aliases: ['Atasan', 'ID Atasan Langsung'], note: 'ID karyawan atasan langsung. Isi "-" untuk menghapus.' },
  { h: 'Hak akses', key: 'role', type: 'enum', enum: 'role', width: 12, ex: 'Karyawan', aliases: ['Akses', 'Peran', 'Role'] },
  { h: 'Aktif', key: 'active', type: 'bool', width: 8, ex: 'Ya', aliases: ['Status aktif'] },
  { h: 'Karyawan lapangan', key: 'field_work', type: 'bool', width: 10, ex: 'Tidak', aliases: ['Lapangan', 'Sales lapangan'] },
  { h: 'Status kerja', key: 'employment_status', type: 'enum', enum: 'employment', width: 12, ex: 'Tetap' },
  { h: 'Tanggal masuk', key: 'join_date', type: 'date', width: 12, ex: '2024-03-01', aliases: ['Tgl masuk', 'Mulai kerja'] },
  { h: 'Email', key: 'email', width: 24, ex: 'hanz@contoh.com' },
  { h: 'NIK KTP', key: 'nik', type: 'id', private: true, width: 19, ex: '3273010101900001', aliases: ['NIK', 'No KTP'] },
  { h: 'Tempat lahir', key: 'birth_place', private: true, width: 14, ex: 'Bandung' },
  { h: 'Tanggal lahir', key: 'birth_date', type: 'date', private: true, width: 12, ex: '1990-01-01', aliases: ['Tgl lahir'] },
  { h: 'Jenis kelamin', key: 'gender', type: 'enum', enum: 'gender', private: true, width: 12, ex: 'Laki-laki', aliases: ['JK', 'Gender'] },
  { h: 'Agama', key: 'religion', type: 'enum', enum: 'religion', private: true, width: 10, ex: 'Islam' },
  { h: 'Status pernikahan', key: 'marital_status', type: 'enum', enum: 'marital', private: true, width: 14, ex: 'Menikah', aliases: ['Status nikah'] },
  { h: 'Alamat', key: 'address', private: true, width: 36, max: 500, ex: 'Jl. Merdeka No. 1, Bandung' },
  { h: 'No. HP', key: 'phone', type: 'id', private: true, width: 15, ex: '081234567890', aliases: ['HP', 'Telepon', 'No HP', 'No Telp'] },
  { h: 'Kontak darurat', key: 'emergency_name', private: true, width: 16, ex: 'Siti (istri)' },
  { h: 'HP darurat', key: 'emergency_phone', type: 'id', private: true, width: 15, ex: '081298765432' },
  { h: 'Bank', key: 'bank_name', private: true, width: 10, ex: 'BCA', aliases: ['Nama bank'] },
  { h: 'No. rekening', key: 'bank_account', type: 'id', private: true, width: 16, ex: '1234567890', aliases: ['Rekening', 'No rek'] },
  { h: 'Atas nama rekening', key: 'bank_holder', private: true, width: 18, ex: 'Hanz Pratama', aliases: ['Atas nama'] },
  { h: 'NPWP', key: 'npwp', type: 'id', private: true, width: 20, ex: '12.345.678.9-012.345' },
  { h: 'BPJS Kesehatan', key: 'bpjs_kes', type: 'id', private: true, width: 16, ex: '0001234567890' },
  { h: 'BPJS Ketenagakerjaan', key: 'bpjs_tk', type: 'id', private: true, width: 16, ex: '12345678901' },
  { h: 'Gaji pokok', key: 'salary_basic', type: 'money', private: true, width: 13, ex: 5000000 },
  { h: 'Tunjangan jabatan', key: 'allow_position', type: 'money', private: true, width: 13, ex: 0 },
  { h: 'Tunjangan transport', key: 'allow_transport', type: 'money', private: true, width: 13, ex: 500000 },
  { h: 'Tunjangan makan', key: 'allow_meal', type: 'money', private: true, width: 13, ex: 400000 },
  { h: 'Tunjangan lain', key: 'allow_other', type: 'money', private: true, width: 13, ex: 0 },
  { h: 'Catatan', key: 'notes', private: true, width: 28, max: 500, ex: '' },
];

const DATASETS = {
  karyawan: {
    title: 'Data karyawan', sheet: 'Karyawan',
    desc: 'Biodata, jadwal, atasan, hak akses, rekening, BPJS, gaji & tunjangan.',
    importNote: 'Baris dengan ID yang sudah ada akan diperbarui, ID baru ditambahkan. Sel kosong = tidak diubah, isi "-" untuk mengosongkan.',
    cols: EMP_COLS,
    export() {
      const rows = db.prepare(`SELECT e.*, s.name AS shift, sup.pin AS supervisor, br.name AS branch FROM employees e
        LEFT JOIN shifts s ON s.id = e.shift_id LEFT JOIN employees sup ON sup.id = e.supervisor_id LEFT JOIN branches br ON br.id = e.branch_id
        ORDER BY e.active DESC, e.name COLLATE NOCASE`).all();
      return { rows };
    },
    import(sheet, res, user) {
      const shifts = new Map(db.prepare('SELECT id, name FROM shifts').all().map((s) => [norm(s.name), s.id]));
      const defShift = db.prepare('SELECT MIN(id) AS id FROM shifts').get().id;
      const getByPin = db.prepare('SELECT * FROM employees WHERE pin = ?');
      const branches = new Map(db.prepare('SELECT id, name FROM branches').all().map((x) => [norm(x.name), x.id]));
      const newBranches = new Set();
      const skipped = EMP_COLS.filter((c) => c.private && user.isIT && sheet.present.has(c.key));
      if (skipped.length) res.warnings.push(`Kolom data pribadi & gaji diabaikan untuk peran IT: ${skipped.map((c) => c.h).join(', ')}.`);
      const supLinks = [];
      for (const { n, v } of sheet.rows) {
        try {
          const pin = parseCell(EMP_COLS[0], v.pin);
          if (!pin) throw bad('Kolom "ID" wajib diisi.');
          const ex = getByPin.get(pin);
          const b = ex ? { ...ex } : { pin, active: 1, role: 'karyawan', employment_status: 'tetap', shift_id: defShift };
          for (const c of EMP_COLS) {
            if (['pin', 'shift', 'supervisor', 'branch'].includes(c.key) || !sheet.present.has(c.key)) continue;
            if (c.private && user.isIT) continue;
            if (isBlank(v[c.key])) continue;
            b[c.key] = isClear(v[c.key]) ? (c.type === 'money' ? 0 : '') : parseCell(c, v[c.key]);
          }
          if (sheet.present.has('shift') && !isBlank(v.shift)) {
            const id = shifts.get(norm(text(v.shift)));
            if (!id) throw bad(`Jadwal kerja "${text(v.shift)}" belum ada. Buat dulu di Pengaturan → Jadwal kerja.`);
            b.shift_id = id;
          }
          if (sheet.present.has('branch') && !isBlank(v.branch)) {
            if (isClear(v.branch)) b.branch_id = null;
            else {
              const name = text(v.branch).trim().slice(0, 60);
              if (!branches.has(norm(name))) {
                branches.set(norm(name), Number(db.prepare('INSERT INTO branches(name) VALUES (?)').run(name).lastInsertRowid));
                newBranches.add(name);
              }
              b.branch_id = branches.get(norm(name));
            }
          }
          guardItEdit(user, ex, b);
          const clean = cleanEmployee(b, ex?.id);
          const cols = Object.keys(clean).filter((k) => k !== 'supervisor_id');
          if (ex) {
            db.prepare(`UPDATE employees SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => clean[k]), ex.id);
            res.updated++;
          } else {
            db.prepare(`INSERT INTO employees(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((k) => clean[k]));
            res.created++;
          }
          if (sheet.present.has('supervisor') && !isBlank(v.supervisor)) {
            supLinks.push([n, pin, isClear(v.supervisor) ? null : parseCell(col(EMP_COLS, 'supervisor'), v.supervisor)]);
          }
        } catch (e) { rowError(res, n, e); }
      }
      if (newBranches.size) res.warnings.push(`Cabang baru dibuat: ${[...newBranches].join(', ')}.`);
      // Atasan diproses setelah semua baris masuk, agar boleh merujuk karyawan baru di berkas yang sama.
      for (const [n, pin, supPin] of supLinks) {
        try {
          const me = getByPin.get(pin);
          let supId = null;
          if (supPin) {
            const s = getByPin.get(supPin);
            if (!s) throw bad(`ID atasan ${supPin} tidak ditemukan.`);
            if (s.id === me.id) throw bad('Atasan tidak boleh dirinya sendiri.');
            supId = s.id;
          }
          db.prepare('UPDATE employees SET supervisor_id = ? WHERE id = ?').run(supId, me.id);
        } catch (e) { rowError(res, n, e); }
      }
    },
  },

  jadwal: {
    title: 'Jadwal kerja', sheet: 'Jadwal kerja',
    desc: 'Shift dan jam masuk/pulang per hari.',
    importNote: 'Satu baris per hari kerja. Jadwal dengan nama yang sama diganti seluruh harinya; jadwal lain tidak berubah.',
    cols: [
      { h: 'Nama jadwal', key: 'name', req: true, width: 16, ex: 'Reguler', aliases: ['Shift', 'Nama shift', 'Jadwal'] },
      { h: 'Toleransi telat (menit)', key: 'tol', type: 'int', width: 12, ex: 4, aliases: ['Toleransi', 'Toleransi telat'], note: 'Telat dihitung jika lewat dari menit ini.' },
      { h: 'Hari', key: 'dow', type: 'enum', enum: 'day', req: true, width: 10, ex: 'Senin', aliases: ['Day'] },
      { h: 'Jam masuk', key: 'start', type: 'time', req: true, width: 10, ex: '08:00', aliases: ['Masuk', 'Start'] },
      { h: 'Jam pulang', key: 'end', type: 'time', req: true, width: 10, ex: '17:00', aliases: ['Pulang', 'End'] },
    ],
    export() {
      const order = [1, 2, 3, 4, 5, 6, 0];
      const { shifts } = attendance.loadShifts();
      const rows = [];
      for (const s of shifts) {
        for (const dow of order) {
          const d = s.days.get(dow);
          if (d) rows.push({ name: s.name, tol: s.late_tolerance, dow: String(dow), start: d.start, end: d.end });
        }
      }
      return { rows };
    },
    import(sheet, res) {
      const cols = this.cols;
      const groups = new Map();
      for (const { n, v } of sheet.rows) {
        try {
          const name = required(col(cols, 'name'), v.name);
          const g = groups.get(norm(name)) || { name, firstRow: n, tol: null, days: new Map(), bad: false };
          groups.set(norm(name), g);
          const dow = Number(required(col(cols, 'dow'), v.dow));
          if (g.days.has(dow)) throw bad(`Hari ${ENUM.day[dow]} untuk jadwal "${name}" tertulis dua kali.`);
          g.days.set(dow, { dow, start: required(col(cols, 'start'), v.start), end: required(col(cols, 'end'), v.end) });
          if (!isBlank(v.tol)) g.tol = parseCell(col(cols, 'tol'), v.tol);
        } catch (e) {
          rowError(res, n, e);
          const g = groups.get(norm(text(v.name))); if (g) g.bad = true;
        }
      }
      const existing = new Map(db.prepare('SELECT id, name, late_tolerance FROM shifts').all().map((s) => [norm(s.name), s]));
      for (const [key, g] of groups) {
        if (g.bad) { rowError(res, g.firstRow, bad(`Jadwal "${g.name}" tidak diimpor karena ada baris yang salah.`)); continue; }
        try {
          const ex = existing.get(key);
          const v = attendance.cleanShift({ name: g.name, late_tolerance: g.tol ?? ex?.late_tolerance ?? 4, days: [...g.days.values()] });
          attendance.saveShift(ex?.id || null, v);
          if (ex) res.updated++; else res.created++;
        } catch (e) { rowError(res, g.firstRow, e); }
      }
      res.unit = 'jadwal';
    },
  },

  potongan_telat: {
    title: 'Master potongan telat', sheet: 'Potongan telat',
    desc: 'Rentang menit keterlambatan dan nominal potongannya.',
    importNote: 'Seluruh aturan lama diganti dengan isi berkas.',
    cols: [
      { h: 'Telat dari (menit)', key: 'from_min', type: 'int', req: true, width: 14, ex: 5, aliases: ['Dari menit', 'Dari'] },
      { h: 'Sampai (menit)', key: 'to_min', type: 'int', width: 14, ex: 15, aliases: ['Sampai menit', 'Sampai'], note: 'Kosongkan = tanpa batas atas.' },
      { h: 'Potongan', key: 'amount', type: 'money', req: true, width: 14, ex: 20000, aliases: ['Nominal', 'Potongan (Rp)'] },
    ],
    export() { return { rows: attendance.getLateRules() }; },
    import(sheet, res) {
      const cols = this.cols;
      const rows = [];
      for (const { n, v } of sheet.rows) {
        try {
          rows.push({ from_min: required(col(cols, 'from_min'), v.from_min),
            to_min: isBlank(v.to_min) ? null : parseCell(col(cols, 'to_min'), v.to_min),
            amount: required(col(cols, 'amount'), v.amount) });
        } catch (e) { rowError(res, n, e); }
      }
      if (res.errors.length) return;
      try {
        attendance.replaceLateRules(attendance.cleanLateRules(rows));
        res.created = rows.length;
        res.warnings.push('Aturan potongan telat lama diganti dengan isi berkas ini.');
      } catch (e) { rowError(res, sheet.rows[0]?.n || 2, e); }
    },
  },

  libur: {
    title: 'Hari libur', sheet: 'Hari libur',
    desc: 'Libur nasional, cuti bersama, dan libur perusahaan. Tanggal ini tidak dihitung alpa.',
    importNote: 'Tanggal yang sudah ada diperbarui keterangannya, tanggal baru ditambahkan. Libur lain tidak dihapus.',
    cols: [
      { h: 'Tanggal', key: 'date', type: 'date', req: true, width: 12, ex: '2027-08-17', aliases: ['Tgl', 'Date'] },
      { h: 'Keterangan', key: 'name', req: true, width: 34, ex: 'Proklamasi Kemerdekaan', aliases: ['Nama libur', 'Libur', 'Nama', 'Hari libur'] },
      { h: 'Jenis', key: 'kind', width: 16, ex: 'Libur nasional', aliases: ['Tipe', 'Kategori'], note: 'Libur nasional, Cuti bersama, atau Libur perusahaan. Kosong = Libur nasional.' },
    ],
    export() {
      const { KINDS } = require('./holidays');
      return { rows: db.prepare('SELECT * FROM holidays ORDER BY date').all().map((r) => ({ ...r, kind: KINDS[r.kind] || r.kind })) };
    },
    import(sheet, res) {
      const holidays = require('./holidays');
      const byLabel = new Map(Object.entries(holidays.KINDS).flatMap(([k, l]) => [[norm(l), k], [norm(k), k], [norm(k.replace('_', ' ')), k]]));
      for (const { n, v } of sheet.rows) {
        try {
          const date = required(col(this.cols, 'date'), v.date);
          const name = required(col(this.cols, 'name'), v.name);
          let kind = 'nasional';
          if (!isBlank(v.kind)) {
            kind = byLabel.get(norm(text(v.kind)));
            if (!kind) throw bad(`Jenis "${text(v.kind)}" tidak dikenal. Pakai: ${Object.values(holidays.KINDS).join(', ')}.`);
          }
          if (holidays.upsert(holidays.clean({ date, name, kind }))) res.created++; else res.updated++;
        } catch (e) { rowError(res, n, e); }
      }
      res.unit = 'hari libur';
    },
  },

  log: {
    title: 'Log scan', sheet: 'Log scan', period: 'range', maxDays: 400,
    desc: 'Data mentah scan dari mesin dan absen online.',
    importNote: 'Cocok untuk memasukkan log dari mesin lain / BioCloud. Waktu yang sama untuk ID yang sama dilewati.',
    cols: [
      { h: 'ID', key: 'pin', type: 'id', req: true, width: 10, ex: '102', aliases: ['ID Karyawan', 'ID Personil', 'PIN', 'No ID', 'User ID', 'AC-No', 'Enroll ID', 'ID Mesin'] },
      { h: 'Nama', key: 'name', width: 24, exportOnly: true },
      { h: 'Waktu', key: 'ts', type: 'datetime', width: 20, ex: '2026-01-05 07:58:12',
        aliases: ['Tanggal Jam', 'Tanggal & Jam', 'Tanggal/Jam', 'Waktu scan', 'Date Time', 'DateTime', 'Check Time', 'Jam absen', 'Scan time', 'Tanggal Waktu'],
        note: 'Atau pakai dua kolom terpisah: "Tanggal" dan "Jam".' },
      { h: 'Tanggal', key: 'date', type: 'date', importOnly: true, aliases: ['Tgl', 'Date'] },
      { h: 'Jam', key: 'time', type: 'time', importOnly: true, aliases: ['Jam scan', 'Time'] },
      { h: 'Sumber', key: 'source', width: 16, exportOnly: true },
      { h: 'Mesin', key: 'device', width: 24, aliases: ['Nama mesin', 'SN', 'SN mesin', 'Serial', 'Device', 'Terminal'], note: 'Opsional: nama mesin, nomor seri (SN), atau IP mesin yang terdaftar di Mesin & cabang.' },
      { h: 'Cabang', key: 'branch', width: 16, exportOnly: true },
    ],
    needs: (present) => present.has('pin') && (present.has('ts') || (present.has('date') && present.has('time'))),
    needsText: 'ID dan Waktu (atau Tanggal + Jam)',
    export({ from, to, all }) {
      const rows = db.prepare(`SELECT l.pin, l.ts, l.source, e.name, d.name AS device, b.name AS branch FROM logs l LEFT JOIN employees e ON e.pin = l.pin
        LEFT JOIN devices d ON d.id = l.device_id LEFT JOIN branches b ON b.id = d.branch_id
        ${all ? '' : 'WHERE l.ts >= ? AND l.ts <= ?'} ORDER BY l.ts`).all(...(all ? [] : [`${from} 00:00:00`, `${to} 23:59:59`]));
      for (const r of rows) r.source = SOURCE[r.source] || r.source;
      return { rows };
    },
    import(sheet, res) {
      const cols = this.cols;
      const ins = db.prepare("INSERT OR IGNORE INTO logs(pin, ts, source, device_id) VALUES (?, ?, 'import', ?)");
      const devices = db.prepare('SELECT id, name, serial, ip FROM devices').all();
      const unknownDev = new Set();
      // Cocokkan teks kolom Mesin: nama mesin persis, nomor seri, atau alamat IP yang tertulis di dalamnya.
      const findDevice = (raw) => {
        const t = text(raw).trim();
        if (!t) return null;
        const byName = devices.find((x) => norm(x.name) === norm(t));
        if (byName) return byName.id;
        const up = t.toUpperCase();
        const bySerial = devices.find((x) => x.serial && up.includes(x.serial.toUpperCase()));
        if (bySerial) return bySerial.id;
        const byIp = devices.find((x) => x.ip && new RegExp(`(^|[^\\d.])${x.ip.replace(/\./g, '\\.')}($|[^\\d.])`).test(t));
        if (byIp) return byIp.id;
        unknownDev.add(t); return null;
      };
      const known = new Set(db.prepare('SELECT pin FROM employees').all().map((e) => e.pin));
      const unknown = new Set();
      const limit = `${today()} 23:59:59`;
      for (const { n, v } of sheet.rows) {
        try {
          const pin = required(col(cols, 'pin'), v.pin);
          let ts;
          if (!isBlank(v.ts)) ts = parseCell(col(cols, 'ts'), v.ts);
          else {
            const d = required(col(cols, 'date'), v.date);
            if (isBlank(v.time)) throw bad('Kolom "Jam" wajib diisi.');
            try { ts = `${d} ${parseTime(v.time, true)}`; } catch (e) { throw bad(`Kolom "Jam": ${e.message}`); }
          }
          if (ts > limit) throw bad(`Waktu ${ts} ada di masa depan.`);
          const devId = sheet.present.has('device') && !isBlank(v.device) ? findDevice(v.device) : null;
          if (Number(ins.run(pin, ts, devId).changes)) res.created++; else res.skipped++;
          if (!known.has(pin)) unknown.add(pin);
        } catch (e) { rowError(res, n, e); }
      }
      if (res.skipped) res.warnings.push(`${res.skipped} scan sudah ada sebelumnya, dilewati.`);
      if (unknownDev.size) res.warnings.push(`Mesin tidak dikenal (scan tetap disimpan tanpa mesin): ${[...unknownDev].slice(0, 5).join(', ')}${unknownDev.size > 5 ? ', …' : ''}. Daftarkan dulu di Mesin & cabang bila ingin scan ditandai cabangnya.`);
      if (unknown.size) res.warnings.push(`${unknown.size} ID belum terdaftar sebagai karyawan (${[...unknown].slice(0, 10).join(', ')}${unknown.size > 10 ? ', …' : ''}). Scan tetap disimpan, daftarkan karyawannya agar masuk rekap.`);
      res.unit = 'scan';
    },
  },

  keterangan: {
    title: 'Izin, sakit, cuti & dinas', sheet: 'Keterangan', period: 'range', maxDays: 400,
    desc: 'Keterangan tidak masuk per tanggal, termasuk yang berasal dari pengajuan.',
    importNote: 'Satu baris per karyawan per tanggal. Tanggal yang sudah punya keterangan akan diperbarui.',
    cols: [
      { h: 'ID', key: 'pin', type: 'id', req: true, width: 10, ex: '102', aliases: ['ID Karyawan', 'PIN'] },
      { h: 'Nama', key: 'name', width: 24, exportOnly: true },
      { h: 'Tanggal', key: 'date', type: 'date', req: true, width: 12, ex: '2026-01-06', aliases: ['Tgl'] },
      { h: 'Jenis', key: 'type', type: 'enum', enum: 'leave', req: true, width: 11, ex: 'Sakit', aliases: ['Keterangan', 'Jenis izin'] },
      { h: 'Ada surat', key: 'has_document', type: 'bool', width: 10, ex: 'Ya', aliases: ['Surat', 'Surat dokter', 'Dengan surat'], note: 'Izin/sakit tanpa surat kena potongan sesuai Pengaturan.' },
      { h: 'Catatan', key: 'note', width: 30, ex: 'Demam', aliases: ['Alasan', 'Keterangan tambahan'] },
      { h: 'Dari pengajuan', key: 'from_request', type: 'bool', width: 12, exportOnly: true },
    ],
    export({ from, to, all }) {
      const rows = db.prepare(`SELECT l.*, e.pin, e.name, (l.request_id IS NOT NULL) AS from_request FROM leaves l
        JOIN employees e ON e.id = l.employee_id ${all ? '' : 'WHERE l.date >= ? AND l.date <= ?'}
        ORDER BY l.date, e.name COLLATE NOCASE`).all(...(all ? [] : [from, to]));
      return { rows };
    },
    import(sheet, res) {
      const cols = this.cols;
      const lookup = empByPin();
      const exists = db.prepare('SELECT id FROM leaves WHERE employee_id = ? AND date = ?');
      const up = db.prepare(`INSERT INTO leaves(employee_id, date, type, note, has_document) VALUES (?,?,?,?,?)
        ON CONFLICT(employee_id, date) DO UPDATE SET type = excluded.type, note = excluded.note, has_document = excluded.has_document`);
      for (const { n, v } of sheet.rows) {
        try {
          const e = needEmployee(lookup, v.pin);
          const date = required(col(cols, 'date'), v.date);
          const type = required(col(cols, 'type'), v.type);
          const doc = isBlank(v.has_document) ? 0 : parseCell(col(cols, 'has_document'), v.has_document);
          const had = exists.get(e.id, date);
          up.run(e.id, date, type, isBlank(v.note) ? '' : parseCell(col(cols, 'note'), v.note).slice(0, 200), doc);
          if (had) res.updated++; else res.created++;
        } catch (e) { rowError(res, n, e); }
      }
    },
  },

  penyesuaian: {
    title: 'Bonus, lembur & potongan manual', sheet: 'Penyesuaian gaji', period: 'month', private: true,
    desc: 'Tambahan dan potongan gaji per bulan di luar gaji pokok.',
    importNote: 'Setiap baris ditambahkan sebagai item baru. Baris yang persis sama dengan data yang sudah ada dilewati.',
    cols: [
      { h: 'ID', key: 'pin', type: 'id', req: true, width: 10, ex: '102', aliases: ['ID Karyawan', 'PIN'] },
      { h: 'Nama', key: 'name', width: 24, exportOnly: true },
      { h: 'Bulan', key: 'month', type: 'month', req: true, width: 10, ex: '2026-01', aliases: ['Periode', 'Bulan gaji'] },
      { h: 'Jenis', key: 'kind', type: 'enum', enum: 'adjust', req: true, width: 11, ex: 'Bonus' },
      { h: 'Keterangan', key: 'label', width: 28, ex: 'Bonus target Desember', aliases: ['Label', 'Uraian'] },
      { h: 'Nominal', key: 'amount', type: 'money', req: true, width: 13, ex: 750000, aliases: ['Jumlah', 'Nominal (Rp)'] },
    ],
    export({ month, all }) {
      const rows = db.prepare(`SELECT a.*, e.pin, e.name FROM payroll_adjustments a JOIN employees e ON e.id = a.employee_id
        ${all ? '' : 'WHERE a.month = ?'} ORDER BY a.month, e.name COLLATE NOCASE, a.id`).all(...(all ? [] : [month]));
      return { rows };
    },
    import(sheet, res) {
      const cols = this.cols;
      const lookup = empByPin();
      const dup = db.prepare('SELECT 1 FROM payroll_adjustments WHERE employee_id=? AND month=? AND kind=? AND label=? AND amount=?');
      const ins = db.prepare('INSERT INTO payroll_adjustments(employee_id, month, kind, label, amount) VALUES (?,?,?,?,?)');
      for (const { n, v } of sheet.rows) {
        try {
          const e = needEmployee(lookup, v.pin);
          const month = required(col(cols, 'month'), v.month);
          const kind = required(col(cols, 'kind'), v.kind);
          const amount = required(col(cols, 'amount'), v.amount);
          if (amount <= 0) throw bad('Kolom "Nominal" harus lebih dari 0.');
          const label = isBlank(v.label) ? '' : parseCell(col(cols, 'label'), v.label).slice(0, 80);
          if (dup.get(e.id, month, kind, label, amount)) { res.skipped++; continue; }
          ins.run(e.id, month, kind, label, amount);
          res.created++;
        } catch (e) { rowError(res, n, e); }
      }
      if (res.skipped) res.warnings.push(`${res.skipped} baris sama persis dengan data yang sudah ada, dilewati.`);
    },
  },

  kunjungan: {
    title: 'Kunjungan sales', sheet: 'Kunjungan', period: 'range', maxDays: 400,
    desc: 'Check-in/out kunjungan toko karyawan lapangan, dengan lokasi.',
    importNote: 'Kunjungan dengan ID, pelanggan, dan waktu mulai yang sama dilewati.',
    cols: [
      { h: 'ID', key: 'pin', type: 'id', req: true, width: 10, ex: '102', aliases: ['ID Karyawan', 'PIN'] },
      { h: 'Nama', key: 'name', width: 22, exportOnly: true },
      { h: 'Pelanggan', key: 'customer', req: true, width: 24, ex: 'Toko Maju Jaya', aliases: ['Toko', 'Customer', 'Outlet', 'Nama toko'] },
      { h: 'Tujuan', key: 'purpose', width: 18, ex: 'Penagihan', aliases: ['Keperluan'] },
      { h: 'Mulai', key: 'started_at', type: 'datetime', req: true, width: 19, ex: '2026-01-05 09:15:00', aliases: ['Check-in', 'Waktu mulai', 'Masuk'] },
      { h: 'Selesai', key: 'ended_at', type: 'datetime', width: 19, ex: '2026-01-05 09:50:00', aliases: ['Check-out', 'Waktu selesai', 'Keluar'] },
      { h: 'Durasi (menit)', key: 'duration', type: 'int', width: 10, exportOnly: true },
      { h: 'Hasil', key: 'result', width: 28, ex: 'Order 20 karton', aliases: ['Hasil kunjungan', 'Catatan'] },
      { h: 'Latitude', key: 'lat', type: 'num', width: 11, ex: -6.914744, aliases: ['Lat'] },
      { h: 'Longitude', key: 'lng', type: 'num', width: 11, ex: 107.60981, aliases: ['Lng', 'Long'] },
      { h: 'Peta', key: 'map', width: 18, exportOnly: true },
    ],
    export({ from, to, all }) {
      const rows = db.prepare(`SELECT v.*, e.pin, e.name FROM visits v JOIN employees e ON e.id = v.employee_id
        ${all ? '' : 'WHERE v.started_at >= ? AND v.started_at <= ?'} ORDER BY v.started_at`)
        .all(...(all ? [] : [`${from} 00:00:00`, `${to} 23:59:59`]));
      for (const r of rows) {
        r.duration = r.ended_at ? Math.round((new Date(r.ended_at.replace(' ', 'T')) - new Date(r.started_at.replace(' ', 'T'))) / 60000) : null;
        r.map = mapUrl(r.lat, r.lng);
      }
      return { rows };
    },
    import(sheet, res) {
      const cols = this.cols;
      const lookup = empByPin();
      const dup = db.prepare('SELECT 1 FROM visits WHERE employee_id = ? AND started_at = ? AND customer = ?');
      const ins = db.prepare(`INSERT INTO visits(employee_id, customer, purpose, started_at, ended_at, result, lat, lng)
        VALUES (?,?,?,?,?,?,?,?)`);
      for (const { n, v } of sheet.rows) {
        try {
          const e = needEmployee(lookup, v.pin);
          const customer = required(col(cols, 'customer'), v.customer).slice(0, 120);
          const start = required(col(cols, 'started_at'), v.started_at);
          const end = isBlank(v.ended_at) ? null : parseCell(col(cols, 'ended_at'), v.ended_at);
          if (end && end < start) throw bad('Waktu selesai lebih awal dari waktu mulai.');
          const lat = isBlank(v.lat) ? null : parseCell(col(cols, 'lat'), v.lat);
          const lng = isBlank(v.lng) ? null : parseCell(col(cols, 'lng'), v.lng);
          if ((lat != null && Math.abs(lat) > 90) || (lng != null && Math.abs(lng) > 180)) throw bad('Koordinat tidak valid.');
          if (dup.get(e.id, start, customer)) { res.skipped++; continue; }
          ins.run(e.id, customer, isBlank(v.purpose) ? '' : text(v.purpose).slice(0, 120), start, end,
            isBlank(v.result) ? '' : text(v.result).slice(0, 300), lat, lng);
          res.created++;
        } catch (e) { rowError(res, n, e); }
      }
      if (res.skipped) res.warnings.push(`${res.skipped} kunjungan sudah ada, dilewati.`);
    },
  },

  kehadiran: {
    title: 'Kehadiran harian', sheet: 'Kehadiran', period: 'range', maxDays: 62,
    desc: 'Jam masuk/pulang, status, dan keterlambatan per karyawan per hari (hasil olahan).',
    cols: [
      { h: 'Tanggal', key: 'date', width: 12 }, { h: 'ID', key: 'pin', width: 10 }, { h: 'Nama', key: 'name', width: 24 },
      { h: 'Departemen', key: 'department', width: 16 }, { h: 'Cabang', key: 'branch', width: 14 }, { h: 'Jadwal', key: 'sched', width: 13 },
      { h: 'Masuk', key: 'in', width: 8 }, { h: 'Pulang', key: 'out', width: 8 }, { h: 'Status', key: 'status', width: 16 },
      { h: 'Telat (menit)', key: 'late_min', type: 'int', width: 10 },
      { h: 'Potongan telat', key: 'late_deduction', type: 'money', private: true, width: 13 },
      { h: 'Potongan tidak masuk', key: 'day_deduction', type: 'money', private: true, width: 13 },
      { h: 'Alasan potongan', key: 'deduct_reason', private: true, width: 16 },
      { h: 'Catatan keterangan', key: 'note', width: 22 },
      { h: 'Izin sebagian hari', key: 'permit_text', width: 28 }, { h: 'Scan terakhir sebelum jam pulang', key: 'last_scan', width: 14 },
      { h: 'WFH', key: 'wfh', type: 'bool', width: 7 }, { h: 'Absen online', key: 'online', type: 'bool', width: 9 },
    ],
    export({ from, to, branch }) {
      const rows = [];
      for (const d of dateRange(from, to)) {
        for (const r of attendance.daily(d, { branchId: branch })) {
          rows.push({ ...r, sched: r.shift ? `${r.shift.start}–${r.shift.end}` : 'Libur', status: STATUS[r.status] || r.status,
            permit_text: r.permit ? `${REQUEST_TYPES[r.permit.type]}: ${permits.describe(r.permit.type, r.permit.detail)}` : '',
            note: r.leave?.note || r.permit?.reason || '' });
        }
      }
      return { rows };
    },
  },

  rekap: {
    title: 'Rekap bulanan', sheet: 'Rekap', period: 'month',
    desc: 'Ringkasan hadir, telat, izin, alpa per karyawan, plus kode harian.',
    cols: [
      { h: 'ID', key: 'pin', width: 10 }, { h: 'Nama', key: 'name', width: 24 }, { h: 'Departemen', key: 'department', width: 16 },
      { h: 'Cabang', key: 'branch', width: 14 },
      { h: 'Hari kerja', key: 'workdays', type: 'int', width: 8 }, { h: 'Hadir', key: 'hadir', type: 'int', width: 7 },
      { h: 'WFH', key: 'wfh', type: 'int', width: 6 }, { h: 'Terlambat', key: 'terlambat', type: 'int', width: 8 },
      { h: 'Total telat (menit)', key: 'late_min', type: 'int', width: 10 },
      { h: 'Potongan telat', key: 'late_deduction', type: 'money', private: true, width: 13 },
      { h: 'Tanpa scan pulang', key: 'tanpa_pulang', type: 'int', width: 9 },
      { h: 'Izin telat', key: 'izin_telat', type: 'int', width: 7 }, { h: 'Izin setengah hari', key: 'setengah', type: 'int', width: 9 }, { h: 'Izin', key: 'izin', type: 'int', width: 6 },
      { h: 'Sakit', key: 'sakit', type: 'int', width: 6 }, { h: 'Cuti', key: 'cuti', type: 'int', width: 6 },
      { h: 'Dinas', key: 'dinas', type: 'int', width: 6 }, { h: 'Alpa', key: 'alpa', type: 'int', width: 6 },
      { h: 'Tanpa surat', key: 'nodoc', type: 'int', width: 8 },
      { h: 'Potongan tidak masuk', key: 'day_deduction', type: 'money', private: true, width: 13 },
    ],
    export({ month, branch }) {
      const rows = attendance.monthly(month, { branchId: branch });
      const extra = daysOfMonth(month).map((d) => ({ h: d.slice(8), key: `d${d.slice(8)}`, width: 11 }));
      for (const r of rows) {
        r.day_deduction = r.absent_deduction + r.nodoc_deduction + r.half_deduction;
        for (const d of r.days) r[`d${d.date.slice(8)}`] = d.in ? `${d.in}-${d.out || ''}` : DAY_CODE[d.status] ?? '';
      }
      return { rows, extraCols: extra, legend: 'Kode harian: jam masuk-pulang, A = alpa, I = izin, S = sakit, C = cuti, D = dinas, L = libur.' };
    },
  },

  pengajuan: {
    title: 'Pengajuan & persetujuan', sheet: 'Pengajuan', period: 'range', maxDays: 400,
    desc: 'Pengajuan WFH, izin (termasuk telat & setengah hari), sakit, cuti, dinas beserta keputusan atasan.',
    cols: [
      { h: 'Diajukan', key: 'created_at', width: 18 }, { h: 'ID', key: 'pin', width: 10 }, { h: 'Nama', key: 'name', width: 22 },
      { h: 'Jenis', key: 'type', width: 16 }, { h: 'Rincian', key: 'detail', width: 28 }, { h: 'Dari', key: 'date_from', width: 11 }, { h: 'Sampai', key: 'date_to', width: 11 },
      { h: 'Alasan', key: 'reason', width: 30 }, { h: 'Status', key: 'status', width: 11 },
      { h: 'Diputuskan oleh', key: 'approver_name', width: 18 }, { h: 'Waktu keputusan', key: 'decided_at', width: 18 },
      { h: 'Catatan keputusan', key: 'decision_note', width: 24 }, { h: 'Lampiran', key: 'has_file', type: 'bool', width: 9 },
    ],
    export({ from, to, all }) {
      const rows = db.prepare(`SELECT r.*, e.pin, e.name, (r.attachment_id IS NOT NULL) AS has_file FROM requests r
        JOIN employees e ON e.id = r.employee_id ${all ? '' : 'WHERE r.date_to >= ? AND r.date_from <= ?'}
        ORDER BY r.date_from, r.id`).all(...(all ? [] : [from, to]));
      for (const r of rows) { r.detail = permits.describe(r.type, r.detail); r.type = REQUEST_TYPES[r.type] || r.type; r.status = REQ_STATUS[r.status] || r.status; }
      return { rows };
    },
  },

  online: {
    title: 'Absen online', sheet: 'Absen online', period: 'range', maxDays: 400,
    desc: 'Absen dari HP (WFH/lapangan) dengan lokasi GPS.',
    cols: [
      { h: 'Waktu', key: 'ts', width: 19 }, { h: 'ID', key: 'pin', width: 10 }, { h: 'Nama', key: 'name', width: 22 },
      { h: 'Mode', key: 'mode', width: 10 }, { h: 'Catatan', key: 'note', width: 28 },
      { h: 'Latitude', key: 'lat', type: 'num', width: 11 }, { h: 'Longitude', key: 'lng', type: 'num', width: 11 },
      { h: 'Akurasi (m)', key: 'accuracy', type: 'int', width: 9 }, { h: 'Peta', key: 'map', width: 18 },
      { h: 'Swafoto', key: 'has_selfie', type: 'bool', width: 8 },
    ],
    export({ from, to, all }) {
      const rows = db.prepare(`SELECT o.*, e.pin, e.name, (o.selfie_id IS NOT NULL) AS has_selfie FROM online_logs o
        JOIN employees e ON e.id = o.employee_id ${all ? '' : 'WHERE o.ts >= ? AND o.ts <= ?'} ORDER BY o.ts`)
        .all(...(all ? [] : [`${from} 00:00:00`, `${to} 23:59:59`]));
      for (const r of rows) { r.mode = ONLINE_MODE[r.mode] || r.mode; r.map = mapUrl(r.lat, r.lng); r.accuracy = r.accuracy == null ? null : Math.round(r.accuracy); }
      return { rows };
    },
  },

  gaji: {
    title: 'Penggajian', sheet: 'Penggajian', period: 'month', private: true,
    desc: 'Rincian gaji bersih per karyawan: pokok, tunjangan, bonus, potongan.',
    cols: [
      { h: 'ID', key: 'pin', width: 10 }, { h: 'Nama', key: 'name', width: 24 }, { h: 'Departemen', key: 'department', width: 16 },
      { h: 'Jabatan', key: 'position', width: 16 }, { h: 'NIK KTP', key: 'nik', width: 19 }, { h: 'Rekening', key: 'bank', width: 28 },
      { h: 'Hari kerja', key: 'workdays', type: 'int', width: 8 }, { h: 'Hadir', key: 'hadir', type: 'int', width: 7 },
      { h: 'Terlambat', key: 'terlambat', type: 'int', width: 8 }, { h: 'Alpa', key: 'alpa', type: 'int', width: 6 },
      { h: 'Gaji pokok', key: 'basic', type: 'money', width: 13 }, { h: 'Tunjangan', key: 'allowances', type: 'money', width: 13 },
      { h: 'Bonus/lembur', key: 'bonus', type: 'money', width: 13 }, { h: 'Pendapatan kotor', key: 'gross', type: 'money', width: 14 },
      { h: 'Potongan telat', key: 'late_deduction', type: 'money', width: 13 },
      { h: 'Potongan tidak masuk', key: 'absent_deduction', type: 'money', width: 13 },
      { h: 'Potongan lain', key: 'other_deduction', type: 'money', width: 13 },
      { h: 'Total potongan', key: 'deductions_total', type: 'money', width: 13 },
      { h: 'Gaji bersih', key: 'net', type: 'money', width: 14 },
    ],
    export({ month }) {
      const rows = payroll.compute(month).map((r) => ({ ...r, ...r.attendance }));
      return { rows, totals: ['basic', 'allowances', 'bonus', 'gross', 'late_deduction', 'absent_deduction', 'other_deduction', 'deductions_total', 'net'] };
    },
  },
};

// Urutan dalam satu berkas backup: yang dirujuk lebih dulu (jadwal → karyawan → data lain).
const BACKUP_ORDER = ['jadwal', 'potongan_telat', 'libur', 'karyawan', 'keterangan', 'penyesuaian', 'kunjungan', 'pengajuan', 'online', 'log'];
const IMPORT_ORDER = ['jadwal', 'potongan_telat', 'libur', 'karyawan', 'keterangan', 'penyesuaian', 'kunjungan', 'log'];

function rowError(res, n, e) {
  if (!e.status) {
    if (/UNIQUE/i.test(e.message || '')) e = bad(/nik/i.test(e.message) ? 'NIK sudah dipakai karyawan lain.' : 'Data ganda (sudah ada).');
    else throw e;
  }
  res.errorCount++;
  if (res.errors.length < 300) res.errors.push({ row: n, msg: e.message });
}

const canUse = (ds, user) => !(ds.private && user.isIT);
const colsFor = (ds, user, mode) => ds.cols.filter((c) => !(c.private && user.isIT)
  && !(mode === 'export' && c.importOnly) && !(mode === 'import' && c.exportOnly));

function getDataset(key, user) {
  const ds = DATASETS[key];
  if (!ds) throw bad('Jenis data tidak dikenal.', 404);
  if (!canUse(ds, user)) throw bad('Data ini hanya untuk admin HRD.', 403);
  return ds;
}

function list(user) {
  return Object.entries(DATASETS).filter(([, ds]) => canUse(ds, user)).map(([key, ds]) => ({
    key, title: ds.title, desc: ds.desc, period: ds.period || null, maxDays: ds.maxDays || null,
    canImport: typeof ds.import === 'function', importNote: ds.importNote || '',
    columns: typeof ds.import === 'function' ? colsFor(ds, user, 'import').map((c) => ({ h: c.h, req: !!c.req })) : [],
  }));
}

// ---------------------------------------------------------------------------
// Menulis workbook
// ---------------------------------------------------------------------------
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EDF8' } };
function addSheet(wb, name, cols, rows, { validations = false, totals = null } = {}) {
  const ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({
    header: c.h, key: c.key, width: c.width || Math.max(10, c.h.length + 2),
    style: c.type === 'id' ? { numFmt: '@' } : c.type === 'money' ? { numFmt: '#,##0' } : {},
  }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FF1E2B4A' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 30;
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.fill = HEAD_FILL;
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFB8C4DA' } } };
    if (c.req) cell.font = { bold: true, color: { argb: 'FF1D4ED8' } };
    if (c.note && validations) cell.note = c.note;
  });
  for (const r of rows) ws.addRow(cols.map((c) => outValue(c, r[c.key])));
  if (totals && rows.length) {
    const tr = ws.addRow(cols.map((c, i) => (i === 1 ? 'TOTAL' : totals.includes(c.key) ? rows.reduce((n, r) => n + (Number(r[c.key]) || 0), 0) : null)));
    tr.font = { bold: true };
  }
  if (cols.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  if (validations) {
    const last = Math.max(rows.length + 500, 1000);
    cols.forEach((c, i) => {
      const options = c.type === 'bool' ? ['Ya', 'Tidak'] : c.type === 'enum' ? Object.values(ENUM[c.enum]) : null;
      if (!options) return;
      const letter = ws.getColumn(i + 1).letter;
      ws.dataValidations.add(`${letter}2:${letter}${last}`, {
        type: 'list', allowBlank: true, showErrorMessage: false, formulae: [`"${options.join(',')}"`],
      });
    });
  }
  return ws;
}

function addGuide(wb, ds, cols, extra = []) {
  const ws = wb.addWorksheet('Petunjuk');
  ws.columns = [{ width: 24 }, { width: 9 }, { width: 70 }, { width: 24 }];
  ws.addRow([ds.title]).font = { bold: true, size: 14 };
  if (ds.importNote) ws.addRow([ds.importNote]);
  for (const t of extra) ws.addRow([t]);
  ws.addRow(['Baris pertama sheet data adalah judul kolom, jangan diubah. Urutan kolom bebas, kolom yang tidak dipakai boleh dihapus.']);
  ws.addRow([]);
  const h = ws.addRow(['Kolom', 'Wajib', 'Format / pilihan', 'Contoh']);
  h.font = { bold: true };
  h.eachCell((c) => { c.fill = HEAD_FILL; });
  for (const c of cols) {
    ws.addRow([c.h, c.req ? 'Ya' : '', [fmtHint(c), c.note].filter(Boolean).join('. '), c.ex ?? '']);
  }
  ws.getColumn(3).alignment = { wrapText: true, vertical: 'top' };
}

function newWorkbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Web Absensi';
  wb.created = new Date();
  return wb;
}

async function exportWorkbook(key, q, user) {
  const wb = newWorkbook();
  if (key === 'backup') {
    for (const k of BACKUP_ORDER) {
      const ds = DATASETS[k];
      if (!canUse(ds, user)) continue;
      addSheet(wb, ds.sheet, colsFor(ds, user, 'export'), ds.export({ all: true }).rows);
    }
    const info = wb.addWorksheet('Info');
    info.columns = [{ width: 26 }, { width: 50 }];
    info.addRows([['Perusahaan', getSettings().company_name], ['Diekspor', fmtDateTime(new Date())],
      ['Isi', user.isIT ? 'Backup tanpa data pribadi & gaji (diekspor oleh peran IT)' : 'Backup lengkap'],
      ['Catatan', 'Berkas ini bisa diimpor kembali lewat Impor & Ekspor → Backup lengkap. Foto KTP, swafoto, dan lampiran tidak termasuk.']]);
    return { wb, filename: `backup-absensi-${today()}.xlsx` };
  }
  const ds = getDataset(key, user);
  const params = {};
  let suffix = '';
  if (ds.period === 'range') { Object.assign(params, checkRange(q, ds.maxDays || 400)); suffix = `-${params.from}_${params.to}`; }
  if (ds.period === 'month') { params.month = checkMonth(q); suffix = `-${params.month}`; }
  if (q.branch === 'none' || /^\d+$/.test(q.branch || '')) params.branch = q.branch === 'none' ? 'none' : Number(q.branch);
  const out = ds.export(params);
  const cols = [...colsFor(ds, user, 'export'), ...(out.extraCols || [])];
  addSheet(wb, ds.sheet, cols, out.rows, { totals: out.totals });
  if (out.legend) wb.worksheets[0].addRow([]).getCell(1).value = out.legend;
  return { wb, filename: `${key}${suffix}.xlsx` };
}

function templateWorkbook(key, user) {
  const wb = newWorkbook();
  if (key === 'backup') throw bad('Untuk backup, gunakan berkas hasil ekspor "Backup lengkap".');
  const ds = getDataset(key, user);
  if (typeof ds.import !== 'function') throw bad('Data ini hanya bisa diekspor.');
  const cols = colsFor(ds, user, 'import');
  addSheet(wb, ds.sheet, cols, [], { validations: true });
  addGuide(wb, ds, cols, key === 'karyawan' && user.isIT ? ['Template ini tanpa kolom data pribadi & gaji (peran IT).'] : []);
  return { wb, filename: `template-${key}.xlsx` };
}

async function toBuffer(wb) { return Buffer.from(await wb.xlsx.writeBuffer()); }

// ---------------------------------------------------------------------------
// Impor
// ---------------------------------------------------------------------------
function headerMap(ws, rowNo, cols) {
  const map = new Map();
  const row = ws.getRow(rowNo);
  row.eachCell({ includeEmpty: false }, (cell, colNo) => {
    const n = norm(text(cell.value));
    if (!n) return;
    const c = cols.find((x) => norm(x.h) === n || (x.aliases || []).some((a) => norm(a) === n));
    if (c && !map.has(c.key)) map.set(c.key, colNo);
  });
  return map;
}

function readSheet(ws, cols) {
  let best = null;
  for (let r = 1; r <= Math.min(5, ws.rowCount); r++) {
    const map = headerMap(ws, r, cols);
    if (!best || map.size > best.map.size) best = { r, map };
  }
  if (!best || !best.map.size) return null;
  const rows = [];
  for (let r = best.r + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const v = {};
    let any = false;
    for (const [key, colNo] of best.map) {
      const val = raw(row.getCell(colNo).value);
      if (!isBlank(val)) any = true;
      v[key] = val;
    }
    if (any) rows.push({ n: r, v });
    if (rows.length > MAX_IMPORT_ROWS) throw bad(`Maksimal ${MAX_IMPORT_ROWS.toLocaleString('id-ID')} baris per impor.`);
  }
  return { headerRow: best.r, present: new Set(best.map.keys()), rows };
}

const hasRequired = (ds, cols, present) => (ds.needs ? ds.needs(present) : cols.filter((c) => c.req).every((c) => present.has(c.key)));
const requiredText = (ds, cols) => ds.needsText || cols.filter((c) => c.req).map((c) => c.h).join(', ');

function pickSheet(wb, ds, cols, exactOnly) {
  const sheets = wb.worksheets.filter((w) => w.state !== 'hidden');
  const byName = sheets.find((w) => norm(w.name) === norm(ds.sheet));
  if (byName || exactOnly) return byName || null;
  for (const w of sheets) {
    if (/^petunjuk$|^info$/i.test(w.name)) continue;
    const s = readSheet(w, cols);
    if (s && hasRequired(ds, cols, s.present)) return w;
  }
  return null;
}

async function runImport(key, buf, user, { dry }) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch {
    throw bad('Berkas tidak bisa dibaca. Pastikan formatnya Excel .xlsx (bukan .xls/.csv): di Excel pilih Simpan Sebagai → Excel Workbook.');
  }
  const isBackup = key === 'backup';
  const keys = isBackup ? IMPORT_ORDER.filter((k) => canUse(DATASETS[k], user)) : [key];
  if (!isBackup) {
    const ds = getDataset(key, user);
    if (typeof ds.import !== 'function') throw bad('Data ini hanya bisa diekspor.');
  }

  // Semua sheet diperiksa dulu (tanpa menyentuh database), baru kemudian diproses dalam satu transaksi.
  const jobs = [];
  for (const k of keys) {
    const ds = DATASETS[k];
    const cols = colsFor(ds, { isIT: false }, 'import'); // kolom pribadi tetap dikenali agar bisa diberi peringatan
    const ws = pickSheet(wb, ds, cols, isBackup);
    if (!ws) {
      if (isBackup) continue;
      throw bad(`Tidak ditemukan sheet dengan kolom wajib: ${requiredText(ds, cols)}. Unduh template untuk melihat formatnya.`);
    }
    const sheet = readSheet(ws, cols);
    if (!sheet || !hasRequired(ds, cols, sheet.present)) {
      throw bad(`Sheet "${ws.name}": kolom wajib tidak lengkap (${requiredText(ds, cols)}).`);
    }
    jobs.push({ k, ds, ws, sheet });
  }
  if (!jobs.length) throw bad('Tidak ada sheet yang dikenali. Gunakan berkas hasil ekspor "Backup lengkap".');

  const results = [];
  db.exec('BEGIN');
  try {
    for (const { k, ds, ws, sheet } of jobs) {
      const res = { key: k, title: ds.title, sheet: ws.name, total: sheet.rows.length, created: 0, updated: 0, skipped: 0,
        errorCount: 0, errors: [], warnings: [], unit: 'baris' };
      ds.import(sheet, res, user);
      results.push(res);
    }
    db.exec(dry ? 'ROLLBACK' : 'COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  return { dry: !!dry, results };
}

module.exports = { XLSX_MIME, list, exportWorkbook, templateWorkbook, toBuffer, runImport, DATASETS,
  _test: { parseDate, parseTime, parseDateTime, parseMonth, parseMoney, parseBool, parseEnum, parseId } };
