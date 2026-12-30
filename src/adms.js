// Mode push (ADMS / "Cloud Server" di menu mesin): mesin mengirim log sendiri ke server ini.
// Atur di mesin: Comm > Cloud Server Setting > alamat = IP PC server, port = port aplikasi ini.
const express = require('express');
const { db, getSettings } = require('./db');
const { saveLogs, state } = require('./device');
const { fmtDateTime } = require('./time');

const router = express.Router();
router.use(express.text({ type: '*/*', limit: '5mb' }));

function allowed(req) {
  const want = (getSettings().adms_serial || '').trim();
  return !want || want === String(req.query.SN || '').trim();
}

router.get('/cdata', (req, res) => {
  if (!allowed(req)) return res.status(403).send('FORBIDDEN');
  state.lastPush = fmtDateTime(new Date());
  res.type('text/plain').send([
    `GET OPTION FROM: ${req.query.SN || ''}`,
    'ATTLOGStamp=None', 'OPERLOGStamp=9999', 'ATTPHOTOStamp=None',
    'ErrorDelay=30', 'Delay=10', 'TransTimes=00:00;14:05', 'TransInterval=1',
    'TransFlag=TransData AttLog OpLog', 'TimeZone=7', 'Realtime=1', 'Encrypt=None',
  ].join('\n'));
});

router.post('/cdata', (req, res) => {
  if (!allowed(req)) return res.status(403).send('FORBIDDEN');
  state.lastPush = fmtDateTime(new Date());
  const table = String(req.query.table || '').toUpperCase();
  const lines = String(req.body || '').split(/\r?\n/).filter(Boolean);

  if (table === 'ATTLOG') {
    const records = lines.map((l) => {
      const [pin, ts, , verify] = l.split('\t');
      return { pin, ts: (ts || '').trim(), verify };
    }).filter((r) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.ts));
    const inserted = saveLogs(records, 'adms');
    db.prepare(`INSERT INTO sync_history(started_at, finished_at, ok, fetched, inserted, message)
                VALUES (?, ?, 1, ?, ?, ?)`)
      .run(state.lastPush, state.lastPush, records.length, inserted, `Push dari mesin ${req.query.SN || ''}`.trim());
    return res.type('text/plain').send(`OK: ${records.length}`);
  }

  if (table === 'OPERLOG') {
    // Baris "USER PIN=1\tName=Budi\t..." → tambahkan karyawan baru bila belum ada.
    const ins = db.prepare('INSERT OR IGNORE INTO employees(pin, name, shift_id) VALUES (?, ?, (SELECT MIN(id) FROM shifts))');
    for (const l of lines) {
      if (!l.startsWith('USER ')) continue;
      const kv = Object.fromEntries(l.slice(5).split('\t').map((p) => p.split('=')));
      if (kv.PIN) ins.run(kv.PIN.trim(), (kv.Name || '').trim() || `Pengguna ${kv.PIN.trim()}`);
    }
  }
  res.type('text/plain').send(`OK: ${lines.length}`);
});

router.get('/getrequest', (req, res) => {
  state.lastPush = fmtDateTime(new Date());
  res.type('text/plain').send('OK');
});
router.post('/devicecmd', (req, res) => res.type('text/plain').send('OK'));

module.exports = router;
