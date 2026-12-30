// Database SQLite (bawaan Node 22+), tanpa dependensi native.
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

// Lokasi database & unggahan. Bisa dipindah dengan variabel lingkungan DATA_DIR.
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const uploadDir = path.join(dataDir, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'absensi.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,          -- default HH:MM (dipakai saat menambah hari)
  end_time TEXT NOT NULL,
  late_tolerance INTEGER NOT NULL DEFAULT 4  -- menit; lewat dari ini = terlambat
);

-- Jadwal per hari: baris ada = hari kerja
CREATE TABLE IF NOT EXISTS shift_days (
  shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  dow INTEGER NOT NULL,              -- 0=Minggu ... 6=Sabtu
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  PRIMARY KEY (shift_id, dow)
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pin TEXT NOT NULL UNIQUE,          -- ID karyawan = ID pengguna di mesin
  name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pin TEXT NOT NULL,
  ts TEXT NOT NULL,                  -- YYYY-MM-DD HH:MM:SS (waktu lokal)
  source TEXT NOT NULL DEFAULT 'tcp',-- tcp | adms | online | demo
  verify TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE(pin, ts)
);
CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts);

CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  type TEXT NOT NULL,                -- izin | sakit | cuti | dinas
  note TEXT NOT NULL DEFAULT '',
  UNIQUE(employee_id, date)
);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER REFERENCES employees(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                -- photo | ktp | doc | selfie | other
  path TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  original_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Pengajuan WFH / izin / sakit / cuti / dinas, disetujui atasan
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  attachment_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected | cancelled
  approver_name TEXT,
  decided_at TEXT,
  decision_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_requests_emp ON requests(employee_id, status);

-- Detail absen online (lokasi + swafoto)
CREATE TABLE IF NOT EXISTS online_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  ts TEXT NOT NULL,
  lat REAL, lng REAL, accuracy REAL,
  selfie_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  mode TEXT NOT NULL DEFAULT 'wfh',
  note TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_online_ts ON online_logs(ts);

-- Kunjungan sales / karyawan lapangan (terpisah dari absen masuk/pulang)
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  customer TEXT NOT NULL,            -- nama toko / pelanggan
  purpose TEXT NOT NULL DEFAULT '',  -- tujuan kunjungan
  started_at TEXT NOT NULL,
  lat REAL, lng REAL, accuracy REAL,
  selfie_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  ended_at TEXT,
  end_lat REAL, end_lng REAL,
  result TEXT NOT NULL DEFAULT ''    -- hasil kunjungan
);
CREATE INDEX IF NOT EXISTS idx_visits_start ON visits(started_at);
CREATE INDEX IF NOT EXISTS idx_visits_emp ON visits(employee_id, started_at);

-- Aturan potongan keterlambatan (master)
CREATE TABLE IF NOT EXISTS late_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_min INTEGER NOT NULL,
  to_min INTEGER,                    -- NULL = tanpa batas atas
  amount INTEGER NOT NULL
);

