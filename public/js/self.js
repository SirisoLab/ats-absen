/* Portal karyawan: Absen online, Pengajuan, Riwayat, Slip gaji, Profil */
(() => {
  'use strict';
  const { $, $$, esc, pad, todayStr, longDate, medDate, monthName, shiftMonth, initials, rp, relTime, DAYS,
    STATUS, REQ_TYPES, permitText, permitFields, badge, reqBadge, ICON, api, toast, busy, modal, confirmBox, readFile, route, render, go, timers } = App;
  const EMP = ['employee'];

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) return reject(new Error('Perangkat ini tidak mendukung lokasi.'));
      if (!window.isSecureContext) return reject(new Error('Lokasi hanya bisa dipakai lewat alamat HTTPS. Hubungi HRD.'));
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        (err) => reject(new Error(err.code === 1 ? 'Izin lokasi ditolak. Aktifkan lokasi untuk aplikasi ini di pengaturan browser.' : 'Lokasi tidak ditemukan. Pastikan GPS aktif lalu coba lagi.')),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }
  const pickPhoto = () => new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'user';
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });

  // =====================================================================
  // Absen
  // =====================================================================
  route('absen', async (el) => {
    const d = await api('/self/today');
    const h = new Date().getHours();
    const greet = h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
    const sch = d.schedule;
    const toMin = (s) => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
    const ring = () => {
      const now = new Date(); const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      if (!sch) return { p: 0, time, label: 'Hari libur' };
      const m = now.getHours() * 60 + now.getMinutes();
      const p = Math.min(1, Math.max(0, (m - toMin(sch.start)) / (toMin(sch.end) - toMin(sch.start))));
      return { p, time, label: m < toMin(sch.start) ? `Masuk pukul ${sch.start}` : m >= toMin(sch.end) ? 'Jam kerja selesai' : `Pulang pukul ${sch.end}` };
    };
    const R = 92, C = 2 * Math.PI * R, rs = ring();
    // Sebelum jam pulang, scan berikutnya hanya aktivitas biasa (bukan pulang)
    const early = sch && new Date().getHours() * 60 + new Date().getMinutes() < toMin(sch.end);
    const action = !d.scans.length ? 'masuk' : early ? 'biasa' : 'pulang';
    const ACT = { masuk: 'Absen masuk', pulang: 'Absen pulang', biasa: 'Catat scan' }[action];
    const statusText = d.leave ? STATUS[d.leave.type] : d.in ? (d.status === 'terlambat' ? `Terlambat ${d.late_min} menit` : 'Tepat waktu') : sch ? 'Belum absen' : 'Libur';

    el.innerHTML = `
      <section class="self-hero">
        <div>
          <p class="muted" style="margin:0">${esc(longDate(d.date))}</p>
          <h1>${greet}, ${esc(d.employee.name.split(' ')[0])}</h1>
          <div class="chip-row wrap">
            <span class="chip">${ICON.calendar}${sch ? `${DAYS[new Date().getDay()]} ${sch.start}–${sch.end}` : 'Hari libur'}</span>
            ${d.wfh ? `<span class="chip chip-blue">${ICON.home}WFH disetujui</span>` : d.field ? `<span class="chip chip-blue">${ICON.pin}Karyawan lapangan</span>` : ''}
            ${d.permit ? `<span class="chip chip-blue">${ICON.clock}${REQ_TYPES[d.permit.type]}: ${esc(permitText(d.permit))}</span>` : ''}
            ${d.pending ? `<a class="chip" href="#/pengajuan">${d.pending} pengajuan menunggu</a>` : ''}
          </div>
        </div>
      </section>

      <div class="self-grid">
        <section class="card clock-card">
          <div class="ring big"><svg viewBox="0 0 208 208">
            <circle cx="104" cy="104" r="${R}" stroke="#eadcda" stroke-width="8" stroke-dasharray="1.2 5" fill="none"/>
            <circle id="ring-arc" cx="104" cy="104" r="${R}" stroke="var(--blue)" stroke-width="12" stroke-linecap="round" fill="none" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - rs.p)}" style="transition:stroke-dashoffset .6s"/></svg>
            <div class="center"><b id="ring-time">${rs.time}</b><span id="ring-label">${rs.label}</span></div>
          </div>
          <div class="today-status">
            <div><span class="muted small">Masuk</span><b>${d.in || '—'}</b></div>
            <div><span class="muted small">Status</span><b class="${d.status === 'terlambat' ? 'warn-text' : ''}">${esc(statusText)}</b></div>
            <div><span class="muted small">Pulang</span><b>${d.out || '—'}</b></div>
          </div>
          ${d.late_deduction ? `<p class="small warn-text" style="margin:0;text-align:center">Potongan keterlambatan hari ini: −${rp(d.late_deduction)}</p>` : ''}
          ${d.online.ok ? `
            <button class="btn btn-primary btn-xl" id="clock">${ICON.finger}${ACT} sekarang</button>
            ${action === 'biasa' ? `<p class="small muted center-text">Jam pulang mulai ${sch.end}. Scan sebelum itu tidak dihitung pulang.</p>` : ''}
            <p class="small muted center-text">${esc(d.online.reason)}${d.require_selfie ? ' Siapkan swafoto' : ''}${d.require_location ? `${d.require_selfie ? ' &' : ' Aktifkan'} lokasi GPS` : ''}.</p>`
          : `<div class="info-box">${ICON.finger}<div><b>Absen di mesin kantor</b><span>${esc(d.online.reason)}</span></div></div>
            <a class="btn btn-xl" href="#/pengajuan?type=wfh">${ICON.home}Ajukan WFH</a>`}
        </section>

        <div class="stack">
          ${d.field ? visitCard(d) : ''}
          <section class="card">
            <div class="card-head"><h2>Catatan hari ini</h2><span class="muted small">${d.scans.length} scan</span></div>
            ${d.scans.length ? `<ul class="feed">${d.scans.map((s, i) => `<li><span class="time">${esc(s.time)}</span>
              <div class="who"><b>${i === 0 ? 'Masuk' : i === d.scans.length - 1 && d.out ? 'Pulang' : 'Scan'}</b><span>${s.source === 'online' ? 'Absen online' : 'Mesin kantor'}</span></div>
              <span class="check">${ICON.tick}</span></li>`).join('')}</ul>` : '<div class="empty">Belum ada catatan hari ini.</div>'}
          </section>
          <section class="card quick">
            <a href="#/pengajuan">${ICON.doc}<span>Ajukan izin / telat / sakit / cuti</span>${ICON.right}</a>
            <a href="#/riwayat">${ICON.calendar}<span>Riwayat kehadiran</span>${ICON.right}</a>
            <a href="#/slip">${ICON.wallet}<span>Slip gaji</span>${ICON.right}</a>
          </section>
        </div>
      </div>`;

    timers.push(setInterval(() => {
      const s = ring(); const arc = $('#ring-arc'); if (!arc) return;
      arc.setAttribute('stroke-dashoffset', C * (1 - s.p)); $('#ring-time').textContent = s.time; $('#ring-label').textContent = s.label;
    }, 15000));

    const btn = $('#clock', el);
    if (btn) btn.onclick = async () => {
      let photo = null;
      if (d.require_selfie) {
        const f = await pickPhoto();
        if (!f) return;
        try { photo = await readFile(f, { maxDim: 900, quality: 0.78 }); } catch (err) { return toast(err.message, true); }
      }
      const posPromise = d.require_location ? getPosition() : Promise.resolve(null);
      let pos = null;
      const dialog = modal({
        title: ACT, desc: `${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · ${{ wfh: 'WFH', lapangan: 'Lapangan' }[d.online.mode] || 'Online'}`,
        submit: 'Kirim',
        body: `${photo ? `<img class="selfie-preview" src="${photo}" alt="Swafoto">` : ''}
          ${d.require_location ? `<p class="loc-line" id="loc">${ICON.pin}<span>Mencari lokasi…</span></p>` : ''}
          <label class="field"><span>Catatan <span class="hint">(opsional)</span></span><input name="note" maxlength="200" placeholder="${d.online.mode === 'lapangan' ? 'mis. kunjungan ke Toko Maju, Jl. Merdeka' : 'mis. kerja dari rumah, rapat online'}"></label>`,
        onSubmit: async (v) => {
          if (d.require_location) pos = await posPromise;
          return api('/self/clock', { method: 'POST', body: { photo, note: v.note, ...(pos || {}) } });
        },
      });
      posPromise.then((p) => { pos = p; const l = $('#loc'); if (l && p) l.innerHTML = `${ICON.pin}<span>Lokasi ditemukan (akurasi ±${Math.round(p.accuracy)} m)</span>`; })
        .catch((err) => { const l = $('#loc'); if (l) { l.classList.add('err'); l.innerHTML = `${ICON.pin}<span>${esc(err.message)}</span>`; } });
      const ok = await dialog;
      if (ok) { toast(`${ACT} pukul ${ok.time} tersimpan.`); render(); }
    };
    if (d.field) bindVisits(el, d);
  }, EMP);

  // ---------- Kunjungan (karyawan lapangan) ----------
  const hm = (ts) => ts ? ts.slice(11, 16) : '';
  const durText = (a, b) => { const m = Math.round((new Date((b || '').replace(' ', 'T')) - new Date(a.replace(' ', 'T'))) / 60000); return m >= 60 ? `${Math.floor(m / 60)} j ${m % 60} m` : `${m} mnt`; };
  function visitCard(d) {
    const open = d.visits.find((v) => !v.ended_at);
    return `<section class="card visit-card">
      <div class="card-head"><h2>Kunjungan hari ini</h2><span class="muted small">${d.visits.length} toko</span></div>
      <div class="card-body stack" style="gap:12px">
        ${open ? `<div class="visit-open"><span class="pulse"></span><div><b>Sedang di ${esc(open.customer)}</b><span>Sejak ${hm(open.started_at)}${open.purpose ? ` · ${esc(open.purpose)}` : ''}</span></div></div>
          <button class="btn btn-primary btn-block" id="visit-end" data-id="${open.id}">${ICON.tick}Selesai kunjungan</button>`
        : d.scans.length ? `<button class="btn btn-primary btn-block" id="visit-start">${ICON.pin}Check-in kunjungan</button>`
        : `<p class="small muted" style="margin:0">Absen masuk dulu, lalu check-in di setiap toko yang dikunjungi.</p>`}
        ${d.visits.length ? `<ol class="visit-list">${d.visits.slice().reverse().map((v) => `<li class="${v.ended_at ? '' : 'live'}">
          <span class="vt">${hm(v.started_at)}${v.ended_at ? `–${hm(v.ended_at)}` : ''}</span>
          <div><b>${esc(v.customer)}</b><span>${[v.ended_at ? durText(v.started_at, v.ended_at) : 'berlangsung', v.result || v.purpose].filter(Boolean).map(esc).join(' · ')}</span></div></li>`).join('')}</ol>` : ''}
      </div></section>`;
  }
  function bindVisits(el, d) {
    const start = $('#visit-start', el);
    if (start) start.onclick = async () => {
      let photo = null;
      if (d.require_selfie) {
        const f = await pickPhoto(); if (!f) return;
        try { photo = await readFile(f, { maxDim: 900, quality: 0.78 }); } catch (err) { return toast(err.message, true); }
      }
      const posPromise = getPosition();
      const dialog = modal({
        title: 'Check-in kunjungan', desc: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }), submit: 'Check-in',
        body: `${photo ? `<img class="selfie-preview" src="${photo}" alt="Swafoto di lokasi">` : ''}
          <p class="loc-line" id="loc">${ICON.pin}<span>Mencari lokasi…</span></p>
          <label class="field"><span>Toko / pelanggan</span><input name="customer" required maxlength="120" placeholder="mis. Toko Maju Jaya" list="cust-list"></label>
          <datalist id="cust-list">${[...new Set(JSON.parse(localStorage.getItem('absensi.customers') || '[]'))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          <label class="field"><span>Tujuan <span class="hint">(opsional)</span></span><input name="purpose" maxlength="300" placeholder="mis. ambil order, tagih invoice, pasang display"></label>`,
        onSubmit: async (v) => {
          const pos = await posPromise;
          const r = await api('/self/visits', { method: 'POST', body: { customer: v.customer, purpose: v.purpose, photo, ...pos } });
          const list = JSON.parse(localStorage.getItem('absensi.customers') || '[]');
          localStorage.setItem('absensi.customers', JSON.stringify([v.customer.trim(), ...list.filter((c) => c !== v.customer.trim())].slice(0, 40)));
          return r;
        },
      });
      posPromise.then((p) => { const l = $('#loc'); if (l) l.innerHTML = `${ICON.pin}<span>Lokasi ditemukan (akurasi ±${Math.round(p.accuracy)} m)</span>`; })
        .catch((err) => { const l = $('#loc'); if (l) { l.classList.add('err'); l.innerHTML = `${ICON.pin}<span>${esc(err.message)}</span>`; } });
      const ok = await dialog;
      if (ok) { toast(`Check-in kunjungan pukul ${ok.time}.`); render(); }
    };
    const end = $('#visit-end', el);
    if (end) end.onclick = async () => {
      const posPromise = getPosition().catch(() => null);
      const ok = await modal({
        title: 'Selesai kunjungan', submit: 'Selesai',
        body: '<label class="field"><span>Hasil kunjungan <span class="hint">(opsional)</span></span><textarea name="result" rows="3" maxlength="500" placeholder="mis. order 20 karton, tagihan lunas, toko tutup"></textarea></label>',
        onSubmit: async (v) => api(`/self/visits/${end.dataset.id}/end`, { method: 'POST', body: { result: v.result, ...((await posPromise) || {}) } }),
      });
      if (ok) { toast(`Kunjungan selesai pukul ${ok.time}.`); render(); }
    };
  }

  // =====================================================================
  // Pengajuan
  // =====================================================================
  route('pengajuan', async (el, params) => {
    const { rows } = await api('/self/requests');
    const pre = params.get('type') || 'izin';
    const TYPES = [['wfh', 'WFH', ICON.home, 'Kerja dari rumah, absen online'], ['izin', 'Izin', ICON.doc, 'Sehari penuh'],
      ['telat', 'Izin telat', ICON.clock, 'Datang lebih siang'], ['setengah', 'Setengah hari', ICON.clock, 'Masuk siang atau pulang siang'],
      ['sakit', 'Sakit', ICON.check, 'Lampirkan surat dokter'], ['cuti', 'Cuti', ICON.calendar, 'Cuti tahunan'], ['dinas', 'Dinas luar', ICON.pin, 'Tugas kantor di luar']];
    el.innerHTML = `
      <div class="page-head"><div><h1>Pengajuan</h1><p>WFH, izin, izin telat, setengah hari, sakit, cuti, dan dinas luar. Disetujui oleh atasan langsung Anda.</p></div></div>
      <div class="grid-2">
        <form class="card" id="req">
          <div class="card-head"><h2>Buat pengajuan</h2></div>
          <div class="card-body stack" style="gap:14px">
            <div class="type-cards">${TYPES.map(([v, l, ic, hint]) => `<label class="type-card"><input type="radio" name="type" value="${v}" ${v === pre ? 'checked' : ''}>${ic}<b>${l}</b><span>${hint}</span></label>`).join('')}</div>
            <div class="form-grid">
              <label class="field"><span id="from-lbl">Dari tanggal</span><input type="date" name="date_from" required value="${todayStr()}"></label>
              <label class="field" id="to-box"><span>Sampai tanggal</span><input type="date" name="date_to" required value="${todayStr()}"></label>
              <div id="permit-box" hidden></div>
            </div>
            <label class="field"><span>Alasan</span><textarea name="reason" rows="3" required maxlength="500" placeholder="Jelaskan singkat keperluan Anda"></textarea></label>
            <div class="field"><span>Lampiran <span class="hint">surat dokter / surat keterangan (foto atau PDF)</span></span>
              <label class="upload-drop" id="drop"><input type="file" accept="image/*,application/pdf" hidden id="att">${ICON.camera}<span id="att-name">Pilih atau foto dokumen</span></label>
              <p class="small muted" id="doc-hint" style="margin:4px 0 0"></p></div>
            <button class="btn btn-primary btn-block">Kirim pengajuan</button>
          </div>
        </form>
        <section class="card">
          <div class="card-head"><h2>Pengajuan saya</h2></div>
          ${rows.length ? `<ul class="req-mine">${rows.map((r) => `<li>
            <div><span class="type-pill t-${r.type}">${REQ_TYPES[r.type]}</span> ${reqBadge(r.status)}</div>
            <b>${r.date_from === r.date_to ? esc(longDate(r.date_from)) : `${esc(medDate(r.date_from))} – ${esc(medDate(r.date_to))}`}</b>
            ${permitText(r) ? `<span class="small">${esc(permitText(r))}</span>` : ''}
            <span class="small muted">${esc(r.reason)}</span>
            ${r.attachment_id ? `<a class="small" href="/api/files/${r.attachment_id}" target="_blank">Lihat lampiran</a>` : ''}
            ${r.approver_name && r.status !== 'cancelled' ? `<span class="small muted">Oleh ${esc(r.approver_name)}${r.decision_note ? ` — “${esc(r.decision_note)}”` : ''}</span>` : ''}
            ${r.status === 'pending' ? `<button class="link danger" data-cancel="${r.id}">Batalkan pengajuan</button>` : ''}
          </li>`).join('')}</ul>` : '<div class="empty">Belum ada pengajuan.</div>'}
        </section>
      </div>`;
    const f = $('#req', el);
    let attachment = null, attachmentName = '';
    const hint = () => {
      const t = f.type.value;
      $('#doc-hint', el).textContent = ['sakit', 'izin'].includes(t)
        ? (attachment ? 'Lampiran terpasang. Hari izin/sakit tidak dipotong.' : 'Tanpa surat, hari izin/sakit dikenai potongan harian.') : 'Lampiran opsional.';
      $('#doc-hint', el).className = `small ${['sakit', 'izin'].includes(t) && !attachment ? 'warn-text' : 'muted'}`;
    };
    const syncType = () => {
      const partial = permitFields(f.type.value);
      $('#from-lbl', el).textContent = partial ? 'Tanggal' : 'Dari tanggal';
      $('#to-box', el).hidden = !!partial; $('#permit-box', el).hidden = !partial; $('#permit-box', el).innerHTML = partial;
      if (partial) f.date_to.value = f.date_from.value;
      hint();
    };
    $$('input[name=type]', f).forEach((r) => r.onchange = syncType); syncType();
    f.date_from.onchange = () => { if (permitFields(f.type.value) || f.date_to.value < f.date_from.value) f.date_to.value = f.date_from.value; };
    $('#att', el).onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try { attachment = await readFile(file, { maxDim: 1800 }); attachmentName = file.name; $('#att-name', el).textContent = file.name; $('#drop', el).classList.add('has'); hint(); }
      catch (err) { toast(err.message, true); }
    };
    f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('button.btn-primary'), async () => {
      const v = Object.fromEntries(new FormData(f));
      await api('/self/requests', { method: 'POST', body: { ...v, attachment, attachment_name: attachmentName } });
      toast('Pengajuan terkirim. Menunggu persetujuan atasan.'); go('pengajuan');
      render();
    }); };
    $$('[data-cancel]', el).forEach((b) => b.onclick = async () => {
      if (!await confirmBox('Batalkan pengajuan?', 'Pengajuan ini akan dibatalkan.', 'Batalkan')) return;
      await api(`/self/requests/${b.dataset.cancel}`, { method: 'DELETE' }); toast('Pengajuan dibatalkan.'); render();
    });
  }, EMP);

  // =====================================================================
  // Riwayat
  // =====================================================================
  route('riwayat', async (el, params) => {
    const month = params.get('month') || todayStr().slice(0, 7);
    const { data: r, rules } = await api(`/self/attendance?month=${month}`);
    const days = r.days.filter((x) => x.date <= todayStr()).reverse();
    const cut = r.late_deduction + r.absent_deduction + r.nodoc_deduction + r.half_deduction;
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Riwayat kehadiran</h1><p>${esc(monthName(month))}</p></div>
        <div class="actions"><button class="btn" id="prev">${ICON.left}</button><input type="month" id="month" value="${month}" max="${todayStr().slice(0, 7)}"><button class="btn" id="next" ${month >= todayStr().slice(0, 7) ? 'disabled' : ''}>${ICON.right}</button></div>
      </div>
      <section class="stats">
        <div class="stat"><div class="stat-label">Hadir</div><div class="stat-value">${r.hadir}<small>/ ${r.workdays} hari</small></div></div>
        <div class="stat"><div class="stat-label">Terlambat</div><div class="stat-value">${r.terlambat}<small>kali · ${r.late_min} mnt</small></div></div>
        <div class="stat"><div class="stat-label">Izin / sakit / cuti</div><div class="stat-value">${r.izin + r.sakit + r.cuti + r.dinas}<small>hari</small></div></div>
        <div class="stat"><div class="stat-label">Potongan</div><div class="stat-value money ${cut ? 'neg' : ''}">${cut ? `−${rp(cut)}` : 'Rp0'}</div></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Per hari</h2><span class="small muted">Aturan telat: ${rules.map((x) => `${x.from_min}${x.to_min ? `–${x.to_min}` : '+'} mnt −${rp(x.amount)}`).join(' · ') || 'tidak ada potongan'}</span></div>
        ${days.length ? `<ul class="day-list">${days.map((x) => { const c = x.late_deduction + x.day_deduction; return `<li class="${x.status === 'libur' ? 'off' : ''}">
          <div class="dl-date"><b>${new Date(`${x.date}T00:00:00`).getDate()}</b><span>${DAYS[new Date(`${x.date}T00:00:00`).getDay()].slice(0, 3)}</span></div>
          <div class="dl-main"><div>${badge(x.status)}${x.wfh ? ' <span class="badge b-online">WFH</span>' : ''}${x.permit ? ` <span class="badge b-izin">${REQ_TYPES[x.permit.type]}</span>` : ''}</div>
            <span class="small muted">${x.in ? `Masuk ${x.in}${x.out ? ` · pulang ${x.out}` : ''}` : x.shift ? `Jadwal ${x.shift.start}–${x.shift.end}` : ''}${x.late_min ? ` · telat ${x.late_min} mnt` : ''}${x.leave ? (x.leave.has_document ? ' · ada surat' : ' · tanpa surat') : ''}</span></div>
          <div class="dl-cut ${c ? 'neg' : 'muted'}">${c ? `−${rp(c)}` : ''}</div></li>`; }).join('')}</ul>` : '<div class="empty">Belum ada data bulan ini.</div>'}
      </section>`;
    const setP = (o) => go('riwayat', { month, ...o });
    $('#prev', el).onclick = () => setP({ month: shiftMonth(month, -1) });
    $('#next', el).onclick = () => setP({ month: shiftMonth(month, 1) });
    $('#month', el).onchange = (e) => e.target.value && setP({ month: e.target.value });
  }, EMP);

  // =====================================================================
  // Slip gaji
  // =====================================================================
  route('slip', async (el, params) => {
    const month = params.get('month') || todayStr().slice(0, 7);
    const { slip, final, company } = await api(`/self/payslip?month=${month}`);
    const html = App.slipHtml(slip, month, company);
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Slip gaji</h1><p>${esc(monthName(month))}${final ? '' : ' · sementara, berubah sampai akhir bulan'}</p></div>
        <div class="actions"><button class="btn" id="prev">${ICON.left}</button><input type="month" id="month" value="${month}" max="${todayStr().slice(0, 7)}"><button class="btn" id="next" ${month >= todayStr().slice(0, 7) ? 'disabled' : ''}>${ICON.right}</button>
          <button class="btn btn-primary" id="print">${ICON.print}Cetak / simpan PDF</button></div>
      </div>
      <section class="card card-body slip-card">${html}</section>`;
    const setP = (o) => go('slip', { month, ...o });
    $('#prev', el).onclick = () => setP({ month: shiftMonth(month, -1) });
    $('#next', el).onclick = () => setP({ month: shiftMonth(month, 1) });
    $('#month', el).onchange = (e) => e.target.value && setP({ month: e.target.value });
    $('#print', el).onclick = () => App.printSlip(html);
  }, EMP);

  // =====================================================================
  // Profil
  // =====================================================================
  route('profil', async (el) => {
    const { employee: e, supervisor, shift } = await api('/self/profile');
    const row = (k, v) => `<dt>${k}</dt><dd>${v ? esc(v) : '<span class="muted">—</span>'}</dd>`;
    const G = { L: 'Laki-laki', P: 'Perempuan' };
    el.innerHTML = `
      <div class="profile-head card">
        ${App.avatar(e.photo_id, e.name, 'xl')}
        <div><h1>${esc(e.name)}</h1><p class="muted">${esc(e.position || '—')} · ${esc(e.department || '—')}</p>
          <div class="chip-row wrap"><span class="chip">ID ${esc(e.pin)}</span><span class="chip">${esc((e.employment_status || '').replace(/^./, (c) => c.toUpperCase()))}</span>${supervisor ? `<span class="chip">Atasan: ${esc(supervisor.name)}</span>` : ''}</div></div>
        <button class="btn install-btn" hidden style="margin-left:auto">${ICON.install}Pasang aplikasi</button>
      </div>
      <div class="grid-2 grid-even" style="margin-top:16px">
        <section class="card"><div class="card-head"><h2>Data pribadi</h2></div><div class="card-body"><dl class="kv">
          ${row('NIK', e.nik)}${row('Tempat, tgl lahir', [e.birth_place, e.birth_date && longDate(e.birth_date).replace(/^\w+, /, '')].filter(Boolean).join(', '))}
          ${row('Jenis kelamin', G[e.gender])}${row('Alamat', e.address)}${row('No. HP', e.phone)}${row('Email', e.email)}
          ${row('Tanggal masuk', e.join_date && longDate(e.join_date).replace(/^\w+, /, ''))}${row('Rekening', [e.bank_name, e.bank_account].filter(Boolean).join(' · '))}
        </dl><p class="small muted" style="margin:14px 0 0">Ada data yang salah? Hubungi HRD untuk memperbarui.</p></div></section>
        <div class="stack">
          <section class="card"><div class="card-head"><h2>Jadwal kerja</h2><span class="muted small">${esc(shift?.name || '')}</span></div>
            <div class="card-body"><dl class="kv">${(shift?.days || []).map((d) => `<dt>${DAYS[d.dow]}</dt><dd>${d.start} – ${d.end}</dd>`).join('')}</dl></div></section>
          <form class="card" id="pw"><div class="card-head"><h2>Ganti kata sandi</h2></div>
            <div class="card-body stack" style="gap:12px">
              <label class="field"><span>Kata sandi lama</span><input type="password" name="current" required autocomplete="current-password"></label>
              <label class="field"><span>Kata sandi baru <span class="hint">(min. 8 karakter)</span></span><input type="password" name="next" required minlength="8" autocomplete="new-password"></label>
              <div><button class="btn btn-primary">Simpan kata sandi</button></div></div></form>
        </div>
      </div>`;
    $('#pw', el).onsubmit = async (ev) => {
      ev.preventDefault();
      try { await api('/self/password', { method: 'PUT', body: Object.fromEntries(new FormData(ev.target)) }); toast('Kata sandi diganti. Silakan masuk lagi.'); setTimeout(() => location.reload(), 900); }
      catch (err) { toast(err.message, true); }
    };
    window.dispatchEvent(new Event('sync-install'));
  }, EMP);
})();
