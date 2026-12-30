// Koneksi ke mesin absensi (BioFinger AF-201 dan mesin ZKTeco lain), bisa lebih dari satu mesin/cabang.
// - Mode TCP: server menarik data lewat LAN (port 4370). Mesin hanya menerima satu klien
//   sekaligus, jadi akses per mesin lewat kunci `busy`.
// - Mode ADMS (push): mesin mengirim sendiri ke /iclock (lihat adms.js), cocok untuk cabang.
const ZKLib = require('node-zklib');
const { db, getSettings, tx } = require('./db');
const { fmtDateTime } = require('./time');

const state = {
  busy: new Set(),    // id mesin yang sedang ditarik
  lastPush: null,     // waktu terakhir ada mesin push (ADMS)
};

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// Sembunyikan log bawaan library ("ok tcp") agar konsol rapi.
function quiet(fn) {
  const orig = console.log;
  console.log = () => {};
  return fn().finally(() => { console.log = orig; });
}

const isDemo = () => getSettings().device_mode === 'demo';

function listDevices() {
  return db.prepare(`SELECT d.*, b.name AS branch FROM devices d LEFT JOIN branches b ON b.id = d.branch_id
    ORDER BY d.approved DESC, b.name COLLATE NOCASE, d.name COLLATE NOCASE`).all();
}
function getDevice(id) {
  const d = db.prepare('SELECT d.*, b.name AS branch FROM devices d LEFT JOIN branches b ON b.id = d.branch_id WHERE d.id = ?').get(id);
  if (!d) throw bad('Mesin tidak ditemukan.', 404);
  return d;
}
const tcpDevices = () => listDevices().filter((d) => d.mode === 'tcp' && d.approved && d.ip);

