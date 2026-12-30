/* Web Absensi — inti aplikasi: utilitas, API, modal, router, navigasi per peran, PWA */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayStr = () => ymd(new Date());
  const addDays = (s, n) => { const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
  const longDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shortDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  const medDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
  const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const shiftMonth = (m, n) => { const d = new Date(`${m}-01T00:00:00`); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const initials = (n) => String(n || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const rp = (n) => `Rp${Number(n || 0).toLocaleString('id-ID')}`;
  const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const relTime = (ts) => {
    if (!ts) return '—';
    const diff = (Date.now() - new Date(ts.replace(' ', 'T')).getTime()) / 60000;
    if (diff < 1) return 'baru saja';
    if (diff < 60) return `${Math.round(diff)} menit lalu`;
    if (diff < 1440) return `${Math.round(diff / 60)} jam lalu`;
    return new Date(ts.replace(' ', 'T')).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  const STATUS = {
    hadir: 'Tepat waktu', terlambat: 'Terlambat', izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti',
    dinas: 'Dinas luar', alpa: 'Tanpa keterangan', belum: 'Belum absen', libur: 'Libur',
  };
  const REQ_TYPES = { wfh: 'WFH', izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti', dinas: 'Dinas luar' };
  const REQ_STATUS = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan' };
  const badge = (st) => `<span class="badge b-${st}">${STATUS[st] || st}</span>`;
  const reqBadge = (st) => `<span class="badge r-${st}">${REQ_STATUS[st] || st}</span>`;

  const I = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const ICON = {
    sync: I('<path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4"/>'),
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    left: I('<path d="M15 6l-6 6 6 6"/>'),
    right: I('<path d="M9 6l6 6-6 6"/>'),
    down: I('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>'),
    plug: I('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4"/>'),
    users: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 010 7M18.5 14.8c1.6.8 2.6 2.6 3 5.2"/>'),
    check: I('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 10"/>'),
    finger: I('<path d="M7.5 19.5c1.3-2 2-4.4 2-7a2.5 2.5 0 015 0c0 1.2-.1 2.4-.3 3.5M12 12.5c0 3.4-.9 6.2-2.4 8.5M17 15c-.3 2-.9 3.8-1.8 5.5M4.5 16c.6-1.2 1-2.5 1-3.5a6.5 6.5 0 0113 0c0 .5 0 1-.1 1.5M6.5 6a8.5 8.5 0 0111 0"/>'),
    arrow: I('<path d="M7 17L17 7M9 7h8v8"/>'),
    clock: I('<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5M5 4L2.5 6.5M19 4l2.5 2.5"/>'),
    chev: I('<path d="M6 9l6 6 6-6"/>'),
    tick: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    x: I('<path d="M6 6l12 12M18 6L6 18"/>'),
    home: I('<path d="M3 11l9-7.5 9 7.5M5.5 9.5V20h13V9.5"/>'),
    calendar: I('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
    doc: I('<path d="M6 3h8.5L19 7.5V21H6zM14 3v5h5M9 13h7M9 17h5"/>'),
    inbox: I('<path d="M3.5 13.5l2.6-8A2 2 0 018 4h8a2 2 0 011.9 1.5l2.6 8V19a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 19zM3.5 13.5h5l1.5 2.5h4l1.5-2.5h5"/>'),
    wallet: I('<path d="M4 7.5A2.5 2.5 0 016.5 5H18v3M4 7.5V18a2 2 0 002 2h14v-4M4 7.5A2.5 2.5 0 006.5 10H20v4"/><path d="M16 15h4"/>'),
    user: I('<circle cx="12" cy="8.5" r="4"/><path d="M4 20.5c1.2-4 4.3-6 8-6s6.8 2 8 6"/>'),
    camera: I('<path d="M4 8.5A1.5 1.5 0 015.5 7h2.3l1.5-2h5.4l1.5 2h2.3A1.5 1.5 0 0120 8.5v9a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 17.5z"/><circle cx="12" cy="13" r="3.5"/>'),
    pin: I('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>'),
    gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
    logout: I('<path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H4"/>'),
    install: I('<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5M5 17v2.5h14V17"/>'),
    print: I('<path d="M7 9V3.5h10V9M7 17H4.5v-6.5A1.5 1.5 0 016 9h12a1.5 1.5 0 011.5 1.5V17H17M7 14h10v6.5H7z"/>'),
    trash: I('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>'),
    sheet: I('<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9.5h16M4 15h16M10 9.5V20"/>'),
  };

  async function api(path, opts = {}) {
    const headers = { 'X-Requested-With': 'fetch' };
    if (opts.body) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`/api${path}`, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    } catch { throw new Error('Tidak bisa terhubung ke server. Periksa koneksi internet.'); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/login') { showLogin(); throw new Error(data.error || 'Sesi berakhir.'); }
    if (!res.ok && !data.error && [502, 503, 504, 520, 521, 522, 523, 524, 530].includes(res.status)) {
      throw new Error(`Server tidak merespons (${res.status}). Aplikasi di PC server mungkin berhenti atau sedang dinyalakan ulang. Tunggu sebentar lalu coba lagi; bila tetap gagal, cek jendela server di PC server.`);
    }
    if (!res.ok) throw new Error(data.error || `Gagal (${res.status})`);
    return data;
  }

  function toast(msg, isErr = false) {
    const el = document.createElement('div');
    el.className = `toast${isErr ? ' err' : ''}`;
    el.textContent = msg;
    $('#toasts').append(el);
    setTimeout(() => el.remove(), isErr ? 6000 : 3500);
  }

  async function busy(btn, fn) {
    const html = btn.innerHTML;
    btn.disabled = true;
    const svg = btn.querySelector('svg'); if (svg) svg.classList.add('spin');
    try { return await fn(); }
    catch (e) { toast(e.message, true); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
  }

  function modal({ title, desc, body, submit = 'Simpan', danger = false, wide = false, onSubmit, noFoot = false }) {
    const dlg = $('#modal');
    const form = $('#modal-body');
    dlg.classList.toggle('wide', wide);
    form.innerHTML = `
      <div class="modal-head"><h2>${esc(title)}</h2>${desc ? `<p>${esc(desc)}</p>` : ''}</div>
      <div class="modal-body">${body}<p class="form-error" data-err></p></div>
      <div class="modal-foot">
        <button class="btn" value="cancel" formnovalidate>${noFoot ? 'Tutup' : 'Batal'}</button>
        ${noFoot ? '' : `<button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" value="ok">${esc(submit)}</button>`}
      </div>`;
    dlg.showModal();
    const first = form.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
    if (first && !noFoot) first.focus();
    return new Promise((resolve) => {
      form.onsubmit = async (e) => {
        if (e.submitter?.value !== 'ok') { dlg.close(); resolve(null); return; }
        e.preventDefault();
        const btn = e.submitter; btn.disabled = true;
        const values = Object.fromEntries(new FormData(form));
        try {
          const out = onSubmit ? await onSubmit(values, form) : values;
          dlg.close(); resolve(out ?? values);
        } catch (err) { form.querySelector('[data-err]').textContent = err.message; }
        finally { btn.disabled = false; }
      };
      dlg.onclose = () => resolve(null);
    });
  }
  const confirmBox = (title, desc, submit = 'Hapus') => modal({ title, desc, body: '', submit, danger: true });

  // Baca berkas → data URL. Foto dikecilkan agar hemat kuota & penyimpanan.
  function readFile(file, { maxDim = 1600, quality = 0.82 } = {}) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve(null);
      if (file.size > 12 * 1024 * 1024) return reject(new Error('Ukuran berkas terlalu besar (maks. 12 MB sebelum dikompres).'));
      if (file.type === 'application/pdf') {
        if (file.size > 6 * 1024 * 1024) return reject(new Error('PDF maksimal 6 MB.'));
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result); fr.onerror = () => reject(new Error('Gagal membaca berkas.'));
        return fr.readAsDataURL(file);
      }
      if (!file.type.startsWith('image/')) return reject(new Error('Pilih foto atau PDF.'));
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, maxDim / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto tidak bisa dibaca. Coba format JPG/PNG.')); };
      img.src = url;
    });
  }

  // ---------- Sesi & peran ----------
  const state = { me: null };
  const isAdmin = () => !!state.me?.user.isAdmin;
  // Admin HRD (bukan IT): boleh melihat data pribadi & gaji karyawan lain.
  const isHR = () => isAdmin() && !state.me?.user.isIT;
  const isApprover = () => isAdmin() || state.me?.user.role === 'atasan';
  const isEmployee = () => !!state.me?.user.employeeId;

  function showLogin() {
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('#login input[name=username]').focus();
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api('/login', { method: 'POST', body: { username: e.target.username.value, password: e.target.password.value } });
      e.target.password.value = '';
      $('#login-error').textContent = '';
      await boot();
    } catch (err) { $('#login-error').textContent = err.message; }
    finally { btn.disabled = false; }
  });

  // ---------- Navigasi per peran ----------
  function navItems() {
    const pend = state.me?.pendingApprovals || 0;
    const count = pend ? `<span class="count">${pend}</span>` : '';
    if (isAdmin()) {
      return [
        ['', 'Ringkasan', ICON.home], ['kehadiran', 'Kehadiran', ICON.calendar], ['kunjungan', 'Kunjungan', ICON.pin], ['karyawan', 'Karyawan', ICON.users],
        ['persetujuan', `Persetujuan${count}`, ICON.inbox], ...(isHR() ? [['penggajian', 'Penggajian', ICON.wallet]] : []),
        ['laporan', 'Laporan', ICON.doc], ['excel', 'Excel', ICON.sheet], ['mesin', 'Mesin', ICON.finger],
      ];
    }
    return [
      ['absen', 'Absen', ICON.finger], ['pengajuan', 'Pengajuan', ICON.doc],
      ...(isApprover() ? [['persetujuan', `Persetujuan${count}`, ICON.inbox]] : []),
      ...(state.me?.fieldTeam ? [['kunjungan', 'Tim lapangan', ICON.pin]] : []),
      ['riwayat', 'Riwayat', ICON.calendar], ['slip', 'Slip gaji', ICON.wallet], ['profil', 'Profil', ICON.user],
    ];
  }
  function buildNav() {
    const nav = $('#nav');
    nav.classList.toggle('nav-app', !isAdmin());
    nav.innerHTML = navItems().map(([r, label, icon]) => `<a href="#/${r}" data-route="${r}">${icon}<span>${label}</span></a>`).join('');
    $('#top-right').innerHTML = `
      <button class="pill-btn install-btn" hidden>${ICON.install}<span>Pasang aplikasi</span></button>
      ${isAdmin() && isEmployee() ? `<a class="pill-btn" href="#/absen" data-route="absen">${ICON.finger}<span>Absen saya</span></a>` : ''}
      ${isAdmin() ? `<a class="pill-btn" href="#/pengaturan" data-route="pengaturan">${ICON.gear}<span>Pengaturan</span></a>
        <a class="icon-btn" href="#/mesin" id="device-pill" title="Status mesin"><span class="dot"></span></a>` : ''}
      <span class="who" title="${esc(state.me.user.name)}"><span class="avatar sm">${esc(initials(state.me.user.name))}</span></span>
      <button class="icon-btn" id="logout" title="Keluar">${ICON.logout}</button>`;
    $('#logout').onclick = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); state.me = null; showLogin(); };
    syncInstallButtons();
  }
  async function refreshMe() {
    try {
      state.me = await api('/me');
      const pend = state.me.pendingApprovals || 0;
      $$('.nav [data-route="persetujuan"] .count').forEach((c) => c.remove());
      if (pend) $$('.nav [data-route="persetujuan"] span').forEach((s) => s.insertAdjacentHTML('beforeend', `<span class="count">${pend}</span>`));
    } catch {}
  }

  function deviceLabel(st) {
    if (st.mode === 'demo') return { cls: 'warn', text: 'Mode demo' };
    const devs = st.devices || [];
    if (devs.length > 1) {
      if (st.pending?.length) return { cls: 'warn', text: `${st.pending.length} mesin baru menunggu persetujuan` };
      if (st.offline?.length) return { cls: st.offline.length === devs.length ? 'err' : 'warn', text: `${devs.length - st.offline.length}/${devs.length} mesin aktif` };
      return { cls: 'ok', text: `${devs.length} mesin aktif` };
    }
    if (st.mode === 'adms') return st.lastPush ? { cls: 'ok', text: `Mesin aktif · ${relTime(st.lastPush)}` } : { cls: 'warn', text: 'Menunggu mesin' };
    if (!st.lastSync) return { cls: '', text: 'Belum pernah sinkron' };
    return st.lastSync.ok ? { cls: 'ok', text: `Sinkron ${relTime(st.lastSync.at)}` } : { cls: 'err', text: 'Mesin tidak terhubung' };
  }

  // ---------- Filter cabang (dipakai Ringkasan, Kehadiran, Laporan, Karyawan) ----------
  let branchData = null;
  async function loadBranches(force) {
    if (!branchData || force) branchData = await api('/branches').catch(() => ({ rows: [], unassigned: 0 }));
    return branchData;
  }
  const branchOn = () => (branchData?.rows.length || 0) > 1;
  // Nilai filter aktif: '' (semua), id cabang, atau 'none' (belum ada cabang)
  const branchValue = () => {
    if (!branchOn()) return '';
    const v = localStorage.getItem('branch') || '';
    return v === 'none' || branchData.rows.some((b) => String(b.id) === v) ? v : '';
  };
  const branchQ = (prefix = '&') => (branchValue() ? `${prefix}branch=${encodeURIComponent(branchValue())}` : '');
  const branchName = () => { const v = branchValue(); return v === 'none' ? 'Tanpa cabang' : branchData?.rows.find((b) => String(b.id) === v)?.name || ''; };
  function branchPicker() {
    if (!branchOn()) return '';
    const v = branchValue();
    return `<select class="branch-pick" aria-label="Cabang"><option value="">Semua cabang</option>
      ${branchData.rows.map((b) => `<option value="${b.id}" ${String(b.id) === v ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
      ${branchData.unassigned ? `<option value="none" ${v === 'none' ? 'selected' : ''}>Tanpa cabang (${branchData.unassigned})</option>` : ''}</select>`;
  }
  function bindBranch(el) {
    $$('.branch-pick', el).forEach((s) => s.onchange = () => { localStorage.setItem('branch', s.value); render(); });
  }
  async function refreshPill() {
    if (!isAdmin()) return;
    try {
      const l = deviceLabel(await api('/device/status'));
      const pill = $('#device-pill');
      if (pill) { pill.innerHTML = `<span class="dot ${l.cls}"></span>`; pill.title = `Mesin: ${l.text}`; }
    } catch {}
  }

  // ---------- Router ----------
  const routes = {};
  let current = null;
  const timers = [];
  function route(name, fn, roles = ['admin']) { routes[name] = { fn, roles }; }
  function allowed(r) {
    return r.roles.some((x) => (x === 'admin' && isAdmin()) || (x === 'hr' && isHR()) || (x === 'approver' && isApprover()) || (x === 'employee' && isEmployee()));
  }
  async function render() {
    while (timers.length) clearInterval(timers.pop());
    let [name, query] = location.hash.replace(/^#\/?/, '').split('?');
    const params = new URLSearchParams(query || '');
    const home = isAdmin() ? '' : 'absen';
    if (!routes[name] || !allowed(routes[name])) {
      if (name !== home) { location.replace(`#/${home}`); return; }
    }
    $$('.topbar [data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
    current = name;
    const el = $('#view');
    el.classList.remove('fade-in'); void el.offsetWidth; el.classList.add('fade-in');
    try { await routes[name].fn(el, params); }
    catch (e) { if (current === name) el.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
  }
  const go = (r, params) => {
    const clean = params ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)) : null;
    location.hash = `#/${r}${clean && Object.keys(clean).length ? `?${new URLSearchParams(clean)}` : ''}`;
  };
  window.addEventListener('hashchange', render);

  async function syncButton(btn, after) {
    await busy(btn, async () => {
      const r = await api('/device/sync', { method: 'POST' });
      toast(r.message); refreshPill();
      if (after) after();
    });
  }

  // ---------- PWA: pasang aplikasi ----------
  let installEvt = null;
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
  function syncInstallButtons() {
    const show = !isStandalone() && (installEvt || isIOS());
    $$('.install-btn').forEach((b) => { b.hidden = !show; b.onclick = install; });
  }
  async function install() {
    if (installEvt) {
      installEvt.prompt();
      const { outcome } = await installEvt.userChoice;
      if (outcome === 'accepted') toast('Aplikasi dipasang. Buka dari layar utama HP Anda.');
      installEvt = null; syncInstallButtons();
    } else if (isIOS()) {
      modal({ title: 'Pasang di iPhone', noFoot: true,
        body: '<ol class="steps"><li>Buka halaman ini di <b>Safari</b>.</li><li>Ketuk tombol <b>Bagikan</b> (kotak dengan panah ke atas).</li><li>Pilih <b>Tambahkan ke Layar Utama</b>, lalu <b>Tambah</b>.</li></ol>' });
    }
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; syncInstallButtons(); });
  window.addEventListener('appinstalled', () => { installEvt = null; syncInstallButtons(); });
  window.addEventListener('sync-install', syncInstallButtons);
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }

  // ---------- Sidik jari beranimasi (hero & login) ----------
  function fingerprint(id) {
    const cx = 60, cy = 64;
    const rings = [[5, 190, 530], [11, 165, 385], [11, 405, 470], [17, 158, 330], [17, 350, 500], [23, 150, 300], [23, 318, 468],
      [29, 146, 392], [35, 142, 250], [35, 268, 400], [41, 150, 392], [47, 160, 300], [47, 316, 382], [53, 174, 366]];
    const pt = (r, a) => { const t = (a * Math.PI) / 180; return `${(cx + r * Math.cos(t)).toFixed(2)} ${(cy + r * 1.1 * Math.sin(t)).toFixed(2)}`; };
    const paths = rings.map(([r, a1, a2]) => `<path d="M${pt(r, a1)} A${r} ${(r * 1.1).toFixed(2)} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${pt(r, a2)}"/>`).join('');
    return `<svg class="fp" viewBox="0 0 120 124" aria-hidden="true"><defs>
      <linearGradient id="${id}-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5a76"/><stop offset="1" stop-color="#b10f2e"/></linearGradient>
      <linearGradient id="${id}-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <mask id="${id}-m" maskUnits="userSpaceOnUse" x="-10" y="-20" width="140" height="170"><rect class="fp-band" x="-10" y="-16" width="140" height="32" fill="url(#${id}-b)"/></mask></defs>
      <g class="fp-base" stroke="url(#${id}-g)">${paths}</g><g class="fp-glow" mask="url(#${id}-m)">${paths}</g>
      <rect class="fp-line" x="4" y="-0.8" width="112" height="1.6" rx="0.8"/></svg>`;
  }
  // Sorot cahaya kartu mengikuti kursor
  document.addEventListener('pointermove', (e) => {
    const c = e.target.closest?.('.card'); if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  // ---------- Mulai ----------
  async function boot() {
    try {
      state.me = await api('/me');
    } catch { showLogin(); return; }
    $('#company').textContent = state.me.company;
    document.title = `Absensi · ${state.me.company}`;
    $('#pw-notice').hidden = !state.me.defaultPassword;
    $('#pw-notice a').href = isAdmin() && state.me.user.superAdmin ? '#/pengaturan' : '#/profil';
    $('#login').hidden = true;
    $('#app').hidden = false;
    buildNav();
    refreshPill();
    render();
  }
  setInterval(() => { if (!$('#app').hidden) { refreshPill(); refreshMe(); } }, 60000);
  document.addEventListener('DOMContentLoaded', () => { const lf = $('#login-fp'); if (lf) lf.innerHTML = fingerprint('lfp'); syncInstallButtons(); boot(); });

  window.App = {
    $, $$, esc, pad, ymd, todayStr, addDays, longDate, shortDate, medDate, monthName, shiftMonth, initials, rp, relTime, DAYS,
    STATUS, REQ_TYPES, REQ_STATUS, badge, reqBadge, ICON, api, toast, busy, modal, confirmBox, readFile,
    state, isAdmin, isHR, isApprover, isEmployee, route, render, go, timers, syncButton, deviceLabel, refreshPill, refreshMe,
    loadBranches, branchOn, branchValue, branchQ, branchName, branchPicker, bindBranch, fingerprint,
  };
})();
