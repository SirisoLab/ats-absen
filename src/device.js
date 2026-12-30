// Koneksi ke mesin BioFinger AF-201.
// AF-201 memakai protokol standar ZKTeco (port 4370, TCP lalu fallback UDP).
// Mesin hanya menerima satu klien sekaligus, jadi semua akses lewat antrean `withDevice`.
const ZKLib = require('node-zklib');
const { db, getSettings, tx } = require('./db');
const { fmtDateTime } = require('./time');

const state = {
  busy: false,
  lastSync: null,     // {at, ok, fetched, inserted, message}
  lastPush: null,     // waktu terakhir mesin mengirim data (mode ADMS)
  info: null,         // {userCounts, logCounts, logCapacity}
};

// Sembunyikan log bawaan library ("ok tcp") agar konsol rapi.
function quiet(fn) {
  const orig = console.log;
  console.log = () => {};
  return fn().finally(() => { console.log = orig; });
}

async function withDevice(fn) {
  if (state.busy) throw new Error('Mesin sedang dipakai proses lain, coba lagi sebentar.');
  state.busy = true;
  const s = getSettings();
  const zk = new ZKLib(s.device_ip, Number(s.device_port) || 4370,
    Number(s.device_timeout) || 10000, Number(s.device_inport) || 5200);
  try {
    await quiet(() => zk.createSocket());
    return await fn(zk);
  } catch (err) {
    throw new Error(humanError(err, s));
  } finally {
    try { await zk.disconnect(); } catch {}
    state.busy = false;
  }
}

function humanError(err, s) {
  const raw = (err && (err.message || err.err?.message || err.toString())) || String(err);
  const code = err?.code || err?.err?.code || '';
  if (/ETIMEDOUT|TIMEOUT/i.test(raw + code))
    return `Mesin di ${s.device_ip}:${s.device_port} tidak merespons. Cek kabel LAN, IP mesin, dan pastikan PC satu jaringan.`;
  if (/EHOSTUNREACH|ENETUNREACH/i.test(raw + code))
    return `Alamat ${s.device_ip} tidak bisa dijangkau dari server ini.`;
  if (/ECONNREFUSED/i.test(raw + code))
    return `Koneksi ditolak oleh ${s.device_ip}:${s.device_port}. Cek port komunikasi di menu Comm mesin.`;
  if (/ECONNRESET/i.test(raw + code))
    return 'Koneksi diputus mesin. Biasanya karena software absensi lain sedang terhubung ke mesin.';
  return raw;
}

const insertLog = db.prepare('INSERT OR IGNORE INTO logs(pin, ts, source, verify) VALUES (?, ?, ?, ?)');

function saveLogs(records, source) {
  return tx(() => {
    let inserted = 0;
    for (const r of records) {
      if (!r.pin || !r.ts) continue;
      inserted += Number(insertLog.run(String(r.pin).trim(), r.ts, source, r.verify ?? null).changes);
    }
    return inserted;
  });
}

function recordSync(startedAt, ok, fetched, inserted, message) {
  db.prepare(`INSERT INTO sync_history(started_at, finished_at, ok, fetched, inserted, message)
              VALUES (?, ?, ?, ?, ?, ?)`)
    .run(startedAt, fmtDateTime(new Date()), ok ? 1 : 0, fetched, inserted, message);
  state.lastSync = { at: fmtDateTime(new Date()), ok, fetched, inserted, message };
}

async function testConnection() {
  const s = getSettings();
  if (s.device_mode === 'demo') return { ok: true, message: 'Mode demo aktif, tidak ada mesin yang dihubungi.' };
  if (s.device_mode === 'adms') {
    return state.lastPush
      ? { ok: true, message: `Mesin terakhir mengirim data ${state.lastPush}.` }
      : { ok: false, message: 'Belum ada data masuk dari mesin. Pastikan alamat server sudah diatur di menu Cloud/ADMS mesin.' };
  }
  const info = await withDevice((zk) => zk.getInfo());
  state.info = info;
  return { ok: true, message: `Terhubung. ${info.userCounts} pengguna, ${info.logCounts} log tersimpan di mesin.`, info };
}

async function syncNow() {
  const s = getSettings();
  const startedAt = fmtDateTime(new Date());
  if (s.device_mode === 'adms') {
    return { ok: true, fetched: 0, inserted: 0, message: 'Mode ADMS: mesin mengirim data sendiri, tidak perlu ditarik.' };
  }
  if (s.device_mode === 'demo') {
    const n = require('./demo').simulateScans();
    recordSync(startedAt, true, n, n, 'Simulasi mode demo');
    return { ok: true, fetched: n, inserted: n, message: `${n} scan simulasi ditambahkan.` };
  }
  try {
    const res = await withDevice((zk) => zk.getAttendances());
    const records = (res?.data || []).map((r) => ({
      pin: r.deviceUserId,
      ts: fmtDateTime(new Date(r.recordTime)),
    }));
    const inserted = saveLogs(records, 'tcp');
    const message = inserted ? `${inserted} log baru disimpan.` : 'Tidak ada log baru.';
    recordSync(startedAt, true, records.length, inserted, message);
    return { ok: true, fetched: records.length, inserted, message };
  } catch (err) {
    recordSync(startedAt, false, 0, 0, err.message);
    throw err;
  }
}

async function fetchDeviceUsers() {
  const res = await withDevice((zk) => zk.getUsers());
  // Kata sandi mesin sengaja tidak diambil/disimpan.
  return (res?.data || []).map((u) => ({ pin: String(u.userId).trim(), name: (u.name || '').trim(), role: u.role }));
}

// Sinkron otomatis berkala (mode TCP / demo).
let timer = null;
function scheduleAutoSync() {
  if (timer) clearInterval(timer);
  const s = getSettings();
  const minutes = Number(s.sync_interval) || 0;
  if (minutes <= 0 || s.device_mode === 'adms') return;
  timer = setInterval(() => {
    syncNow().catch((e) => console.warn('[auto-sync]', e.message));
  }, minutes * 60 * 1000);
}

function status() {
  const s = getSettings();
  const last = db.prepare('SELECT * FROM sync_history ORDER BY id DESC LIMIT 1').get();
  return {
    mode: s.device_mode,
    ip: s.device_ip,
    port: s.device_port,
    busy: state.busy,
    lastSync: last ? { at: last.finished_at, ok: !!last.ok, inserted: last.inserted, message: last.message } : null,
    lastPush: state.lastPush,
    info: state.info,
    interval: Number(s.sync_interval) || 0,
  };
}

module.exports = { state, testConnection, syncNow, fetchDeviceUsers, saveLogs, scheduleAutoSync, status };
