// Data contoh untuk mencoba aplikasi tanpa mesin.
// Semua akun karyawan contoh memakai kata sandi: demo1234
const { db, tx } = require('./db');
const { fmtDate, fmtDateTime, pad } = require('./time');
const auth = require('./auth');

const DEMO_PASSWORD = 'demo1234';

// [nama, departemen, jabatan, gender, gaji pokok, role]
const PEOPLE = [
  ['Rina Kartika', 'Keuangan', 'Kepala Keuangan', 'P', 9000000, 'atasan'],
  ['Budi Santoso', 'Operasional', 'Supervisor Gudang', 'L', 7500000, 'atasan'],
  ['Siti Aminah', 'HRD', 'Staf Personalia', 'P', 5500000, 'karyawan'],
  ['Agus Prasetyo', 'Operasional', 'Driver', 'L', 4500000, 'karyawan'],
  ['Dewi Lestari', 'Pemasaran', 'Sales Lapangan', 'P', 6000000, 'karyawan'],
  ['Hendra Wijaya', 'IT', 'Kepala IT', 'L', 9500000, 'atasan'],
  ['Nurul Hidayah', 'Keuangan', 'Kasir', 'P', 4800000, 'karyawan'],
  ['Fajar Ramadhan', 'Operasional', 'Staf Gudang', 'L', 4300000, 'karyawan'],
  ['Maya Puspita', 'Pemasaran', 'Desainer Grafis', 'P', 5800000, 'karyawan'],
  ['Yusuf Maulana', 'IT', 'Programmer', 'L', 8000000, 'karyawan'],
  ['Lina Marlina', 'HRD', 'Rekruter', 'P', 5200000, 'karyawan'],
  ['Eko Saputra', 'Operasional', 'Staf Gudang', 'L', 4300000, 'karyawan'],
];
// departemen → ID karyawan atasannya
const HEAD = { Keuangan: '1', Operasional: '2', IT: '6', HRD: '1', Pemasaran: '1' };

