/* Halaman admin: Ringkasan, Kehadiran, Laporan, Mesin */
(() => {
  'use strict';
  const { $, $$, esc, pad, todayStr, addDays, longDate, shortDate, medDate, monthName, shiftMonth, initials, rp, relTime,
    STATUS, REQ_TYPES, permitText, permitFields, badge, ICON, api, toast, busy, modal, route, render, go, timers, syncButton, deviceLabel, refreshPill, isAdmin, isHR, loadBranches, branchQ, branchName, branchPicker, bindBranch } = App;

  // =====================================================================
  // Ringkasan
  // =====================================================================
  route('', async (el) => {
    await loadBranches();
    const d = await api(`/dashboard${branchQ('?')}`);
    const devL = deviceLabel(d.device);
    const pct = (n) => (d.total ? Math.round((n / d.total) * 100) : 0);
    const h = new Date().getHours();
    const greet = h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
    const present = d.hadir + d.terlambat;
    const DAY = ['Mg', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb'];
    const dist = [['Tepat waktu', d.hadir, 'p-ok'], ['Terlambat', d.terlambat, 'p-late'], ['Izin', d.izin, 'p-leave'], ['Belum absen', d.belum, 'p-idle']];
    const week = d.trend.slice(-7);
    const avg = week.length ? Math.round(week.reduce((n, t) => n + (t.total ? t.present / t.total : 0), 0) / week.length * 100) : 0;

    const toMin = (s) => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
    const sh = d.shift;
    const ringState = () => {
      const now = new Date();
      const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      if (!sh) return { p: 0, label: 'Hari libur', time };
      const m = now.getHours() * 60 + now.getMinutes();
      const p = Math.min(1, Math.max(0, (m - toMin(sh.start)) / (toMin(sh.end) - toMin(sh.start))));
      const label = m < toMin(sh.start) ? 'Belum jam kerja' : m >= toMin(sh.end) ? 'Jam kerja selesai' : `Jam kerja · ${Math.round(p * 100)}%`;
      return { p, label, time };
    };
    const R = 74, C = 2 * Math.PI * R;
    const rs = ringState();

    const M = d.month;
    const segs = [['Tepat waktu', M.ontime, 'var(--navy)'], ['Terlambat', M.terlambat, 'var(--late)'],
      ['Izin/sakit/cuti', M.leave, 'var(--blue-2)'], ['Alpa', M.alpa, '#cdbfbd']];
    const segTotal = segs.reduce((n, s) => n + s[1], 0) || 1;

    const byHour = new Map();
    const put = (time, kind, r) => { const hh = time.slice(0, 2); if (!byHour.has(hh)) byHour.set(hh, { masuk: [], pulang: [] }); byHour.get(hh)[kind].push(r); };
    d.checkedIn.forEach((r) => { put(r.in, 'masuk', r); if (r.out) put(r.out, 'pulang', r); });
    const startH = sh ? +sh.start.slice(0, 2) : 8;
    const hourSet = new Set([...byHour.keys()].map(Number));
    [startH - 1, startH, startH + 1].forEach((x) => hourSet.add(x));
    const hoursList = [...hourSet].sort((a, b) => a - b);
    const faces = (list) => `<span class="faces">${list.slice(0, 3).map((r) => `<i title="${esc(r.name)}">${esc(initials(r.name))}</i>`).join('')}${list.length > 3 ? `<i class="more">+${list.length - 3}</i>` : ''}</span>`;
    const names = (list) => list.slice(0, 2).map((r) => r.name.split(' ')[0]).join(', ') + (list.length > 2 ? ` +${list.length - 2}` : '');

    el.innerHTML = `
      <section class="hero">
        <div>
          <h1>${greet}, ${esc(App.state.me.user.name)}</h1>
          <p class="sub">
            <span>${esc(longDate(d.date))}${sh ? ` · jam kerja ${sh.start}–${sh.end}` : d.holiday ? ` · libur: ${esc(d.holiday)}` : ' · hari libur'}</span>
            <span class="device-pill"><span class="dot ${devL.cls}"></span>${esc(devL.text)}</span>
            <button class="btn btn-sm" id="sync">${ICON.sync}Tarik data mesin</button>${branchPicker()}
          </p>
          <div class="dist">
            ${dist.map(([label, n, cls]) => `<div class="dist-item" style="flex:${Math.max(pct(n), 10)} 1 0"><span>${label}</span><div class="dist-pill ${cls}" title="${n} orang">${pct(n)}%</div></div>`).join('')}
          </div>
        </div>
        <div class="bignums">
          <div class="bignum"><b>${d.total}</b><span>${ICON.users}Dijadwalkan</span></div>
          <div class="bignum"><b>${present}</b><span>${ICON.check}Hadir</span></div>
          <div class="bignum"><b>${d.wfhToday}</b><span>${ICON.home}WFH</span></div>
        </div>
      </section>

      <div class="dash">
        <section class="card star-card a-star">
          ${d.star ? `<span class="tag">Paling disiplin · ${esc(monthName(d.date.slice(0, 7)).split(' ')[0])}</span>
            <div class="monogram">${esc(initials(d.star.name))}</div>
            <div class="star-foot"><div><b>${esc(d.star.name)}</b><span>${esc([d.star.department || 'Karyawan', d.star.branch].filter(Boolean).join(' · '))}</span></div><span class="glass-pill">${d.star.rate}% tepat</span></div>`
          : '<div class="star-foot"><div><b>Belum ada data</b><span>Rekap muncul setelah ada scan</span></div></div>'}
        </section>

        <section class="card a-week">
          <div class="card-head"><h2>Kehadiran</h2><a class="round-link" href="#/laporan" title="Laporan">${ICON.arrow}</a></div>
          <div class="metric"><b>${avg}%</b><span>rata-rata<br>7 hari kerja</span></div>
          <div class="capsules capsules-pad">
            ${week.map((t, i) => { const p = t.total ? Math.round((t.present / t.total) * 100) : 0; const last = i === week.length - 1;
              return `<div class="capsule ${last ? 'today' : ''}" title="${esc(shortDate(t.date))}: ${t.present}/${t.total} hadir">${last ? `<span class="tip">${t.present}/${t.total}</span>` : ''}
                <div class="track"><div class="fill" style="height:${Math.max(p, 4)}%"></div></div><span class="lbl">${DAY[new Date(`${t.date}T00:00:00`).getDay()]}</span></div>`; }).join('')}
          </div>
        </section>

        <section class="card a-clock">
          <div class="card-head"><h2>Jam kerja</h2><a class="round-link" href="#/pengaturan" title="Atur jadwal">${ICON.arrow}</a></div>
          <div class="clock-wrap"><div class="ring">
            <svg viewBox="0 0 168 168"><circle cx="84" cy="84" r="${R}" stroke="#eadcda" stroke-width="8" stroke-dasharray="1.2 4.6" fill="none"/>
              <circle id="ring-arc" cx="84" cy="84" r="${R}" stroke="var(--blue)" stroke-width="11" stroke-linecap="round" fill="none" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - rs.p)}" style="transition:stroke-dashoffset .6s"/></svg>
            <div class="center"><b id="ring-time">${rs.time}</b><span id="ring-label">${rs.label}</span></div>
          </div></div>
          <div class="clock-foot">
            <div class="chip-row">${sh ? `<span class="chip">Masuk ${esc(sh.start)}</span><span class="chip">Pulang ${esc(sh.end)}</span>` : '<span class="chip">Libur</span>'}</div>
            <a class="chip-navy" href="#/kehadiran" title="Lihat kehadiran">${ICON.clock}</a>
          </div>
        </section>

        <section class="card a-comp">
          <div class="comp-top"><h2>Bulan ini</h2><b>${M.rate}%</b></div>
          <div class="comp-bar">
            ${segs.filter((s) => s[1] > 0).map(([label, n, c]) => { const p = Math.round((n / segTotal) * 100);
              return `<div class="comp-seg" style="flex:${Math.max(p, 6)} 1 0"><span>${p}%</span><i style="background:${c}" title="${label}: ${n}">${p >= 25 ? label.split('/')[0] : ''}</i></div>`; }).join('') || '<div class="muted small">Belum ada data bulan ini.</div>'}
          </div>
          <div class="comp-legend">
            ${segs.map(([label, n, c]) => `<div><i style="background:${c}"></i>${label}<b>${n}</b></div>`).join('')}
            ${isHR() ? `<div style="grid-column:1/-1;border-top:1px solid var(--line);padding-top:8px;margin-top:2px">Potongan telat<b>${rp(M.late_deduction)}</b></div>` : ''}
          </div>
        </section>

        <section class="card acc a-acc">
          <details open><summary>Mesin absensi ${(d.device.devices || []).length > 1 ? `<span class="muted" style="margin-left:6px;margin-right:auto">${d.device.devices.length}</span>` : ''}${ICON.chev}</summary>
            <div class="acc-body">${d.device.mode === 'demo' ? `<div class="device-row"><span class="device-thumb"></span>
                <div style="flex:1;min-width:0"><b>Mode demo</b><span>Tanpa mesin</span></div><a class="round-link" href="#/mesin" title="Detail mesin">${ICON.arrow}</a></div>`
              : (d.device.devices || []).map((m) => { const off = (d.device.offline || []).includes(m.name); return `<div class="device-row"><span class="device-thumb"></span>
                <div style="flex:1;min-width:0"><b>${esc(m.name)}</b><span>${esc([m.branch, m.mode === 'tcp' ? `TCP/IP · ${m.ip}` : 'Push (ADMS)'].filter(Boolean).join(' · '))}</span></div>
                <span class="dot ${off ? 'err' : 'ok'}" title="${off ? 'Tidak terhubung' : 'Aktif'}"></span>
                <a class="round-link" href="#/mesin" title="Detail mesin">${ICON.arrow}</a></div>`; }).join('')}
              ${d.device.pending?.length ? `<a class="small" href="#/mesin">${d.device.pending.length} mesin baru menunggu persetujuan</a>` : ''}</div>
          </details>
          <details ${d.missing.length ? 'open' : ''}><summary>Belum absen <span class="muted" style="margin-left:6px;margin-right:auto">${d.belum}</span>${ICON.chev}</summary>
            <div class="acc-body">${d.missing.length ? d.missing.slice(0, 5).map((r) => `
              <div class="device-row" style="padding:5px 0"><span class="avatar">${esc(initials(r.name))}</span>
                <div style="flex:1;min-width:0"><b style="font-size:13.5px">${esc(r.name)}</b><span>${esc(r.department || '—')}</span></div>
                <button class="btn btn-sm" data-leave="${r.employee_id}" data-name="${esc(r.name)}">Beri ket.</button></div>`).join('')
              + (d.belum > 5 ? `<a class="small" href="#/kehadiran?status=belum">Lihat ${d.belum - 5} lainnya</a>` : '') : '<span class="muted small">Semua sudah tercatat.</span>'}</div>
          </details>
          <details><summary>Terlambat hari ini <span class="muted" style="margin-left:6px;margin-right:auto">${d.terlambat}</span>${ICON.chev}</summary>
            <div class="acc-body">${d.late.length ? d.late.map((r) => `<div class="device-row" style="padding:5px 0"><span class="avatar">${esc(initials(r.name))}</span>
              <div style="flex:1"><b style="font-size:13.5px">${esc(r.name)}</b><span>Masuk ${esc(r.in)} · +${r.late_min} mnt</span></div>
              ${isHR() ? `<span class="badge b-terlambat">−${rp(r.late_deduction)}</span>` : ''}</div>`).join('') : '<span class="muted small">Tidak ada yang terlambat.</span>'}</div>
          </details>
        </section>

        <section class="card a-tl">
          <div class="tl-head">
            <a class="tl-nav" href="#/kehadiran?date=${addDays(d.date, -1)}">Kemarin</a>
            <h2>Alur scan · ${esc(new Date(`${d.date}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }))}</h2>
            <a class="tl-nav" href="#/kehadiran?tab=log">Semua log</a>
          </div>
          <div class="tl-grid">${hoursList.map((hh) => { const g = byHour.get(pad(hh)) || { masuk: [], pulang: [] }; const late = g.masuk.some((r) => r.status === 'terlambat');
            return `<div class="tl-row"><span class="h">${pad(hh)}:00</span><div class="lane">
              ${g.masuk.length ? `<div class="tl-event ${late ? 'late' : ''}"><div><b>${g.masuk.length} masuk</b><span>${esc(names(g.masuk))}</span></div>${faces(g.masuk)}</div>` : ''}
              ${g.pulang.length ? `<div class="tl-event out"><div><b>${g.pulang.length} pulang</b><span>${esc(names(g.pulang))}</span></div>${faces(g.pulang)}</div>` : ''}
            </div></div>`; }).join('')}</div>
        </section>

        <section class="card navy-card a-navy">
          <div class="navy-head"><h2>Sudah absen</h2><b>${d.checkedIn.length}/${d.total}</b></div>
          ${d.checkedIn.length ? `<ul class="navy-list">${d.checkedIn.map((r) => `
            <li><span class="ic">${esc(initials(r.name))}</span>
              <div class="tx"><b>${esc(r.name)}${r.wfh ? ' <em class="wfh-tag">WFH</em>' : ''}</b><span>Masuk ${esc(r.in)}${r.out ? ` · pulang ${esc(r.out)}` : ''}${r.status === 'terlambat' ? ` · telat ${r.late_min} mnt` : ''}</span></div>
              <span class="check ${r.status === 'terlambat' ? 'late' : ''}">${ICON.tick}</span></li>`).join('')}</ul>` : '<div class="navy-empty">Belum ada yang absen hari ini.</div>'}
        </section>
      </div>`;

    $('#sync', el).onclick = (e) => syncButton(e.currentTarget, render);
    bindBranch(el);
    $$('[data-leave]', el).forEach((b) => b.onclick = () => leaveDialog(+b.dataset.leave, b.dataset.name, d.date).then((ok) => ok && render()));
    timers.push(setInterval(() => {
      const s = ringState(); const arc = $('#ring-arc'); if (!arc) return;
      arc.setAttribute('stroke-dashoffset', C * (1 - s.p));
      $('#ring-time').textContent = s.time; $('#ring-label').textContent = s.label;
    }, 20000));
  });

  // present = sudah scan: hanya izin sebagian hari yang masuk akal
  function leaveDialog(employeeId, name, date, present = false) {
    const dialog = modal({
      title: 'Beri keterangan', desc: `${name} · ${longDate(date)}`,
      body: `
        <label class="field"><span>Jenis</span>
          <select name="type" id="lv-type">${present ? '' : '<option value="izin">Izin sehari penuh</option><option value="sakit">Sakit</option><option value="cuti">Cuti</option><option value="dinas">Dinas luar</option>'}<option value="telat">Izin telat</option><option value="setengah">Izin setengah hari</option></select></label>
        <div id="lv-extra" class="stack" style="gap:12px"></div>
        <label class="field"><span>Catatan <span class="hint">(opsional)</span></span><input name="note" maxlength="200" placeholder="mis. surat dokter menyusul"></label>`,
      onSubmit: async (v) => {
        if (['telat', 'setengah'].includes(v.type)) { await api('/permits', { method: 'POST', body: { employee_id: employeeId, date, ...v } }); toast('Izin disimpan.'); return true; }
        await api('/leaves', { method: 'POST', body: { employee_id: employeeId, date, ...v, has_document: v.has_document === 'on' } }); toast('Keterangan disimpan.'); return true; },
    });
    const sel = $('#lv-type');
    const extra = () => { $('#lv-extra').innerHTML = permitFields(sel.value) || `<label class="check-row"><input type="checkbox" name="has_document"> Ada surat (surat dokter / surat keterangan lain)</label>
        <p class="small muted" style="margin:-4px 0 0">Izin/sakit tanpa surat dikenai potongan harian sesuai master potongan. Cuti & dinas tidak dipotong.</p>`; };
    sel.onchange = extra; extra();
    return dialog;
  }
  App.leaveDialog = leaveDialog;

  function showSelfie(id, name, ts, lat, lng, acc, note) {
    modal({
      title: `Absen online · ${name}`, desc: ts, noFoot: true,
      body: `${id ? `<img class="selfie-full" src="/api/files/${id}" alt="Swafoto ${esc(name)}">` : '<p class="muted">Tanpa swafoto.</p>'}
        ${note ? `<p style="margin:0"><span class="muted small">Catatan:</span> ${esc(note)}</p>` : ''}
        ${lat != null ? `<p class="small" style="margin:0">Lokasi: ${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}${acc ? ` (akurasi ±${Math.round(acc)} m)` : ''}
          · <a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener">Buka di peta</a></p>` : '<p class="small muted" style="margin:0">Tanpa lokasi.</p>'}`,
    });
  }

  // =====================================================================
  // Kehadiran
  // =====================================================================
  route('kehadiran', async (el, params) => {
    const date = params.get('date') || todayStr();
    const tab = params.get('tab') || 'harian';
    const status = params.get('status') || 'semua';
    const q = params.get('q') || '';
    const setP = (o) => go('kehadiran', Object.fromEntries(Object.entries({ date, tab, status, q, ...o }).filter(([, v]) => v && v !== 'semua')));
    await loadBranches();

    el.innerHTML = `
      <div class="page-head">
        <div><h1>Kehadiran</h1><p>${esc(longDate(date))}${branchName() ? ` · ${esc(branchName())}` : ''}</p></div>
        <div class="actions">
          <button class="btn" id="prev" aria-label="Hari sebelumnya">${ICON.left}</button>
          <input type="date" id="date" value="${date}" max="${todayStr()}">
          <button class="btn" id="next" aria-label="Hari berikutnya" ${date >= todayStr() ? 'disabled' : ''}>${ICON.right}</button>
          ${date !== todayStr() ? '<button class="btn" id="today">Hari ini</button>' : ''}${branchPicker()}
          <button class="btn btn-primary" id="sync">${ICON.sync}Tarik data</button>
        </div>
      </div>
      <section class="card" id="box"><div class="empty">Memuat…</div></section>`;
    $('#prev', el).onclick = () => setP({ date: addDays(date, -1) });
    $('#next', el).onclick = () => setP({ date: addDays(date, 1) });
    $('#date', el).onchange = (e) => e.target.value && setP({ date: e.target.value });
    if ($('#today', el)) $('#today', el).onclick = () => setP({ date: todayStr() });
    $('#sync', el).onclick = (e) => syncButton(e.currentTarget, render);
    bindBranch(el);

    const box = $('#box', el);
    const tabs = `<div class="seg"><button data-tab="harian" class="${tab === 'harian' ? 'on' : ''}">Rekap harian</button><button data-tab="log" class="${tab === 'log' ? 'on' : ''}">Log scan</button></div>`;

    if (tab === 'log') {
      const { rows } = await api(`/logs?date=${date}${branchQ()}`);
      const SRC = { tcp: 'Mesin (TCP/IP)', adms: 'Mesin (push)', demo: 'Demo', online: 'Online' };
      box.innerHTML = `
        <div class="toolbar">${tabs}<span class="muted small" style="margin-left:auto">${rows.length} scan</span></div>
        ${rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Jam</th><th>Karyawan</th><th>ID</th><th>Sumber</th><th>Mesin</th><th>Bukti</th></tr></thead>
          <tbody>${rows.map((r, i) => `<tr>
            <td class="time-cell">${esc(r.ts.slice(11))}</td>
            <td>${r.name ? esc(r.name) : '<span class="muted">Belum terdaftar</span>'}</td>
            <td>${esc(r.pin)}</td>
            <td>${r.source === 'online' ? `<span class="badge b-online">${{ wfh: 'Online · WFH', lapangan: 'Online · Lapangan' }[r.mode] || 'Online'}</span>` : `<span class="muted">${SRC[r.source] || esc(r.source)}</span>`}</td>
            <td class="muted small">${r.device ? esc(r.device + (r.device_branch ? ` · ${r.device_branch}` : '')) : '—'}</td>
            <td>${r.source === 'online' ? `<button class="btn btn-sm" data-proof="${i}">${ICON.camera}Lihat</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">Tidak ada scan pada tanggal ini.</div>'}`;
      $$('[data-proof]', box).forEach((b) => b.onclick = () => { const r = rows[+b.dataset.proof]; showSelfie(r.selfie_id, r.name, r.ts, r.lat, r.lng, r.accuracy, r.note); });
    } else {
      const { rows } = await api(`/attendance?date=${date}${branchQ()}`);
      const groups = {
        semua: () => true, hadir: (r) => r.status === 'hadir', terlambat: (r) => r.status === 'terlambat',
        wfh: (r) => r.wfh, izin: (r) => !!r.permit || ['izin', 'sakit', 'cuti', 'dinas'].includes(r.status), belum: (r) => ['belum', 'alpa'].includes(r.status),
      };
      const labels = { semua: 'Semua', hadir: 'Tepat waktu', terlambat: 'Terlambat', wfh: 'WFH', izin: 'Izin', belum: 'Belum/alpa' };
      const ql = q.toLowerCase();
      const list = rows.filter(groups[status] || groups.semua)
        .filter((r) => !ql || r.name.toLowerCase().includes(ql) || r.pin.includes(ql) || (r.department || '').toLowerCase().includes(ql));
      box.innerHTML = `
        <div class="toolbar">${tabs}
          <div class="seg">${Object.keys(groups).map((k) => `<button data-status="${k}" class="${status === k ? 'on' : ''}">${labels[k]}<span class="n">${rows.filter(groups[k]).length}</span></button>`).join('')}</div>
          <input type="search" id="q" placeholder="Cari nama, ID, departemen" value="${esc(q)}" style="margin-left:auto">
        </div>
        ${rows.length === 0 ? '<div class="empty">Belum ada karyawan. <a href="#/karyawan">Tambah karyawan</a>.</div>' : list.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Karyawan</th><th>Jadwal</th><th>Masuk</th><th>Pulang</th><th>Status</th><th>Keterangan</th>${isHR() ? '<th class="num">Potongan</th>' : ''}<th></th></tr></thead>
          <tbody>${list.map((r) => { const cut = r.late_deduction + r.day_deduction; return `<tr>
            <td><div class="person"><span class="avatar">${esc(initials(r.name))}</span><div><b>${esc(r.name)}</b><span>${esc([r.department || '—', r.branch].filter(Boolean).join(' · '))} · ID ${esc(r.pin)}</span></div></div></td>
            <td class="muted tabular">${r.shift ? `${esc(r.shift.start)}–${esc(r.shift.end)}` : 'Libur'}</td>
            <td class="time-cell ${r.status === 'terlambat' ? 'late' : ''}">${r.in || '<span class="muted">—</span>'}</td>
            <td class="time-cell">${r.out || '<span class="muted">—</span>'}</td>
            <td>${badge(r.status)}${r.wfh ? ' <span class="badge b-online">WFH</span>' : r.online ? ' <span class="badge b-online">Online</span>' : ''}${r.permit ? ` <span class="badge b-izin">${REQ_TYPES[r.permit.type]}</span>` : ''}</td>
            <td class="muted small">${[r.holiday ? esc(r.holiday) : '', r.status === 'terlambat' ? `Telat ${r.late_min} menit` : '', r.permit ? esc(permitText(r.permit)) : '', r.last_scan ? `Scan terakhir ${r.last_scan}, belum jam pulang` : '',
              r.leave ? (r.leave.has_document ? 'Ada surat' : 'Tanpa surat') : '', r.leave?.note ? esc(r.leave.note) : '', r.deduct_reason && !r.leave ? r.deduct_reason : ''].filter(Boolean).join(' · ')}</td>
            ${isHR() ? `<td class="num ${cut ? 'neg' : 'muted'}">${cut ? `−${rp(cut)}` : '—'}</td>` : ''}
            <td class="num">${r.leave ? `<button class="btn btn-sm" data-unleave="${r.leave.id}">Hapus ket.</button>` : r.permit ? `<button class="btn btn-sm" data-unpermit="${r.permit.id}">Hapus izin</button>` : r.shift ? `<button class="btn btn-sm" data-leave="${r.employee_id}" data-name="${esc(r.name)}" data-present="${r.in ? 1 : ''}">${r.in ? 'Beri izin' : 'Beri ket.'}</button>` : ''}</td>
          </tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Tidak ada yang cocok dengan filter.</div>'}`;
      $$('[data-status]', box).forEach((b) => b.onclick = () => setP({ status: b.dataset.status }));
      const qi = $('#q', box);
      if (qi) { let t; qi.oninput = () => { clearTimeout(t); t = setTimeout(() => setP({ q: qi.value.trim() }), 300); }; if (q) { qi.focus(); qi.setSelectionRange(q.length, q.length); } }
      $$('[data-leave]', box).forEach((b) => b.onclick = () => leaveDialog(+b.dataset.leave, b.dataset.name, date, !!b.dataset.present).then((ok) => ok && render()));
      $$('[data-unpermit]', box).forEach((b) => b.onclick = async () => { await api(`/permits/${b.dataset.unpermit}`, { method: 'DELETE' }); toast('Izin dihapus.'); render(); });
      $$('[data-unleave]', box).forEach((b) => b.onclick = async () => { await api(`/leaves/${b.dataset.unleave}`, { method: 'DELETE' }); toast('Keterangan dihapus.'); render(); });
    }
    $$('[data-tab]', box).forEach((b) => b.onclick = () => setP({ tab: b.dataset.tab, status: 'semua' }));
  });

  // =====================================================================
  // Kunjungan lapangan (admin & atasan tim lapangan)
  // =====================================================================
  route('kunjungan', async (el, params) => {
    const t = todayStr();
    const from = params.get('from') || `${t.slice(0, 7)}-01`;
    const to = params.get('to') || t;
    const emp = params.get('emp') || '';
    const qs = new URLSearchParams({ from, to, ...(emp ? { employee_id: emp } : {}) });
    const d = await api(`/visits?${qs}`);
    const setP = (o) => go('kunjungan', { from, to, emp, ...o });
    const hm = (ts) => (ts ? ts.slice(11, 16) : '');
    const dur = (m) => (m == null ? 'berlangsung' : m >= 60 ? `${Math.floor(m / 60)} j ${m % 60} m` : `${m} mnt`);
    const done = d.rows.filter((r) => r.duration_min != null);
    const avg = done.length ? Math.round(done.reduce((n, r) => n + r.duration_min, 0) / done.length) : 0;
    const customers = new Set(d.rows.map((r) => r.customer.toLowerCase())).size;

    // Kelompok per hari & per orang, untuk tautan rute
    const groups = [];
    const gmap = new Map();
    for (const r of d.rows.slice().reverse()) {
      const key = `${r.started_at.slice(0, 10)}|${r.employee_id}`;
      if (!gmap.has(key)) { const g = { date: r.started_at.slice(0, 10), name: r.name, position: r.position, rows: [] }; gmap.set(key, g); groups.push(g); }
      gmap.get(key).rows.push(r);
    }
    groups.reverse();
    const routeUrl = (rows) => {
      const pts = rows.filter((r) => r.lat != null).map((r) => `${r.lat},${r.lng}`);
      return pts.length >= 2 ? `https://www.google.com/maps/dir/${pts.join('/')}` : pts.length ? `https://www.google.com/maps?q=${pts[0]}` : '';
    };

    el.innerHTML = `
      <div class="page-head">
        <div><h1>Kunjungan lapangan</h1><p>${esc(shortDate(from))} – ${esc(shortDate(to))} ${to.slice(0, 4)}${isAdmin() ? '' : ' · tim Anda'}</p></div>
        <div class="actions">
          <select id="emp"><option value="">Semua sales</option>${d.people.map((p) => `<option value="${p.id}" ${String(p.id) === emp ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
          <input type="date" id="from" value="${from}" max="${t}"><span class="muted">–</span><input type="date" id="to" value="${to}" max="${t}">
          <a class="btn btn-primary" href="/api/visits/visits.csv?${qs}">${ICON.down}Unduh Excel (CSV)</a>
        </div>
      </div>
      <section class="stats">
        <div class="stat"><div class="stat-label">Total kunjungan</div><div class="stat-value">${d.rows.length}</div></div>
        <div class="stat"><div class="stat-label">Toko / pelanggan</div><div class="stat-value">${customers}</div></div>
        <div class="stat"><div class="stat-label">Sales aktif</div><div class="stat-value">${d.summary.length}<small>dari ${d.people.length}</small></div></div>
        <div class="stat"><div class="stat-label">Rata-rata durasi</div><div class="stat-value">${avg}<small>menit</small></div></div>
      </section>
      ${d.people.length === 0 ? `<section class="card empty">Belum ada karyawan lapangan. ${isAdmin() ? 'Buka <a href="#/karyawan">Karyawan</a> → Ubah → centang <b>Karyawan lapangan / sales outdoor</b>.' : ''}</section>` : `
      <section class="card section-gap">
        <div class="card-head"><h2>Per sales</h2></div>
        ${d.summary.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Sales</th><th class="num">Hari aktif</th><th class="num">Kunjungan</th><th class="num">Rata-rata / hari</th><th class="num">Toko berbeda</th><th class="num">Total di lokasi</th></tr></thead>
          <tbody>${d.summary.map((s) => `<tr class="clickable" data-emp="${s.employee_id}">
            <td><div class="person"><span class="avatar">${esc(initials(s.name))}</span><div><b>${esc(s.name)}</b><span>${esc(s.position || '—')}</span></div></div></td>
            <td class="num">${s.days}</td><td class="num"><b>${s.visits}</b></td><td class="num">${s.avg_per_day}</td><td class="num">${s.customers}</td>
            <td class="num">${dur(s.total_min)}${s.open ? ` <span class="muted small">(+${s.open} berlangsung)</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">Belum ada kunjungan di periode ini.</div>'}
      </section>
      ${groups.length ? `<div class="visit-days">${groups.map((g) => { const r = routeUrl(g.rows); return `
        <section class="card">
          <div class="card-head"><h2>${esc(g.name)} <span class="muted small">· ${esc(medDate(g.date))} · ${g.rows.length} kunjungan</span></h2>
            ${r ? `<a class="btn btn-sm" href="${r}" target="_blank" rel="noopener">${ICON.pin}${g.rows.length > 1 ? 'Lihat rute' : 'Lihat peta'}</a>` : ''}</div>
          <ol class="visit-list admin">${g.rows.map((v) => `<li class="${v.ended_at ? '' : 'live'}">
            <span class="vt">${hm(v.started_at)}${v.ended_at ? `–${hm(v.ended_at)}` : ''}<em>${dur(v.duration_min)}</em></span>
            <div><b>${esc(v.customer)}</b>
              ${v.purpose ? `<span>Tujuan: ${esc(v.purpose)}</span>` : ''}
              ${v.result ? `<span>Hasil: ${esc(v.result)}</span>` : ''}</div>
            <button class="btn btn-sm" data-visit="${v.id}">${ICON.camera}Bukti</button></li>`).join('')}</ol>
        </section>`; }).join('')}</div>` : ''}`}`;

    $('#emp', el).onchange = (e) => setP({ emp: e.target.value });
    $('#from', el).onchange = (e) => e.target.value && setP({ from: e.target.value });
    $('#to', el).onchange = (e) => e.target.value && setP({ to: e.target.value });
    $$('[data-emp]', el).forEach((tr) => tr.onclick = () => setP({ emp: tr.dataset.emp }));
    $$('[data-visit]', el).forEach((b) => b.onclick = () => {
      const v = d.rows.find((x) => x.id === +b.dataset.visit);
      showSelfie(v.selfie_id, `${v.name} di ${v.customer}`, `${medDate(v.started_at.slice(0, 10))} ${hm(v.started_at)}`, v.lat, v.lng, v.accuracy,
        [v.purpose && `Tujuan: ${v.purpose}`, v.result && `Hasil: ${v.result}`].filter(Boolean).join(' · '));
    });
  }, ['approver']);

  // =====================================================================
  // Laporan
  // =====================================================================
  route('laporan', async (el, params) => {
    const month = params.get('month') || todayStr().slice(0, 7);
    const view = params.get('view') || 'ringkas';
    await loadBranches();
    const { rows } = await api(`/report?month=${month}${branchQ()}`);
    const setP = (o) => go('laporan', { month, view, ...o });
    const days = rows[0]?.days || [];
    const tot = rows.reduce((a, r) => { a.h += r.hadir_kerja; a.w += r.workdays; a.t += r.terlambat; a.a += r.alpa; a.c += r.late_deduction + r.absent_deduction + r.nodoc_deduction + r.half_deduction; return a; }, { h: 0, w: 0, t: 0, a: 0, c: 0 });

    el.innerHTML = `
      <div class="page-head">
        <div><h1>Laporan bulanan</h1><p>${esc(monthName(month))}${branchName() ? ` · ${esc(branchName())}` : ''}</p></div>
        <div class="actions">
          <button class="btn" id="prev">${ICON.left}</button>
          <input type="month" id="month" value="${month}">
          <button class="btn" id="next" ${month >= todayStr().slice(0, 7) ? 'disabled' : ''}>${ICON.right}</button>
          ${branchPicker()}<a class="btn btn-primary" href="/api/excel/export/rekap?month=${month}${branchQ()}">${ICON.down}Unduh Excel</a>
        </div>
      </div>
      <section class="stats">
        <div class="stat"><div class="stat-label">Tingkat kehadiran</div><div class="stat-value">${tot.w ? Math.round((tot.h / tot.w) * 100) : 0}<small>%</small></div></div>
        <div class="stat"><div class="stat-label">Keterlambatan</div><div class="stat-value">${tot.t}<small>kali</small></div></div>
        <div class="stat"><div class="stat-label">Tanpa keterangan</div><div class="stat-value">${tot.a}<small>kali</small></div></div>
        ${isHR() ? `<div class="stat"><div class="stat-label">Total potongan</div><div class="stat-value money">${rp(tot.c)}</div></div>`
          : `<div class="stat"><div class="stat-label">Izin, sakit & cuti</div><div class="stat-value">${rows.reduce((n, r) => n + r.izin + r.sakit + r.cuti + r.dinas, 0)}<small>hari</small></div></div>`}
      </section>
      <section class="card">
        <div class="toolbar">
          <div class="seg"><button data-view="ringkas" class="${view === 'ringkas' ? 'on' : ''}">Ringkasan</button><button data-view="kalender" class="${view === 'kalender' ? 'on' : ''}">Kalender</button></div>
          ${view === 'kalender' ? `<div class="legend" style="margin-left:auto"><span><i style="background:var(--ok)"></i>Tepat waktu</span><span><i style="background:var(--late)"></i>Terlambat</span>
            <span><i style="background:var(--leave-soft);outline:1px solid var(--leave)"></i>Izin/sakit/cuti</span><span><i style="background:var(--absent-soft);outline:1px solid var(--absent)"></i>Alpa</span></div>` : ''}
        </div>
        ${!rows.length ? '<div class="empty">Belum ada karyawan.</div>' : view === 'ringkas' ? `
        <div class="table-wrap"><table>
          <thead><tr><th>Karyawan</th><th class="num">Hari kerja</th><th class="num">Hadir</th><th class="num">WFH</th><th class="num">Terlambat</th>${isHR() ? '<th class="num">Potongan telat</th>' : ''}<th class="num">Izin</th><th class="num">Sakit</th><th class="num">Cuti</th><th class="num">Alpa</th>${isHR() ? '<th class="num">Potongan absen</th>' : ''}<th style="width:130px">Kehadiran</th></tr></thead>
          <tbody>${rows.map((r) => { const p = r.workdays ? Math.min(100, Math.round((r.hadir_kerja / r.workdays) * 100)) : 0; return `<tr>
            <td><div class="person"><span class="avatar">${esc(initials(r.name))}</span><div><b>${esc(r.name)}</b><span>${esc([r.department || '—', r.branch].filter(Boolean).join(' · '))}</span></div></div></td>
            <td class="num">${r.workdays}</td><td class="num">${r.hadir}</td><td class="num">${r.wfh || '—'}</td>
            <td class="num" style="${r.terlambat ? 'color:var(--late)' : ''}">${r.terlambat}${r.late_min ? ` <span class="muted small">(${r.late_min}m)</span>` : ''}</td>
            ${isHR() ? `<td class="num ${r.late_deduction ? 'neg' : 'muted'}">${r.late_deduction ? rp(r.late_deduction) : '—'}</td>` : ''}
            <td class="num">${r.izin + r.dinas}</td><td class="num">${r.sakit}</td><td class="num">${r.cuti}</td>
            <td class="num" style="${r.alpa ? 'color:var(--absent);font-weight:600' : ''}">${r.alpa}</td>
            ${isHR() ? `<td class="num ${r.absent_deduction + r.nodoc_deduction + r.half_deduction ? 'neg' : 'muted'}">${r.absent_deduction + r.nodoc_deduction + r.half_deduction ? rp(r.absent_deduction + r.nodoc_deduction + r.half_deduction) : '—'}</td>` : ''}
            <td><div style="display:flex;align-items:center;gap:8px"><div class="bar" style="flex:1;margin:0"><i style="width:${p}%;background:${p >= 90 ? 'var(--ok)' : p >= 75 ? 'var(--late)' : 'var(--absent)'}"></i></div><span class="small tabular" style="width:34px;text-align:right">${p}%</span></div></td>
          </tr>`; }).join('')}</tbody></table></div>` : `
        <div class="table-wrap"><table class="mgrid">
          <thead><tr><th>Karyawan</th>${days.map((d) => { const w = new Date(`${d.date}T00:00:00`).getDay(); return `<th class="d" style="${w === 0 ? 'color:var(--absent)' : ''}">${+d.date.slice(8)}</th>`; }).join('')}</tr></thead>
          <tbody>${rows.map((r) => `<tr><td><b style="font-weight:500">${esc(r.name)}</b></td>${r.days.map((d) => `
            <td class="d"><div class="cell c-${d.status}${d.wfh ? ' wfh' : ''}" title="${esc(shortDate(d.date))} · ${esc(STATUS[d.status])}${d.holiday ? ` (${esc(d.holiday)})` : ''}${d.wfh ? ' · WFH' : ''}${d.in ? ` · ${d.in}${d.out ? `–${d.out}` : ''}` : ''}">${{ izin: 'I', sakit: 'S', cuti: 'C', dinas: 'D', alpa: 'A' }[d.status] || (d.wfh && d.in ? 'W' : '')}</div></td>`).join('')}</tr>`).join('')}
          </tbody></table></div>`}
      </section>`;
    bindBranch(el);
    $('#prev', el).onclick = () => setP({ month: shiftMonth(month, -1) });
    $('#next', el).onclick = () => setP({ month: shiftMonth(month, 1) });
    $('#month', el).onchange = (e) => e.target.value && setP({ month: e.target.value });
    $$('[data-view]', el).forEach((b) => b.onclick = () => setP({ view: b.dataset.view }));
  });


  // =====================================================================
  // Mesin & cabang
  // =====================================================================
  const MODE_LABEL = { tcp: 'TCP/IP (server menarik data)', adms: 'Push / ADMS (mesin mengirim)' };
  function deviceState(m) {
    if (m.mode === 'adms') {
      if (!m.last_seen) return { cls: 'warn', text: 'Belum pernah mengirim data' };
      const age = (Date.now() - new Date(m.last_seen.replace(' ', 'T')).getTime()) / 60000;
      return age <= 30 ? { cls: 'ok', text: `Online · ${relTime(m.last_seen)}` } : { cls: 'err', text: `Terakhir terhubung ${relTime(m.last_seen)}` };
    }
    if (!m.lastSync) return { cls: '', text: 'Belum pernah ditarik' };
    return m.lastSync.ok ? { cls: 'ok', text: `Sinkron ${relTime(m.lastSync.at)}` } : { cls: 'err', text: 'Tidak terhubung' };
  }

  function deviceDialog(m, branches) {
    const v = m || { mode: 'tcp', port: 4370 };
    return modal({
      title: m?.id && m.approved ? `Ubah ${m.name}` : m?.id ? 'Setujui mesin baru' : 'Tambah mesin',
      desc: m?.id && !m.approved ? `SN ${m.serial} mencoba mengirim data${m.last_ip ? ` dari ${m.last_ip}` : ''}. Beri nama dan cabangnya.` : '',
      submit: m?.id && !m.approved ? 'Setujui' : 'Simpan',
      body: `
        <label class="field"><span>Nama mesin</span><input name="name" required maxlength="60" value="${esc(m?.approved === false ? '' : v.name || '')}" placeholder="mis. AF-201 Cabang Surabaya"></label>
        <label class="field"><span>Cabang</span><select name="branch_id"><option value="">— Tanpa cabang —</option>
          ${branches.map((b) => `<option value="${b.id}" ${b.id === v.branch_id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
          ${branches.length ? '' : '<span class="hint">Belum ada cabang. Tambahkan dulu di kartu Cabang.</span>'}</label>
        <div class="field"><span>Cara terhubung</span><div class="radio-cards">
          <label class="radio-card"><input type="radio" name="mode" value="tcp" ${v.mode === 'tcp' ? 'checked' : ''}><div><b>TCP/IP</b><span>Mesin satu jaringan (LAN) dengan server.</span></div></label>
          <label class="radio-card"><input type="radio" name="mode" value="adms" ${v.mode === 'adms' ? 'checked' : ''}><div><b>Push / ADMS</b><span>Mesin di cabang lain mengirim lewat internet.</span></div></label>
        </div></div>
        <div class="form-grid" data-for="tcp">
          <label class="field"><span>Alamat IP mesin</span><input name="ip" value="${esc(v.ip || '')}" placeholder="192.168.1.124" inputmode="decimal"></label>
          <label class="field"><span>Port</span><input name="port" value="${esc(v.port || 4370)}" inputmode="numeric"></label>
        </div>
        <label class="field"><span>Nomor seri (SN) <span class="hint" data-sn-hint></span></span><input name="serial" value="${esc(v.serial || '')}" maxlength="32" placeholder="Lihat label SN di belakang mesin" style="text-transform:uppercase"></label>`,
      onSubmit: async (val, form) => {
        const body = { ...val, approved: true };
        if (m?.id) await api(`/devices/${m.id}`, { method: 'PUT', body });
        else await api('/devices', { method: 'POST', body });
        toast(m?.id && !m.approved ? 'Mesin disetujui. Data akan masuk saat mesin mengirim berikutnya.' : 'Mesin disimpan.');
        return true;
      },
    }).then((ok) => { if (ok) { refreshPill(); render(); } });
  }
  // Sinkronkan tampilan field sesuai mode (dipanggil setelah modal tampil)
  function bindDeviceForm() {
    const form = $('#modal-body');
    const sync = () => {
      const mode = form.querySelector('input[name=mode]:checked')?.value || 'tcp';
      form.querySelectorAll('[data-for]').forEach((x) => x.hidden = x.dataset.for !== mode);
      form.querySelector('[data-sn-hint]').textContent = mode === 'adms' ? '(wajib)' : '(opsional)';
    };
    form.querySelectorAll('input[name=mode]').forEach((r) => r.onchange = sync); sync();
  }

  function branchDialog(b) {
    return modal({
      title: b ? `Ubah ${b.name}` : 'Tambah cabang',
      body: `<label class="field"><span>Nama cabang</span><input name="name" required maxlength="60" value="${esc(b?.name || '')}" placeholder="mis. Cabang Surabaya"></label>
        <label class="field"><span>Alamat <span class="hint">(opsional)</span></span><input name="address" maxlength="200" value="${esc(b?.address || '')}"></label>`,
      onSubmit: async (v) => {
        if (b) await api(`/branches/${b.id}`, { method: 'PUT', body: v }); else await api('/branches', { method: 'POST', body: v });
        toast('Cabang disimpan.'); return true;
      },
    }).then((ok) => { if (ok) { App.loadBranches(true); render(); } });
  }

  route('mesin', async (el) => {
    const [st, br, { rows: hist }] = await Promise.all([api('/device/status'), api('/branches'), api('/device/history')]);
    const demo = st.mode === 'demo';
    const devs = st.devices || [];
    const hasTcp = devs.some((m) => m.mode === 'tcp');
    const host = location.hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) ? 'domain publik server ini (mis. absen.namaperusahaan.com)' : location.hostname;
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Mesin & cabang</h1><p>${devs.length} mesin · ${br.rows.length} cabang${demo ? ' · mode demo aktif' : ''}</p></div>
        <div class="actions">
          ${devs.length ? `<button class="btn" id="test-all">${ICON.plug}Tes semua</button>` : ''}
          ${hasTcp || demo ? `<button class="btn" id="sync-all">${ICON.sync}Tarik semua</button>` : ''}
          <button class="btn btn-primary" id="add-dev">${ICON.plus}Tambah mesin</button>
        </div>
      </div>
      ${demo ? '<div class="notice-inline">Mode demo aktif: mesin tidak dihubungi. Matikan di <a href="#/pengaturan">Pengaturan</a> → Perusahaan & mesin.</div>' : ''}
      ${st.pending.length ? `<section class="card section-gap pending-card"><div class="card-head"><h2>Mesin baru menunggu persetujuan</h2></div>
        <div class="card-body stack" style="gap:10px">
          <p class="small muted" style="margin:0">Mesin ini sudah diarahkan ke server, tetapi datanya ditolak sampai Anda setujui. Setelah disetujui, mesin mengirim ulang semua scan yang tersimpan.</p>
          ${st.pending.map((m) => `<div class="device-row"><span class="device-thumb"></span>
            <div style="flex:1;min-width:0"><b>SN ${esc(m.serial)}</b><span>${m.last_ip ? `dari ${esc(m.last_ip)} · ` : ''}terakhir ${esc(relTime(m.last_seen))}</span></div>
            <button class="btn btn-sm btn-primary" data-approve="${m.id}">Setujui</button><button class="btn btn-sm btn-danger" data-del="${m.id}">Tolak</button></div>`).join('')}
        </div></section>` : ''}
      <div class="dev-grid section-gap">
        ${devs.length ? devs.map((m) => { const s = deviceState(m); return `
          <section class="card dev-card">
            <div class="dev-top"><span class="device-thumb"></span>
              <div style="flex:1;min-width:0"><h3>${esc(m.name)}</h3><span class="muted small">${esc(m.branch || 'Tanpa cabang')}</span></div>
              <span class="device-pill"><span class="dot ${s.cls}"></span>${esc(s.text)}</span></div>
            <dl class="kv">
              <dt>Cara terhubung</dt><dd>${MODE_LABEL[m.mode]}</dd>
              ${m.mode === 'tcp' ? `<dt>Alamat</dt><dd class="tabular">${esc(m.ip)} : ${esc(m.port)}</dd>` : ''}
              <dt>Nomor seri</dt><dd class="tabular">${esc(m.serial || '—')}</dd>
              ${m.info ? `<dt>Di mesin</dt><dd>${m.info.userCounts} pengguna · ${m.info.logCounts} log</dd>` : ''}
              <dt>Scan tersimpan</dt><dd>${m.logCount.toLocaleString('id-ID')}${m.lastScan ? ` <span class="muted small">· terakhir ${esc(m.lastScan.slice(0, 16))}</span>` : ''}</dd>
              ${m.mode === 'tcp' && m.lastSync ? `<dt>Tarik terakhir</dt><dd class="small">${esc(m.lastSync.message)}</dd>` : ''}
            </dl>
            <p class="small dev-msg" data-msg="${m.id}"></p>
            <div class="actions">
              <button class="btn btn-sm" data-test="${m.id}">${ICON.plug}Tes</button>
              ${m.mode === 'tcp' ? `<button class="btn btn-sm" data-sync="${m.id}">${ICON.sync}Tarik data</button>` : ''}
              <button class="btn btn-sm" data-edit="${m.id}" style="margin-left:auto">Ubah</button>
              <button class="btn btn-sm btn-danger" data-del="${m.id}">Hapus</button>
            </div>
          </section>`; }).join('') : '<section class="card empty">Belum ada mesin. Klik <b>Tambah mesin</b>.</section>'}
      </div>

      <div class="grid-2 grid-even section-gap">
        <section class="card"><div class="card-head"><h2>Cabang</h2><button class="btn btn-sm" id="add-branch">${ICON.plus}Tambah cabang</button></div>
          ${br.rows.length ? `<div class="table-wrap"><table><thead><tr><th>Cabang</th><th class="num">Karyawan</th><th class="num">Mesin</th><th></th></tr></thead>
            <tbody>${br.rows.map((b) => `<tr><td><b style="font-weight:500">${esc(b.name)}</b>${b.address ? `<div class="small muted">${esc(b.address)}</div>` : ''}</td>
              <td class="num">${b.employees}</td><td class="num">${b.devices}</td>
              <td class="num"><button class="btn btn-sm" data-ebranch="${b.id}">Ubah</button> <button class="btn btn-sm btn-danger" data-dbranch="${b.id}">Hapus</button></td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">Belum ada cabang.</div>'}
          <div class="card-body" style="border-top:1px solid var(--line)">
            <p class="small muted" style="margin:0 0 10px">${br.unassigned ? `<b>${br.unassigned} karyawan</b> belum punya cabang.` : 'Semua karyawan aktif sudah punya cabang.'} Cabang karyawan dipakai untuk filter di Ringkasan, Kehadiran, dan Laporan. Scan dari mesin mana pun tetap dihitung.</p>
            ${br.unassigned ? '<button class="btn btn-sm" id="auto-branch">Isi otomatis dari mesin tempat scan</button>' : ''}
          </div></section>

        <section class="card"><div class="card-head"><h2>Cara menghubungkan</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:18px">
            <div><h3 class="h3">Mesin satu jaringan dengan server: TCP/IP</h3><ol class="steps">
              <li>Di mesin: <b>M/OK</b> → <b>Komunikasi</b> → <b>Ethernet</b>, catat <b>Alamat IP</b> (sebaiknya IP tetap).</li>
              <li><b>Port</b> = <code>4370</code>, <b>Comm Key</b> = <code>0</code>.</li>
              <li>Klik <b>Tambah mesin</b>, pilih <b>TCP/IP</b>, isi IP-nya, lalu <b>Tes</b>.</li></ol></div>
            <div><h3 class="h3">Mesin di cabang lain: Push / ADMS</h3><ol class="steps">
              <li>Di mesin cabang: <b>Komunikasi</b> → <b>Pengaturan Server cloud</b>. Mode server <b>ADMS</b>.</li>
              <li>Alamat server: <code>${esc(host)}</code>${location.protocol === 'https:' || !/^\d/.test(location.hostname) ? ', port <code>443</code>, <b>HTTPS</b> aktif' : ''}.</li>
              <li>Mesin akan muncul di atas sebagai <b>menunggu persetujuan</b>. Klik <b>Setujui</b> dan pilih cabangnya.</li>
              <li>Catatan: satu mesin hanya bisa mengirim ke satu server cloud, jadi mesin itu berhenti mengirim ke BioCloud.</li></ol></div>
          </div></section>
      </div>

      <section class="card section-gap"><div class="card-head"><h2>Riwayat sinkron</h2></div>
        ${hist.length ? `<div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Mesin</th><th>Hasil</th><th class="num">Diterima</th><th class="num">Baru</th><th>Pesan</th></tr></thead>
          <tbody>${hist.map((x) => `<tr><td class="tabular muted">${esc(x.finished_at || x.started_at)}</td><td>${esc(x.device || '—')}</td>
            <td>${x.ok ? '<span class="badge b-hadir">Berhasil</span>' : '<span class="badge b-alpa">Gagal</span>'}</td>
            <td class="num">${x.fetched}</td><td class="num">${x.inserted}</td><td class="small muted" style="white-space:normal;min-width:180px">${esc(x.message)}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">Belum ada riwayat.</div>'}</section>`;

    const all = [...devs, ...st.pending];
    const byId = (id) => all.find((m) => m.id === +id);
    const openDev = (m) => { const p = deviceDialog(m, br.rows); bindDeviceForm(); return p; };
    $('#add-dev', el).onclick = () => openDev(null);
    $$('[data-edit]', el).forEach((b) => b.onclick = () => openDev(byId(b.dataset.edit)));
    $$('[data-approve]', el).forEach((b) => b.onclick = () => openDev(byId(b.dataset.approve)));
    $$('[data-del]', el).forEach((b) => b.onclick = async () => {
      const m = byId(b.dataset.del);
      const ok = await App.confirmBox(m.approved ? `Hapus ${m.name}?` : `Tolak mesin SN ${m.serial}?`,
        m.approved ? 'Scan yang sudah tersimpan tidak ikut terhapus. Mesin push yang masih mengirim akan muncul lagi sebagai mesin baru.' : 'Mesin ini akan muncul lagi bila terus mengirim data.', m.approved ? 'Hapus' : 'Tolak');
      if (!ok) return;
      await api(`/devices/${m.id}`, { method: 'DELETE' }); toast('Mesin dihapus.'); refreshPill(); render();
    });
    $$('[data-test]', el).forEach((b) => b.onclick = (e) => busy(e.currentTarget, async () => {
      const out = $(`[data-msg="${b.dataset.test}"]`, el);
      try { const r = await api('/device/test', { method: 'POST', body: { device_id: +b.dataset.test } }); out.style.color = r.ok ? 'var(--ok)' : 'var(--late)'; out.textContent = r.message; }
      catch (err) { out.style.color = 'var(--absent)'; out.textContent = err.message; }
      refreshPill();
    }));
    $$('[data-sync]', el).forEach((b) => b.onclick = (e) => busy(e.currentTarget, async () => {
      try { const r = await api('/device/sync', { method: 'POST', body: { device_id: +b.dataset.sync } }); toast(r.message, !r.ok); }
      catch (err) { toast(err.message, true); }
      refreshPill(); render();
    }));
    if ($('#test-all', el)) $('#test-all', el).onclick = (e) => busy(e.currentTarget, async () => {
      const r = await api('/device/test', { method: 'POST' });
      for (const x of r.results || []) { const out = $(`[data-msg="${x.id}"]`, el); if (out) { out.style.color = x.ok ? 'var(--ok)' : 'var(--late)'; out.textContent = x.message; } }
      if (!r.results) toast(r.message, !r.ok);
      refreshPill();
    });
    if ($('#sync-all', el)) $('#sync-all', el).onclick = (e) => syncButton(e.currentTarget, render);
    $('#add-branch', el).onclick = () => branchDialog(null);
    $$('[data-ebranch]', el).forEach((b) => b.onclick = () => branchDialog(br.rows.find((x) => x.id === +b.dataset.ebranch)));
    $$('[data-dbranch]', el).forEach((b) => b.onclick = async () => {
      const x = br.rows.find((r) => r.id === +b.dataset.dbranch);
      if (!await App.confirmBox(`Hapus cabang ${x.name}?`, `${x.employees} karyawan dan ${x.devices} mesin di cabang ini menjadi "tanpa cabang". Data absensi tidak terhapus.`)) return;
      await api(`/branches/${x.id}`, { method: 'DELETE' }); toast('Cabang dihapus.'); App.loadBranches(true); render();
    });
    if ($('#auto-branch', el)) $('#auto-branch', el).onclick = (e) => busy(e.currentTarget, async () => {
      const r = await api('/branches/auto-assign', { method: 'POST' });
      toast(r.assigned ? `${r.assigned} karyawan diberi cabang.` : 'Tidak ada yang bisa diisi: karyawan tersebut belum pernah scan di mesin yang punya cabang.');
      App.loadBranches(true); render();
    });
  });
})();