-- Bonus / lembur / potongan manual per bulan
CREATE TABLE IF NOT EXISTS payroll_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month TEXT NOT NULL,               -- YYYY-MM
  kind TEXT NOT NULL,                -- bonus | lembur | tunjangan | potongan | kasbon
  label TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_adj_month ON payroll_adjustments(month);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                -- admin | employee
  employee_id INTEGER REFERENCES employees(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  ok INTEGER NOT NULL DEFAULT 0,
  fetched INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Hari libur nasional, cuti bersama, dan libur perusahaan: bukan hari kerja, tidak dihitung alpa
CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'nasional',
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Cabang / lokasi kantor
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Mesin absensi. mode tcp = server menarik data lewat LAN; adms = mesin mengirim sendiri (push).
-- approved 0 = mesin push baru yang belum disetujui admin (datanya ditolak dulu, mesin akan mengirim ulang).
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  serial TEXT NOT NULL DEFAULT '',
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  mode TEXT NOT NULL DEFAULT 'tcp',
  ip TEXT NOT NULL DEFAULT '',
  port INTEGER NOT NULL DEFAULT 4370,
  approved INTEGER NOT NULL DEFAULT 1,
  last_seen TEXT,
  last_ip TEXT NOT NULL DEFAULT '',
  info TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_serial ON devices(serial) WHERE serial <> '';
`);

// ---------- Migrasi kolom (aman dijalankan berulang) ----------
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
const EMP_COLS = {
  nik: "TEXT NOT NULL DEFAULT ''",            // NIK KTP (16 digit)
  birth_place: "TEXT NOT NULL DEFAULT ''",
  birth_date: "TEXT NOT NULL DEFAULT ''",
  gender: "TEXT NOT NULL DEFAULT ''",
  religion: "TEXT NOT NULL DEFAULT ''",
  marital_status: "TEXT NOT NULL DEFAULT ''",
  address: "TEXT NOT NULL DEFAULT ''",
  phone: "TEXT NOT NULL DEFAULT ''",
  email: "TEXT NOT NULL DEFAULT ''",
  join_date: "TEXT NOT NULL DEFAULT ''",
  employment_status: "TEXT NOT NULL DEFAULT 'tetap'",
  bank_name: "TEXT NOT NULL DEFAULT ''",
  bank_account: "TEXT NOT NULL DEFAULT ''",
  bank_holder: "TEXT NOT NULL DEFAULT ''",
  npwp: "TEXT NOT NULL DEFAULT ''",
  bpjs_kes: "TEXT NOT NULL DEFAULT ''",
  bpjs_tk: "TEXT NOT NULL DEFAULT ''",
  emergency_name: "TEXT NOT NULL DEFAULT ''",
  emergency_phone: "TEXT NOT NULL DEFAULT ''",
  notes: "TEXT NOT NULL DEFAULT ''",
  photo_id: 'INTEGER',
  ktp_id: 'INTEGER',
  role: "TEXT NOT NULL DEFAULT 'karyawan'",   // karyawan | atasan | admin
  supervisor_id: 'INTEGER',
  password_hash: 'TEXT',
  salary_basic: 'INTEGER NOT NULL DEFAULT 0',
  allow_position: 'INTEGER NOT NULL DEFAULT 0',
  allow_transport: 'INTEGER NOT NULL DEFAULT 0',
  allow_meal: 'INTEGER NOT NULL DEFAULT 0',
  allow_other: 'INTEGER NOT NULL DEFAULT 0',
  field_work: 'INTEGER NOT NULL DEFAULT 0',   // karyawan lapangan (sales outdoor): boleh absen online tiap hari kerja
};
for (const [c, d] of Object.entries(EMP_COLS)) addColumn('employees', c, d);
addColumn('employees', 'branch_id', 'INTEGER REFERENCES branches(id) ON DELETE SET NULL');
addColumn('logs', 'device_id', 'INTEGER REFERENCES devices(id) ON DELETE SET NULL');
addColumn('sync_history', 'device_id', 'INTEGER REFERENCES devices(id) ON DELETE SET NULL');
addColumn('leaves', 'has_document', 'INTEGER NOT NULL DEFAULT 0');
addColumn('leaves', 'request_id', 'INTEGER');
addColumn('requests', 'detail', "TEXT NOT NULL DEFAULT ''"); // izin telat: jam datang; setengah hari: pagi | siang (lihat permits.js)
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_emp_nik ON employees(nik) WHERE nik <> ''");

const DEFAULT_SETTINGS = {
  company_name: 'Perusahaan Anda',
  device_mode: 'tcp',          // tcp | adms | demo
  device_ip: '192.168.1.201',
  device_port: '4370',
  device_timeout: '10000',
  device_inport: '5200',
  sync_interval: '5',          // menit, 0 = mati
  adms_serial: '',
  work_days: '1,2,3,4,5,6',    // lama; kini diganti jadwal per shift
  online_mode: 'wfh',          // wfh = hanya hari WFH disetujui | all = semua karyawan boleh
  require_selfie: '1',
  require_location: '1',
  deduct_absent_per_day: '0',  // alpa (tanpa keterangan)
  deduct_nodoc_per_day: '0',   // izin/sakit tanpa surat
  deduct_half_day: '0',        // izin setengah hari yang disetujui
  late_permit_free: '1',       // 1 = izin telat yang disetujui tidak kena potongan telat
  break_start: '12:00',        // jam istirahat
  break_end: '13:00',          // batas untuk izin setengah hari & kerja di hari libur
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insSetting.run(k, v);

// Shift awal: Senin–Jumat 08:00–17:00, Sabtu 08:00–16:00
if (db.prepare('SELECT COUNT(*) AS n FROM shifts').get().n === 0) {
  db.prepare('INSERT INTO shifts(name, start_time, end_time, late_tolerance) VALUES (?,?,?,?)')
    .run('Reguler', '08:00', '17:00', 4);
}
if (db.prepare('SELECT COUNT(*) AS n FROM shift_days').get().n === 0) {
  const ins = db.prepare('INSERT INTO shift_days(shift_id, dow, start_time, end_time) VALUES (?,?,?,?)');
  const first = db.prepare('SELECT MIN(id) AS id FROM shifts').get().id;
  for (const s of db.prepare('SELECT * FROM shifts').all()) {
    if (s.id === first) {
      for (const d of [1, 2, 3, 4, 5]) ins.run(s.id, d, '08:00', '17:00');
      ins.run(s.id, 6, '08:00', '16:00');
      // Telat dihitung mulai menit ke-5 (08:05) sesuai aturan potongan
      db.prepare('UPDATE shifts SET late_tolerance = 4 WHERE id = ?').run(s.id);
    } else {
      for (const d of [1, 2, 3, 4, 5]) ins.run(s.id, d, s.start_time, s.end_time);
    }
  }
}

// Aturan telat awal: 08:05–08:15 = 20rb, 08:16–08:30 = 40rb
if (db.prepare('SELECT COUNT(*) AS n FROM late_rules').get().n === 0) {
  const ins = db.prepare('INSERT INTO late_rules(from_min, to_min, amount) VALUES (?,?,?)');
  ins.run(5, 15, 20000);
  ins.run(16, 30, 40000);
}

// Satu mesin lama (dari Pengaturan) → baris pertama di tabel mesin, cabang "Kantor Pusat".
if (db.prepare('SELECT COUNT(*) AS n FROM devices').get().n === 0) {
  const s = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  db.prepare("INSERT OR IGNORE INTO branches(name) VALUES ('Kantor Pusat')").run();
  const branchId = db.prepare("SELECT id FROM branches WHERE name = 'Kantor Pusat'").get().id;
  const devId = db.prepare(`INSERT INTO devices(name, serial, branch_id, mode, ip, port) VALUES (?, ?, ?, ?, ?, ?)`)
    .run('BioFinger AF-201', (s.adms_serial || '').trim(), branchId, s.device_mode === 'adms' ? 'adms' : 'tcp',
      s.device_ip || '', Number(s.device_port) || 4370).lastInsertRowid;
  db.prepare('UPDATE logs SET device_id = ? WHERE device_id IS NULL AND source IN (\'tcp\', \'adms\')').run(devId);
}
db.exec('CREATE INDEX IF NOT EXISTS idx_logs_device ON logs(device_id)');

function getSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

function setSettings(obj) {
  const up = db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(obj)) {
    if (k in DEFAULT_SETTINGS) up.run(k, String(v ?? ''));
  }
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, getSettings, setSettings, tx, uploadDir };