// Toko contoh di sekitar Bandung: [nama, lat, lng]
const CUSTOMERS = [
  ['Toko Maju Jaya', -6.9147, 107.6098], ['Minimarket Sinar Pagi', -6.9032, 107.6187], ['Toko Berkah Abadi', -6.9271, 107.6335],
  ['Grosir Sumber Rejeki', -6.8941, 107.6102], ['Warung Bu Ani', -6.9378, 107.6041], ['Toko Sejahtera', -6.9206, 107.5871],
  ['Swalayan Mitra', -6.9015, 107.6403], ['Toko Bangunan Kokoh', -6.9452, 107.6229], ['Agen Sembako Lancar', -6.8873, 107.5968],
];
const PURPOSES = ['Ambil order', 'Tagih invoice', 'Pasang display produk', 'Cek stok', 'Promosi produk baru'];
const RESULTS = ['Order 12 karton', 'Order 20 karton', 'Tagihan lunas', 'Display terpasang', 'Stok aman, order minggu depan', 'Pemilik tidak ada, kembali besok', ''];
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const t = (minutes, sec = rnd(0, 59)) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:${pad(sec)}`;

function schedule() {
  const rows = db.prepare('SELECT dow, start_time, end_time FROM shift_days WHERE shift_id = (SELECT MIN(id) FROM shifts)').all();
  return new Map(rows.map((r) => [r.dow, r]));
}

function seed() {
  const sched = schedule();
  return tx(() => {
    const ins = db.prepare(`INSERT OR IGNORE INTO employees(pin, name, department, position, gender, role, shift_id,
      nik, birth_place, birth_date, address, phone, email, join_date, employment_status,
      salary_basic, allow_position, allow_transport, allow_meal, bank_name, bank_account, bank_holder)
      VALUES (?,?,?,?,?,?,(SELECT MIN(id) FROM shifts),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    PEOPLE.forEach(([n, d, p, g, sal, role], i) => {
      const pin = String(i + 1);
      const nik = `3273${pad(rnd(1, 30))}${pad(rnd(1, 28))}${pad(rnd(1, 12))}${rnd(80, 99)}${String(1000 + i).slice(-4)}`.slice(0, 16).padEnd(16, '0');
      ins.run(pin, n, d, p, g, role, nik, 'Bandung', `19${rnd(85, 99)}-${pad(rnd(1, 12))}-${pad(rnd(1, 28))}`,
        `Jl. Contoh No. ${rnd(1, 120)}, Bandung`, `08${rnd(11, 99)}${rnd(1000000, 9999999)}`,
        `${n.split(' ')[0].toLowerCase()}@contoh.co.id`, `20${rnd(18, 24)}-${pad(rnd(1, 12))}-01`, i % 4 === 3 ? 'kontrak' : 'tetap',
        sal, role === 'atasan' ? 1500000 : 0, 500000, 600000, 'BCA', String(rnd(1000000000, 9999999999)), n);
    });
    // Contoh karyawan lapangan (sales outdoor)
    db.prepare("UPDATE employees SET field_work = 1 WHERE position = 'Sales Lapangan'").run();
    // Atasan langsung per departemen, akun & kata sandi contoh
    const byPin = new Map(db.prepare('SELECT id, pin, department, password_hash FROM employees').all().map((e) => [e.pin, e]));
    for (const e of byPin.values()) {
      const head = byPin.get(HEAD[e.department]);
      if (head && head.id !== e.id) db.prepare('UPDATE employees SET supervisor_id = COALESCE(supervisor_id, ?) WHERE id = ?').run(head.id, e.id);
      if (!e.password_hash && Number(e.pin) <= PEOPLE.length) auth.setEmployeePassword(e.id, DEMO_PASSWORD);
    }

    const log = db.prepare("INSERT OR IGNORE INTO logs(pin, ts, source) VALUES (?, ?, 'demo')");
    const leave = db.prepare(`INSERT OR IGNORE INTO leaves(employee_id, date, type, note, has_document)
      VALUES ((SELECT id FROM employees WHERE pin = ?), ?, ?, ?, ?)`);
    const now = new Date();
    let count = 0;
    for (let back = 45; back >= 1; back--) {
      const d = new Date(now); d.setDate(d.getDate() - back);
      const sc = sched.get(d.getDay());
      if (!sc) continue;
      const date = fmtDate(d);
      const [sh, sm] = sc.start_time.split(':').map(Number);
      const [eh, em] = sc.end_time.split(':').map(Number);
      const start = sh * 60 + sm, end = eh * 60 + em;
      PEOPLE.forEach((_, i) => {
        const pin = String(i + 1);
        const roll = Math.random();
        if (roll < 0.03) { const ty = ['sakit', 'izin', 'cuti'][rnd(0, 2)]; leave.run(pin, date, ty, '', ty === 'sakit' ? 1 : 0); return; }
        if (roll < 0.05) return; // alpa
        const inMin = roll < 0.12 ? rnd(start + 5, start + 15) : roll < 0.16 ? rnd(start + 16, start + 30) : rnd(start - 35, start + 3);
        const outMin = Math.random() < 0.06 ? rnd(end - 70, end - 10) : rnd(end, end + 50);
        log.run(pin, `${date} ${t(inMin)}`); log.run(pin, `${date} ${t(outMin)}`);
        count += 2;
      });
    }

    // Kunjungan contoh untuk karyawan lapangan, di antara jam masuk & pulang
    const insVisit = db.prepare(`INSERT INTO visits(employee_id, customer, purpose, started_at, lat, lng, accuracy, ended_at, end_lat, end_lng, result)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    const field = db.prepare(`SELECT id, pin FROM employees e WHERE field_work = 1
      AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.employee_id = e.id)`).all();
    for (const f of field) {
      const days = db.prepare(`SELECT substr(ts,1,10) AS d, MIN(ts) AS first, MAX(ts) AS last FROM logs
        WHERE pin = ? AND ts < ? GROUP BY d`).all(f.pin, fmtDate(now));
      for (const day of days) {
        const startMin = toMin(day.first.slice(11, 16)) + rnd(20, 45);
        const endLimit = toMin(day.last.slice(11, 16)) - 20;
        let cur = startMin;
        const n = rnd(3, 6);
        for (let k = 0; k < n && cur < endLimit - 30; k++) {
          const c = CUSTOMERS[rnd(0, CUSTOMERS.length - 1)];
          const stay = rnd(15, 55);
          const lat = c[1] + (Math.random() - 0.5) * 0.0006, lng = c[2] + (Math.random() - 0.5) * 0.0006;
          insVisit.run(f.id, c[0], PURPOSES[rnd(0, PURPOSES.length - 1)], `${day.d} ${t(cur)}`, lat, lng, rnd(5, 25),
            `${day.d} ${t(cur + stay)}`, lat, lng, RESULTS[rnd(0, RESULTS.length - 1)]);
          cur += stay + rnd(20, 60); // perjalanan ke toko berikutnya
        }
      }
    }

    // Pengajuan contoh menunggu persetujuan
    const emp = (pin) => byPin.get(pin)?.id;
    const req = db.prepare(`INSERT INTO requests(employee_id, type, date_from, date_to, reason) VALUES (?,?,?,?,?)`);
    const plus = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return fmtDate(d); };
    if (!db.prepare('SELECT COUNT(*) AS n FROM requests').get().n) {
      req.run(emp('10'), 'wfh', plus(1), plus(2), 'Menyelesaikan rilis aplikasi, butuh fokus tanpa gangguan.');
      req.run(emp('5'), 'izin', plus(3), plus(3), 'Mengurus perpanjangan SIM.');
      req.run(emp('8'), 'sakit', plus(0), plus(0), 'Demam sejak semalam, surat dokter menyusul.');
      // WFH disetujui hari ini untuk Maya agar bisa mencoba absen online
      db.prepare(`INSERT INTO requests(employee_id, type, date_from, date_to, reason, status, approver_name, decided_at)
        VALUES (?, 'wfh', ?, ?, 'Revisi materi kampanye dari rumah.', 'approved', 'Rina Kartika', ?)`)
        .run(emp('9'), plus(0), plus(0), fmtDateTime(now));
    }
    return count;
  });
}

// Tambahkan beberapa scan "hari ini" seolah-olah karyawan baru datang.
function simulateScans() {
  const emps = db.prepare('SELECT pin FROM employees WHERE active = 1').all();
  if (!emps.length) return 0;
  const todayStr = fmtDate(new Date());
  const sc = schedule().get(new Date().getDay());
  const start = sc ? Number(sc.start_time.slice(0, 2)) * 60 + Number(sc.start_time.slice(3)) : 480;
  const scanned = new Set(db.prepare('SELECT DISTINCT pin FROM logs WHERE ts LIKE ?').all(`${todayStr}%`).map((r) => r.pin));
  const pending = emps.filter((e) => !scanned.has(e.pin));
  const ins = db.prepare("INSERT OR IGNORE INTO logs(pin, ts, source) VALUES (?, ?, 'demo')");
  const pick = pending.sort(() => Math.random() - 0.5).slice(0, rnd(2, 4));
  let n = 0;
  for (const e of pick) {
    const inMin = Math.random() < 0.3 ? rnd(start + 5, start + 28) : rnd(start - 30, start + 3);
    n += Number(ins.run(e.pin, `${todayStr} ${t(inMin)}`).changes);
  }
  if (!n) n += Number(ins.run(emps[0].pin, fmtDateTime(new Date())).changes);
  return n;
}

module.exports = { seed, simulateScans, DEMO_PASSWORD };
