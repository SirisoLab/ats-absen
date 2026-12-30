// Mode push (ADMS / "Cloud Server" di menu mesin): mesin mengirim log sendiri ke server ini.
// Atur di mesin: Comm > Cloud Server Setting > alamat server = domain/IP server ini.
// Setiap mesin dikenali dari nomor serinya (SN). Mesin yang belum terdaftar dicatat sebagai
// "menunggu persetujuan" dan datanya ditolak dulu; mesin akan mengirim ulang setelah disetujui.
const express = require('express');
const { db } = require('./db');
const { saveLogs, state } = require('./device');
const { fmtDateTime } = require('./time');

const router = express.Router();
router.use(express.text({ type: '*/*', limit: '5mb' }));

const SN_RE = /^[A-Za-z0-9_-]{4,32}$/;
const MAX_PENDING = 20;

// Kenali mesin dari ?SN=. Hasil: device yang disetujui, atau null (ditolak).
function identify(req) {
  const sn = String(req.query.SN || '').trim();
  if (!SN_RE.test(sn)) return null;
  const now = fmtDateTime(new Date());
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || '').slice(0, 64);
  let d = db.prepare('SELECT * FROM devices WHERE serial = ?').get(sn);
  if (!d) {
    // Mesin push yang didaftarkan tanpa nomor seri: pakai untuk mesin pertama yang mengirim.
    const blank = db.prepare("SELECT * FROM devices WHERE mode = 'adms' AND approved = 1 AND serial = '' ORDER BY id LIMIT 1").get();
    if (blank) { db.prepare('UPDATE devices SET serial = ? WHERE id = ?').run(sn, blank.id); d = { ...blank, serial: sn }; }
  }
  if (!d) {
    const pending = db.prepare('SELECT COUNT(*) AS n FROM devices WHERE approved = 0').get().n;
    if (pending >= MAX_PENDING) return null;
    db.prepare(`INSERT INTO devices(name, serial, mode, approved, last_seen, last_ip) VALUES (?, ?, 'adms', 0, ?, ?)`)
      .run(`Mesin ${sn}`, sn, now, ip);
    return null;
  }
  db.prepare('UPDATE devices SET last_seen = ?, last_ip = ? WHERE id = ?').run(now, ip, d.id);
  if (!d.approved) return null;
  state.lastPush = now;
  return d;
}

router.get('/cdata', (req, res) => {
  const d = identify(req);
  if (!d) return res.status(403).type('text/plain').send('FORBIDDEN');
  res.type('text/plain').send([
    `GET OPTION FROM: ${d.serial}`,
    'ATTLOGStamp=None', 'OPERLOGStamp=9999', 'ATTPHOTOStamp=None',
    'ErrorDelay=30', 'Delay=10', 'TransTimes=00:00;14:05', 'TransInterval=1',
    'TransFlag=TransData AttLog OpLog', 'TimeZone=7', 'Realtime=1', 'Encrypt=None',
  ].join('\n'));
});

router.post('/cdata', (req, res) => {
  const d = identify(req);
  if (!d) return res.status(403).type('text/plain').send('FORBIDDEN');
  const table = String(req.query.table || '').toUpperCase();
  const lines = String(req.body || '').split(/\r?\n/).filter(Boolean);

  if (table === 'ATTLOG') {
    const records = lines.map((l) => {
      const [pin, ts, , verify] = l.split('\t');
      return { pin, ts: (ts || '').trim(), verify };
    }).filter((r) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.ts));
    const inserted = saveLogs(records, 'adms', d.id);
    const now = fmtDateTime(new Date());
    db.prepare(`INSERT INTO sync_history(started_at, finished_at, ok, fetched, inserted, message, device_id)
                VALUES (?, ?, 1, ?, ?, ?, ?)`)
      .run(now, now, records.length, inserted, `Push dari ${d.name}`, d.id);
    return res.type('text/plain').send(`OK: ${records.length}`);
  }

  if (table === 'OPERLOG') {
    // Baris "USER PIN=1\tName=Budi\t..." → tambahkan karyawan baru (cabang = cabang mesin) bila belum ada.
    const ins = db.prepare('INSERT OR IGNORE INTO employees(pin, name, shift_id, branch_id) VALUES (?, ?, (SELECT MIN(id) FROM shifts), ?)');
    for (const l of lines) {
      if (!l.startsWith('USER ')) continue;
      const kv = Object.fromEntries(l.slice(5).split('\t').map((p) => p.split('=')));
      if (kv.PIN) ins.run(kv.PIN.trim(), (kv.Name || '').trim() || `Pengguna ${kv.PIN.trim()}`, d.branch_id ?? null);
    }
  }
  res.type('text/plain').send(`OK: ${lines.length}`);
});

router.get('/getrequest', (req, res) => {
  const d = identify(req);
  if (!d) return res.status(403).type('text/plain').send('FORBIDDEN');
  res.type('text/plain').send('OK');
});
router.post('/devicecmd', (req, res) => {
  if (!identify(req)) return res.status(403).type('text/plain').send('FORBIDDEN');
  res.type('text/plain').send('OK');
});

module.exports = router;