// Koneksi ke mesin dijalankan satu per satu untuk semua mesin: cadangan UDP library memakai
// port lokal yang sama (5200), jadi dua koneksi bersamaan bisa saling bentrok.
let queue = Promise.resolve();
function oneAtATime(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// node-zklib hanya memasang `once('error')` pada socket. Error kedua (mis. reset setelah timeout)
// tanpa pendengar akan mematikan seluruh proses Node, jadi pasang pendengar tetap.
function guardSockets(zk) {
  for (const s of [zk.zklibTcp?.socket, zk.zklibUdp?.socket]) {
    if (s && !s.__guarded) { s.on('error', () => {}); s.__guarded = true; }
  }
}

async function withDevice(dev, fn) {
  if (state.busy.has(dev.id)) throw bad(`${dev.name} sedang dipakai proses lain, coba lagi sebentar.`, 409);
  state.busy.add(dev.id);
  try {
    return await oneAtATime(async () => {
      const s = getSettings();
      const zk = new ZKLib(dev.ip, Number(dev.port) || 4370, Number(s.device_timeout) || 10000, Number(s.device_inport) || 5200);
      try {
        await quiet(() => zk.createSocket().finally(() => guardSockets(zk)));
        guardSockets(zk);
        return await fn(zk);
      } catch (err) {
        throw bad(humanError(err, dev), 502);
      } finally {
        guardSockets(zk);
        try { await zk.disconnect(); } catch {}
      }
    });
  } finally {
    state.busy.delete(dev.id);
  }
}

function humanError(err, d) {
  const raw = (err && (err.message || err.err?.message || err.toString())) || String(err);
  const code = err?.code || err?.err?.code || '';
  if (/ETIMEDOUT|TIMEOUT/i.test(raw + code))
    return `${d.name} (${d.ip}:${d.port}) tidak merespons. Cek kabel LAN, IP mesin, dan pastikan server satu jaringan dengan mesin.`;
  if (/EHOSTUNREACH|ENETUNREACH/i.test(raw + code))
    return `Alamat ${d.ip} tidak bisa dijangkau dari server ini. Mesin di cabang lain sebaiknya memakai mode Push/ADMS.`;
  if (/ECONNREFUSED/i.test(raw + code))
    return `Koneksi ditolak oleh ${d.ip}:${d.port}. Cek port komunikasi di menu Comm mesin.`;
  if (/ECONNRESET/i.test(raw + code))
    return `Koneksi diputus ${d.name}. Biasanya karena software absensi lain sedang terhubung ke mesin.`;
  return raw;
}

const insertLog = db.prepare('INSERT OR IGNORE INTO logs(pin, ts, source, verify, device_id) VALUES (?, ?, ?, ?, ?)');

function saveLogs(records, source, deviceId = null) {
  return tx(() => {
    let inserted = 0;
    for (const r of records) {
      if (!r.pin || !r.ts) continue;
      inserted += Number(insertLog.run(String(r.pin).trim(), r.ts, source, r.verify ?? null, deviceId).changes);
    }
    return inserted;
  });
}

function recordSync(deviceId, startedAt, ok, fetched, inserted, message) {
  db.prepare(`INSERT INTO sync_history(started_at, finished_at, ok, fetched, inserted, message, device_id)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(startedAt, fmtDateTime(new Date()), ok ? 1 : 0, fetched, inserted, message, deviceId);
}

async function testConnection(deviceId) {
  if (isDemo()) return { ok: true, message: 'Mode demo aktif, tidak ada mesin yang dihubungi.' };
  const devs = deviceId ? [getDevice(deviceId)] : listDevices().filter((d) => d.approved);
  if (!devs.length) return { ok: false, message: 'Belum ada mesin. Tambahkan di menu Mesin.' };
  const results = [];
  for (const d of devs) {
    if (d.mode === 'adms') {
      results.push(d.last_seen
        ? { id: d.id, ok: true, message: `${d.name}: terakhir mengirim data ${d.last_seen}.` }
        : { id: d.id, ok: false, message: `${d.name}: belum ada data masuk. Atur alamat server di menu Cloud/ADMS mesin.` });
      continue;
    }
    try {
      const info = await withDevice(d, (zk) => zk.getInfo());
      db.prepare('UPDATE devices SET info = ?, last_seen = ? WHERE id = ?').run(JSON.stringify(info), fmtDateTime(new Date()), d.id);
      results.push({ id: d.id, ok: true, message: `${d.name}: terhubung. ${info.userCounts} pengguna, ${info.logCounts} log tersimpan di mesin.`, info });
    } catch (e) {
      results.push({ id: d.id, ok: false, message: e.message });
    }
  }
  return { ok: results.every((r) => r.ok), message: results.map((r) => r.message).join(' '), results, info: results[0]?.info };
}

async function syncDevice(d) {
  const startedAt = fmtDateTime(new Date());
  try {
    const res = await withDevice(d, (zk) => zk.getAttendances());
    const records = (res?.data || []).map((r) => ({ pin: r.deviceUserId, ts: fmtDateTime(new Date(r.recordTime)) }));
    const inserted = saveLogs(records, 'tcp', d.id);
    db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(fmtDateTime(new Date()), d.id);
    const message = inserted ? `${inserted} log baru disimpan.` : 'Tidak ada log baru.';
    recordSync(d.id, startedAt, true, records.length, inserted, message);
    return { id: d.id, name: d.name, ok: true, fetched: records.length, inserted, message };
  } catch (err) {
    recordSync(d.id, startedAt, false, 0, 0, err.message);
    return { id: d.id, name: d.name, ok: false, fetched: 0, inserted: 0, message: err.message };
  }
}

// Tarik data dari satu mesin (deviceId) atau semua mesin TCP.
async function syncNow(deviceId) {
  const startedAt = fmtDateTime(new Date());
  if (isDemo()) {
    const n = require('./demo').simulateScans();
    recordSync(null, startedAt, true, n, n, 'Simulasi mode demo');
    return { ok: true, fetched: n, inserted: n, message: `${n} scan simulasi ditambahkan.` };
  }
  const devs = deviceId ? [getDevice(deviceId)] : tcpDevices();
  if (deviceId && devs[0].mode !== 'tcp') return { ok: true, fetched: 0, inserted: 0, message: 'Mesin ini mode Push/ADMS: mengirim data sendiri, tidak perlu ditarik.' };
  if (!devs.length) return { ok: true, fetched: 0, inserted: 0, message: 'Semua mesin memakai mode Push/ADMS: data masuk sendiri.' };
  const results = [];
  for (const d of devs) results.push(await syncDevice(d)); // berurutan, satu mesin satu koneksi
  const fetched = results.reduce((a, r) => a + r.fetched, 0);
  const inserted = results.reduce((a, r) => a + r.inserted, 0);
  const failed = results.filter((r) => !r.ok);
  if (failed.length === results.length) throw bad(failed.map((r) => r.message).join(' '), 502);
  const message = (inserted ? `${inserted} log baru disimpan.` : 'Tidak ada log baru.')
    + (devs.length > 1 ? ` (${results.length - failed.length}/${results.length} mesin)` : '')
    + (failed.length ? ` Gagal: ${failed.map((r) => r.message).join(' ')}` : '');
  return { ok: !failed.length, fetched, inserted, message, results };
}

// Pengguna dari semua mesin TCP yang bisa dijangkau (digabung per ID).
async function fetchDeviceUsers(deviceId) {
  const devs = deviceId ? [getDevice(deviceId)] : tcpDevices();
  if (!devs.length) throw bad('Tidak ada mesin TCP/IP. Pengguna dari mesin Push/ADMS masuk otomatis saat mesin mengirim data pengguna.');
  const users = new Map();
  const errors = [];
  for (const d of devs) {
    try {
      const res = await withDevice(d, (zk) => zk.getUsers());
      // Kata sandi mesin sengaja tidak diambil/disimpan.
      for (const u of res?.data || []) {
        const pin = String(u.userId).trim();
        if (!users.has(pin)) users.set(pin, { pin, name: (u.name || '').trim(), role: u.role, branch_id: d.branch_id });
      }
    } catch (e) { errors.push(e.message); }
  }
  if (!users.size && errors.length) throw bad(errors.join(' '), 502);
  return [...users.values()];
}

// Sinkron otomatis berkala untuk mesin TCP (dan mode demo).
let timer = null;
function scheduleAutoSync() {
  if (timer) clearInterval(timer);
  const minutes = Number(getSettings().sync_interval) || 0;
  if (minutes <= 0) return;
  timer = setInterval(() => {
    if (!isDemo() && !tcpDevices().length) return;
    syncNow().catch((e) => console.warn('[auto-sync]', e.message));
  }, minutes * 60 * 1000);
}

function deviceView(d) {
  const last = db.prepare('SELECT finished_at, ok, inserted, message FROM sync_history WHERE device_id = ? ORDER BY id DESC LIMIT 1').get(d.id);
  const logs = db.prepare('SELECT COUNT(*) AS n, MAX(ts) AS last FROM logs WHERE device_id = ?').get(d.id);
  let info = null; try { info = d.info ? JSON.parse(d.info) : null; } catch {}
  return {
    id: d.id, name: d.name, serial: d.serial, branch_id: d.branch_id, branch: d.branch, mode: d.mode,
    ip: d.ip, port: d.port, approved: !!d.approved, last_seen: d.last_seen, last_ip: d.last_ip, busy: state.busy.has(d.id),
    info, lastSync: last ? { at: last.finished_at, ok: !!last.ok, inserted: last.inserted, message: last.message } : null,
    logCount: logs.n, lastScan: logs.last,
  };
}

// Ringkasan untuk pil status & dasbor. Field lama (mode, ip, lastSync, lastPush) tetap ada.
function status() {
  const s = getSettings();
  const devices = listDevices().map(deviceView);
  const approved = devices.filter((d) => d.approved);
  const last = db.prepare('SELECT * FROM sync_history ORDER BY id DESC LIMIT 1').get();
  const firstTcp = approved.find((d) => d.mode === 'tcp');
  const pushes = approved.filter((d) => d.mode === 'adms' && d.last_seen).map((d) => d.last_seen).sort();
  return {
    mode: s.device_mode === 'demo' ? 'demo' : (firstTcp ? 'tcp' : approved.length ? 'adms' : 'tcp'),
    ip: firstTcp?.ip || '', port: firstTcp?.port || '',
    busy: state.busy.size > 0,
    lastSync: last ? { at: last.finished_at, ok: !!last.ok, inserted: last.inserted, message: last.message } : null,
    lastPush: pushes.at(-1) || state.lastPush,
    info: firstTcp?.info || null,
    interval: Number(s.sync_interval) || 0,
    devices: approved,
    pending: devices.filter((d) => !d.approved),
    offline: approved.filter((d) => d.mode === 'tcp' ? d.lastSync && !d.lastSync.ok : !d.last_seen || ageMin(d.last_seen) > 30).map((d) => d.name),
  };
}
function ageMin(ts) { return (Date.now() - new Date(ts.replace(' ', 'T')).getTime()) / 60000; }

module.exports = {
  state, testConnection, syncNow, fetchDeviceUsers, saveLogs, scheduleAutoSync, status,
  listDevices, getDevice, deviceView,
};
