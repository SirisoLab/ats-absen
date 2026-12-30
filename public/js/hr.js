/* HR: Karyawan (data lengkap), Persetujuan, Penggajian, Pengaturan & master */
(() => {
  'use strict';
  const { $, $$, esc, todayStr, longDate, medDate, monthName, shiftMonth, initials, rp, relTime, DAYS,
    REQ_TYPES, permitText, reqBadge, ICON, api, toast, busy, modal, confirmBox, readFile, route, render, go, isAdmin, isHR, refreshMe,
    loadBranches, branchOn, branchValue, branchQ, branchName, branchPicker, bindBranch } = App;
  const ROLE = { karyawan: 'Karyawan', atasan: 'Atasan', admin: 'Admin HRD', it: 'IT' };

  const avatar = (photoId, name, cls = '') => photoId
    ? `<img class="avatar ${cls}" src="/api/files/${photoId}" alt="">`
    : `<span class="avatar ${cls}">${esc(initials(name))}</span>`;
  App.avatar = avatar;

  // =====================================================================
  // Karyawan — daftar
  // =====================================================================
  route('karyawan', async (el) => {
    await loadBranches();
    const [{ rows: allRows }, { rows: unknown }, settings] = await Promise.all([api('/employees'), api('/employees-unknown-pins'), api('/settings')]);
    const bv = branchValue();
    const rows = !bv ? allRows : allRows.filter((r) => (bv === 'none' ? !r.branch_id : String(r.branch_id) === bv));
    const showBranch = branchOn();
    const active = rows.filter((r) => r.active).length;
    const hr = isHR();
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Karyawan</h1><p>${active} aktif${rows.length - active ? ` · ${rows.length - active} nonaktif` : ''}${branchName() ? ` · ${esc(branchName())}` : ''}</p></div>
        <div class="actions">
          ${branchPicker()}
          ${settings.device_mode !== 'demo' ? `<button class="btn" id="import">${ICON.down}Ambil dari mesin</button>` : ''}
          <a class="btn btn-primary" href="#/karyawan-edit">${ICON.plus}Tambah karyawan</a>
        </div>
      </div>
      ${unknown.length ? `<section class="card" style="margin-bottom:16px">
        <div class="card-head"><h2>ID di mesin yang belum terdaftar</h2><span class="muted small">Scan mereka tidak masuk rekap sampai didaftarkan</span></div>
        <ul class="feed">${unknown.slice(0, 6).map((u) => `<li><span class="avatar">${esc(u.pin)}</span>
          <div class="who"><b>ID ${esc(u.pin)}</b><span>${u.scans} scan · terakhir ${esc(relTime(u.last_scan))}</span></div>
          <a class="btn btn-sm" href="#/karyawan-edit?pin=${encodeURIComponent(u.pin)}">Daftarkan</a></li>`).join('')}</ul></section>` : ''}
      <section class="card">
        <div class="toolbar"><input type="search" id="q" placeholder="Cari nama, ID, ${hr ? 'NIK, ' : ''}departemen"></div>
        ${rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Nama</th><th>ID</th>${hr ? '<th>NIK</th>' : ''}<th>Departemen</th>${showBranch ? '<th>Cabang</th>' : ''}<th>Atasan</th><th>Akses</th>${hr ? '<th class="num">Gaji pokok</th>' : ''}<th>Status</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `<tr data-row="${esc([r.name, r.pin, r.nik, r.department, r.position, r.branch].join(' ').toLowerCase())}">
            <td><div class="person">${avatar(r.photo_id, r.name)}<div><b>${esc(r.name)}${r.field_work ? ' <span class="type-pill t-field">Lapangan</span>' : ''}</b><span>${esc(r.position || '—')}</span></div></div></td>
            <td class="tabular">${esc(r.pin)}</td>
            ${hr ? `<td class="tabular muted">${esc(r.nik || '—')}</td>` : ''}
            <td>${esc(r.department || '—')}</td>
            ${showBranch ? `<td>${esc(r.branch || '—')}</td>` : ''}
            <td class="muted">${esc(r.supervisor_name || '—')}</td>
            <td>${ROLE[r.role] || r.role}${r.has_password ? '' : ' <span class="muted small">· belum ada akun</span>'}</td>
            ${hr ? `<td class="num">${r.salary_basic ? rp(r.salary_basic) : '<span class="muted">—</span>'}</td>` : ''}
            <td>${r.active ? '<span class="badge b-hadir">Aktif</span>' : '<span class="badge b-belum">Nonaktif</span>'}</td>
            <td class="num"><a class="btn btn-sm" href="#/karyawan-edit?id=${r.id}">Ubah</a></td>
          </tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">Belum ada karyawan.<br><span class="small">Tambahkan manual, atau ambil daftar pengguna dari mesin.</span></div>'}
      </section>`;
    if ($('#import', el)) $('#import', el).onclick = (e) => busy(e.currentTarget, async () => {
      const r = await api('/employees/import-device', { method: 'POST' });
      toast(`${r.found} pengguna ditemukan di mesin, ${r.added} karyawan baru ditambahkan.`); render();
    });
    bindBranch(el);
    const qi = $('#q', el);
    qi.oninput = () => { const v = qi.value.toLowerCase(); $$('[data-row]', el).forEach((tr) => tr.hidden = !tr.dataset.row.includes(v)); };
  });

  // =====================================================================
  // Karyawan — formulir lengkap
  // =====================================================================
  route('karyawan-edit', async (el, params) => {
    const id = params.get('id');
    const [{ rows: shifts }, { rows: all }, { rows: branches }, data] = await Promise.all([
      api('/shifts'), api('/employees'), api('/branches'), id ? api(`/employees/${id}`) : Promise.resolve({ employee: { pin: params.get('pin') || '', active: 1, role: 'karyawan', employment_status: 'tetap' } }),
    ]);
    const e = data.employee;
    const hr = isHR(); // IT: tanpa data pribadi, dokumen KTP, rekening, BPJS, dan gaji
    const lockedAdmin = !hr && e.role === 'admin';
    const sel = (v, opts) => opts.map(([k, l]) => `<option value="${esc(k)}" ${String(v ?? '') === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const inp = (name, label, opt = {}) => `<label class="field ${opt.full ? 'full' : ''}"><span>${label}${opt.hint ? ` <span class="hint">${opt.hint}</span>` : ''}</span>
      <input name="${name}" value="${esc(e[name] ?? '')}" ${opt.type ? `type="${opt.type}"` : ''} ${opt.req ? 'required' : ''} ${opt.attrs || ''}></label>`;
    const money = (name, label) => `<label class="field"><span>${label}</span><div class="money-input"><i>Rp</i><input name="${name}" inputmode="numeric" value="${e[name] ? Number(e[name]).toLocaleString('id-ID') : ''}" placeholder="0" data-money></div></label>`;
    const docBox = (field, label, hint) => `
      <div class="doc-box" data-doc="${field}">
        <div class="doc-preview">${e[`${field}_id`] ? `<img src="/api/files/${e[`${field}_id`]}" alt="">` : `<span>${ICON.camera}</span>`}</div>
        <div><b>${label}</b><span class="small muted">${hint}</span>
          <div class="actions" style="margin-top:8px"><label class="btn btn-sm">Pilih foto<input type="file" accept="image/*" hidden data-file="${field}"></label>
          ${e[`${field}_id`] ? `<a class="btn btn-sm" href="/api/files/${e[`${field}_id`]}" target="_blank">Lihat</a><button type="button" class="btn btn-sm btn-danger" data-remove="${field}">Hapus</button>` : ''}</div></div>
      </div>`;

    el.innerHTML = `
      <div class="page-head">
        <div><a class="back-link" href="#/karyawan">${ICON.left}Karyawan</a><h1>${id ? esc(e.name) : 'Karyawan baru'}</h1><p>${id ? `ID ${esc(e.pin)} · ${esc(e.position || '')}` : 'Lengkapi data pribadi, kepegawaian, akun, dan gaji.'}</p></div>
        <div class="actions">${lockedAdmin ? '' : `${id ? `<button class="btn btn-danger" id="del">${ICON.trash}Hapus</button>` : ''}<button class="btn btn-primary" id="save-top">Simpan</button>`}</div>
      </div>
      ${!hr ? `<div class="notice-inline">${lockedAdmin ? 'Akun admin HRD hanya bisa diubah oleh admin HRD.' : 'Akses IT: data pribadi (NIK, KTP, alamat, HP), rekening, BPJS/NPWP, dan gaji tidak ditampilkan dan tidak ikut berubah saat disimpan.'}</div>` : ''}
      <form id="emp" class="emp-form">
        ${!hr ? `<section class="card"><div class="card-head"><h2>Identitas</h2></div><div class="card-body form-grid g3">
          ${inp('name', 'Nama lengkap', { req: true })}
          ${inp('email', 'Email', { type: 'email' })}
          <span></span>
          <div class="doc-grid" style="grid-column:1/-1">${docBox('photo', 'Foto profil', 'Foto wajah jelas, latar polos.')}</div>
        </div></section>` : `
        <section class="card"><div class="card-head"><h2>Data pribadi</h2></div><div class="card-body form-grid g3">
          ${inp('name', 'Nama lengkap', { req: true, full: true })}
          ${inp('nik', 'NIK KTP', { hint: '16 digit', attrs: 'inputmode="numeric" maxlength="16" pattern="\\d{16}"' })}
          ${inp('birth_place', 'Tempat lahir')}
          ${inp('birth_date', 'Tanggal lahir', { type: 'date' })}
          <label class="field"><span>Jenis kelamin</span><select name="gender">${sel(e.gender, [['', '—'], ['L', 'Laki-laki'], ['P', 'Perempuan']])}</select></label>
          <label class="field"><span>Agama</span><select name="religion">${sel(e.religion, [['', '—'], ...['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu'].map((x) => [x, x])])}</select></label>
          <label class="field"><span>Status pernikahan</span><select name="marital_status">${sel(e.marital_status, [['', '—'], ['lajang', 'Belum menikah'], ['menikah', 'Menikah'], ['cerai', 'Cerai']])}</select></label>
          <label class="field full"><span>Alamat sesuai KTP</span><textarea name="address" rows="2">${esc(e.address || '')}</textarea></label>
          ${inp('phone', 'No. HP / WhatsApp', { type: 'tel' })}
          ${inp('email', 'Email', { type: 'email' })}
          <span></span>
          ${inp('emergency_name', 'Kontak darurat (nama)')}
          ${inp('emergency_phone', 'Kontak darurat (HP)', { type: 'tel' })}
        </div></section>

        <section class="card"><div class="card-head"><h2>Dokumen</h2><span class="muted small">Hanya admin HRD & karyawan ybs. yang bisa melihat</span></div>
          <div class="card-body doc-grid">
            ${docBox('photo', 'Foto profil', 'Foto wajah jelas, latar polos.')}
            ${docBox('ktp', 'Foto KTP', 'Seluruh kartu terlihat & terbaca.')}
          </div></section>`}

        <section class="card"><div class="card-head"><h2>Kepegawaian</h2></div><div class="card-body form-grid g3">
          ${inp('pin', 'ID karyawan / ID mesin', { req: true, hint: 'sama dengan No. ID di AF-201' })}
          ${inp('department', 'Departemen', { attrs: 'list="depts"' })}
          ${inp('position', 'Jabatan')}
          ${inp('join_date', 'Tanggal masuk', { type: 'date' })}
          <label class="field"><span>Status kerja</span><select name="employment_status">${sel(e.employment_status, [['tetap', 'Tetap'], ['kontrak', 'Kontrak'], ['magang', 'Magang'], ['harian', 'Harian lepas']])}</select></label>
          <label class="field"><span>Cabang</span><select name="branch_id">${sel(e.branch_id, [['', '— Tanpa cabang —'], ...branches.map((b) => [b.id, b.name])])}</select></label>
          <label class="field"><span>Jadwal kerja</span><select name="shift_id">${sel(e.shift_id || shifts[0]?.id, shifts.map((s) => [s.id, s.name]))}</select></label>
          <label class="field"><span>Atasan langsung <span class="hint">menyetujui izin/WFH</span></span>
            <select name="supervisor_id">${sel(e.supervisor_id, [['', '— Tidak ada (disetujui HRD) —'], ...all.filter((x) => x.id !== e.id && x.active).map((x) => [x.id, `${x.name}${x.position ? ` · ${x.position}` : ''}`])])}</select></label>
          ${hr ? `${inp('npwp', 'NPWP')}
          ${inp('bpjs_kes', 'No. BPJS Kesehatan')}
          ${inp('bpjs_tk', 'No. BPJS Ketenagakerjaan')}` : ''}
          <label class="field full check-row"><input type="checkbox" name="field_work" ${e.field_work ? 'checked' : ''}> Karyawan lapangan / sales outdoor <span class="muted small">— boleh absen online dengan swafoto + GPS setiap hari kerja, tanpa pengajuan WFH</span></label>
          <label class="field full check-row"><input type="checkbox" name="active" ${e.active ? 'checked' : ''}> Karyawan aktif</label>
          <datalist id="depts">${[...new Set(all.map((r) => r.department).filter(Boolean))].map((d) => `<option value="${esc(d)}">`).join('')}</datalist>
        </div></section>

        <section class="card"><div class="card-head"><h2>Akun aplikasi</h2></div><div class="card-body form-grid g3">
          <label class="field"><span>Hak akses</span><select name="role">${sel(e.role, [['karyawan', 'Karyawan'], ['atasan', 'Atasan (bisa menyetujui bawahan)'],
            ...(hr || lockedAdmin ? [['admin', 'Admin HRD (akses penuh)']] : []), ['it', 'IT (semua menu, tanpa data pribadi & gaji)']])}</select></label>
          <label class="field"><span>${e.has_password ? 'Ganti kata sandi' : 'Kata sandi awal'} <span class="hint">min. 8 karakter${e.has_password ? ', kosongkan jika tidak diganti' : ''}</span></span>
            <input name="password" type="text" autocomplete="new-password" minlength="8" placeholder="${e.has_password ? '••••••••' : 'Buat kata sandi'}"></label>
          <div class="field"><span>Masuk dengan</span><p class="small muted" style="margin:6px 0 0">ID karyawan, NIK, atau email + kata sandi. ${e.has_password ? '<span class="badge b-hadir">Akun aktif</span>' : '<span class="badge b-belum">Belum ada akun</span>'}</p></div>
        </div></section>

        ${hr ? `<section class="card"><div class="card-head"><h2>Gaji & tunjangan bulanan</h2><span class="muted small">Bonus, lembur & potongan lain diisi per bulan di menu Penggajian</span></div>
          <div class="card-body form-grid g3">
            ${money('salary_basic', 'Gaji pokok')}
            ${money('allow_position', 'Tunjangan jabatan')}
            ${money('allow_transport', 'Tunjangan transport')}
            ${money('allow_meal', 'Tunjangan makan')}
            ${money('allow_other', 'Tunjangan lain')}
            <div class="field"><span>Total tetap / bulan</span><b class="total-fixed" id="fixed-total">Rp0</b></div>
          </div></section>

        <section class="card"><div class="card-head"><h2>Rekening gaji</h2></div><div class="card-body form-grid g3">
          ${inp('bank_name', 'Bank', { attrs: 'list="banks"' })}
          ${inp('bank_account', 'No. rekening', { attrs: 'inputmode="numeric"' })}
          ${inp('bank_holder', 'Atas nama')}
          <label class="field full"><span>Catatan HRD</span><textarea name="notes" rows="2">${esc(e.notes || '')}</textarea></label>
          <datalist id="banks">${['BCA', 'BRI', 'BNI', 'Mandiri', 'BSI', 'CIMB Niaga', 'Permata', 'Danamon', 'BTN'].map((b) => `<option value="${b}">`).join('')}</datalist>
        </div></section>` : ''}

        ${lockedAdmin ? '' : '<div class="form-actions"><a class="btn" href="#/karyawan">Batal</a><button class="btn btn-primary" type="submit">Simpan data karyawan</button></div>'}
      </form>`;

    const form = $('#emp', el);
    const uploads = {};
    const calc = () => {
      const out = $('#fixed-total', el);
      if (!out) return;
      const t = $$('[data-money]', form).reduce((n, i) => n + (Number(i.value.replace(/\D/g, '')) || 0), 0);
      out.textContent = rp(t);
    };
    $$('[data-money]', form).forEach((i) => i.addEventListener('input', () => {
      const n = i.value.replace(/\D/g, ''); i.value = n ? Number(n).toLocaleString('id-ID') : ''; calc();
    }));
    calc();
    $$('[data-file]', form).forEach((inpEl) => inpEl.onchange = async () => {
      const f = inpEl.files[0]; if (!f) return;
      try {
        const data = await readFile(f, { maxDim: inpEl.dataset.file === 'ktp' ? 1800 : 900 });
        uploads[`${inpEl.dataset.file}_data`] = data;
        delete uploads[`${inpEl.dataset.file}_remove`];
        $(`[data-doc="${inpEl.dataset.file}"] .doc-preview`, form).innerHTML = `<img src="${data}" alt="">`;
      } catch (err) { toast(err.message, true); }
    });
    $$('[data-remove]', form).forEach((b) => b.onclick = () => {
      uploads[`${b.dataset.remove}_remove`] = true; delete uploads[`${b.dataset.remove}_data`];
      $(`[data-doc="${b.dataset.remove}"] .doc-preview`, form).innerHTML = `<span>${ICON.camera}</span>`; b.remove();
    });

    const save = async () => {
      if (!form.reportValidity()) return;
      const v = Object.fromEntries(new FormData(form));
      v.active = form.active.checked;
      v.field_work = form.field_work.checked;
      $$('[data-money]', form).forEach((i) => { v[i.name] = i.value.replace(/\D/g, ''); });
      Object.assign(v, uploads);
      try {
        const r = await api(id ? `/employees/${id}` : '/employees', { method: id ? 'PUT' : 'POST', body: v });
        toast('Data karyawan disimpan.');
        if (!id) go('karyawan-edit', { id: r.id }); else render();
      } catch (err) { toast(err.message, true); }
    };
    form.onsubmit = (ev) => { ev.preventDefault(); save(); };
    if ($('#save-top', el)) $('#save-top', el).onclick = (ev) => busy(ev.currentTarget, save);
    if ($('#del', el)) $('#del', el).onclick = async () => {
      if (!await confirmBox('Hapus karyawan?', `${e.name}, dokumen, pengajuan, dan data gajinya akan dihapus permanen. Log scan mesin tetap tersimpan. Untuk karyawan yang keluar, sebaiknya cukup nonaktifkan.`)) return;
      await api(`/employees/${id}`, { method: 'DELETE' }); toast('Karyawan dihapus.'); go('karyawan');
    };
  });

  // =====================================================================
  // Persetujuan (admin & atasan)
  // =====================================================================
  route('persetujuan', async (el, params) => {
    const tab = params.get('tab') || 'pending';
    const { rows } = await api(`/approvals?status=${tab === 'pending' ? 'pending' : 'history'}`);
    const days = (r) => Math.round((new Date(r.date_to) - new Date(r.date_from)) / 86400000) + 1;
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Persetujuan</h1><p>${isAdmin() ? 'Semua pengajuan karyawan' : 'Pengajuan dari tim Anda'}</p></div>
        <div class="seg"><button data-tab="pending" class="${tab === 'pending' ? 'on' : ''}">Menunggu</button><button data-tab="history" class="${tab !== 'pending' ? 'on' : ''}">Riwayat</button></div>
      </div>
      ${rows.length ? `<div class="req-list">${rows.map((r) => `
        <article class="card req-card">
          <div class="req-main">
            ${avatar(r.photo_id, r.name)}
            <div class="req-info">
              <div class="req-title"><b>${esc(r.name)}</b><span class="type-pill t-${r.type}">${REQ_TYPES[r.type]}</span>${tab !== 'pending' ? reqBadge(r.status) : ''}</div>
              <span class="small muted">${esc(r.department || '—')} · diajukan ${esc(relTime(r.created_at))}</span>
              <div class="req-dates">${r.date_from === r.date_to ? esc(longDate(r.date_from)) : `${esc(medDate(r.date_from))} – ${esc(medDate(r.date_to))} <span class="muted">(${days(r)} hari)</span>`}${permitText(r) ? ` · <b>${esc(permitText(r))}</b>` : ''}</div>
              <p class="req-reason">${esc(r.reason)}</p>
              ${r.attachment_id ? `<a class="btn btn-sm" href="/api/files/${r.attachment_id}" target="_blank">${ICON.doc}Lihat lampiran</a>` : ['sakit', 'izin'].includes(r.type) ? '<span class="small warn-text">Tanpa surat — akan dikenai potongan harian</span>' : ''}
              ${r.decision_note || r.approver_name ? `<p class="small muted" style="margin:8px 0 0">${r.approver_name ? `${esc(REQ_TYPES[r.type])} ${r.status === 'approved' ? 'disetujui' : r.status === 'rejected' ? 'ditolak' : 'dibatalkan'} oleh ${esc(r.approver_name)}` : ''}${r.decision_note ? ` — “${esc(r.decision_note)}”` : ''}</p>` : ''}
            </div>
          </div>
          ${tab === 'pending' ? `<div class="req-actions"><button class="btn btn-danger" data-reject="${r.id}">${ICON.x}Tolak</button><button class="btn btn-primary" data-approve="${r.id}">${ICON.tick}Setujui</button></div>` : ''}
        </article>`).join('')}</div>`
      : `<div class="card empty">${tab === 'pending' ? 'Tidak ada pengajuan yang menunggu.' : 'Belum ada riwayat.'}</div>`}`;
    $$('[data-tab]', el).forEach((b) => b.onclick = () => go('persetujuan', { tab: b.dataset.tab === 'pending' ? '' : 'history' }));
    $$('[data-approve]', el).forEach((b) => b.onclick = () => busy(b, async () => {
      await api(`/approvals/${b.dataset.approve}/decide`, { method: 'POST', body: { action: 'approve' } });
      toast('Pengajuan disetujui.'); await refreshMe(); render();
    }));
    $$('[data-reject]', el).forEach((b) => b.onclick = async () => {
      const ok = await modal({ title: 'Tolak pengajuan', submit: 'Tolak', danger: true,
        body: '<label class="field"><span>Alasan penolakan</span><textarea name="note" rows="3" required maxlength="300" placeholder="mis. Jadwal tim sedang padat, mohon pilih tanggal lain."></textarea></label>',
        onSubmit: (v) => api(`/approvals/${b.dataset.reject}/decide`, { method: 'POST', body: { action: 'reject', note: v.note } }) });
      if (ok) { toast('Pengajuan ditolak.'); await refreshMe(); render(); }
    });
  }, ['approver']);

  // =====================================================================
  // Penggajian
  // =====================================================================
  function slipHtml(r, month, company) {
    const line = (x, del) => `<tr><td>${esc(x.label)}</td><td class="num">${rp(x.amount)}</td>${del && x.id ? `<td class="num no-print"><button type="button" class="link" data-deladj="${x.id}">hapus</button></td>` : del ? '<td class="no-print"></td>' : ''}</tr>`;
    const a = r.attendance;
    return `
      <div class="slip">
        <div class="slip-head"><div class="slip-brand"><img src="/icons/logo.svg" alt=""><div><b>${esc(company)}</b><span>Slip gaji · ${esc(monthName(month))}</span></div></div><span class="slip-net-label">Gaji bersih<b>${rp(r.net)}</b></span></div>
        <dl class="kv slip-kv"><dt>Nama</dt><dd>${esc(r.name)}</dd><dt>ID / NIK</dt><dd>${esc(r.pin)}${r.nik ? ` / ${esc(r.nik)}` : ''}</dd>
          <dt>Jabatan</dt><dd>${esc(r.position || '—')} · ${esc(r.department || '—')}</dd><dt>Rekening</dt><dd>${esc(r.bank || '—')}</dd>
          <dt>Kehadiran</dt><dd>${a.hadir}/${a.workdays} hari${a.wfh ? ` (WFH ${a.wfh})` : ''} · telat ${a.terlambat}× · alpa ${a.alpa} · izin ${a.izin}${a.izin_telat ? ` · izin telat ${a.izin_telat}×` : ''}${a.setengah ? ` · setengah hari ${a.setengah}×` : ''} · sakit ${a.sakit} · cuti ${a.cuti}</dd></dl>
        <div class="slip-cols">
          <table><thead><tr><th>Pendapatan</th><th class="num">Jumlah</th>${App.slipEditable ? '<th class="no-print"></th>' : ''}</tr></thead>
            <tbody>${r.earnings.map((x) => line(x, App.slipEditable)).join('') || '<tr><td class="muted">—</td><td></td></tr>'}</tbody>
            <tfoot><tr><td>Total pendapatan</td><td class="num">${rp(r.gross)}</td>${App.slipEditable ? '<td class="no-print"></td>' : ''}</tr></tfoot></table>
          <table><thead><tr><th>Potongan</th><th class="num">Jumlah</th>${App.slipEditable ? '<th class="no-print"></th>' : ''}</tr></thead>
            <tbody>${r.deductions.map((x) => line(x, App.slipEditable)).join('') || '<tr><td class="muted">Tidak ada potongan</td><td></td></tr>'}</tbody>
            <tfoot><tr><td>Total potongan</td><td class="num">${rp(r.deductions_total)}</td>${App.slipEditable ? '<td class="no-print"></td>' : ''}</tr></tfoot></table>
        </div>
      </div>`;
  }
  App.slipHtml = slipHtml;
  App.printSlip = (html) => {
    let area = $('#print-area');
    if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.append(area); }
    area.innerHTML = html;
    window.print();
  };

  route('penggajian', async (el, params) => {
    const month = params.get('month') || todayStr().slice(0, 7);
    const { rows, company } = await api(`/payroll?month=${month}`);
    const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Penggajian</h1><p>${esc(monthName(month))}${month === todayStr().slice(0, 7) ? ' · berjalan, angka bisa berubah sampai akhir bulan' : ''}</p></div>
        <div class="actions">
          <button class="btn" id="prev">${ICON.left}</button><input type="month" id="month" value="${month}"><button class="btn" id="next">${ICON.right}</button>
          <a class="btn btn-primary" href="/api/excel/export/gaji?month=${month}">${ICON.down}Unduh Excel</a>
        </div>
      </div>
      <section class="stats">
        <div class="stat"><div class="stat-label">Total gaji bersih</div><div class="stat-value money">${rp(sum('net'))}</div></div>
        <div class="stat"><div class="stat-label">Bonus & lembur</div><div class="stat-value money">${rp(sum('bonus'))}</div></div>
        <div class="stat"><div class="stat-label">Potongan telat</div><div class="stat-value money">${rp(sum('late_deduction'))}</div></div>
        <div class="stat"><div class="stat-label">Potongan tidak masuk</div><div class="stat-value money">${rp(sum('absent_deduction'))}</div></div>
      </section>
      <section class="card">
        <div class="toolbar"><input type="search" id="q" placeholder="Cari karyawan"><span class="small muted" style="margin-left:auto">Klik baris untuk rincian, tambah bonus/potongan, dan cetak slip</span></div>
        ${rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Karyawan</th><th class="num">Gaji pokok</th><th class="num">Tunjangan</th><th class="num">Bonus/lembur</th><th class="num">Pot. telat</th><th class="num">Pot. absen</th><th class="num">Pot. lain</th><th class="num">Gaji bersih</th></tr></thead>
          <tbody>${rows.map((r, i) => `<tr class="clickable" data-i="${i}" data-row="${esc((r.name + ' ' + r.pin + ' ' + r.department).toLowerCase())}">
            <td><div class="person"><span class="avatar">${esc(initials(r.name))}</span><div><b>${esc(r.name)}</b><span>${esc(r.position || r.department || '—')}</span></div></div></td>
            <td class="num">${rp(r.basic)}</td><td class="num">${rp(r.allowances)}</td>
            <td class="num ${r.bonus ? 'pos' : 'muted'}">${r.bonus ? `+${rp(r.bonus)}` : '—'}</td>
            <td class="num ${r.late_deduction ? 'neg' : 'muted'}">${r.late_deduction ? `−${rp(r.late_deduction)}` : '—'}</td>
            <td class="num ${r.absent_deduction ? 'neg' : 'muted'}">${r.absent_deduction ? `−${rp(r.absent_deduction)}` : '—'}</td>
            <td class="num ${r.other_deduction ? 'neg' : 'muted'}">${r.other_deduction ? `−${rp(r.other_deduction)}` : '—'}</td>
            <td class="num"><b>${rp(r.net)}</b></td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total ${rows.length} karyawan</td><td class="num">${rp(sum('basic'))}</td><td class="num">${rp(sum('allowances'))}</td><td class="num">${rp(sum('bonus'))}</td>
            <td class="num">${rp(sum('late_deduction'))}</td><td class="num">${rp(sum('absent_deduction'))}</td><td class="num">${rp(sum('other_deduction'))}</td><td class="num"><b>${rp(sum('net'))}</b></td></tr></tfoot>
          </table></div>` : '<div class="empty">Belum ada karyawan aktif.</div>'}
      </section>`;
    const setP = (o) => go('penggajian', { month, ...o });
    $('#prev', el).onclick = () => setP({ month: shiftMonth(month, -1) });
    $('#next', el).onclick = () => setP({ month: shiftMonth(month, 1) });
    $('#month', el).onchange = (e) => e.target.value && setP({ month: e.target.value });
    const qi = $('#q', el);
    qi.oninput = () => { const v = qi.value.toLowerCase(); $$('[data-row]', el).forEach((tr) => tr.hidden = !tr.dataset.row.includes(v)); };

    const openSlip = (r) => {
      App.slipEditable = true;
      modal({ title: r.name, desc: `Rincian gaji ${monthName(month)}`, wide: true, noFoot: true,
        body: `${slipHtml(r, month, company)}
          <div class="adj-form">
            <select name="kind"><option value="bonus">+ Bonus</option><option value="lembur">+ Lembur</option><option value="tunjangan">+ Tunjangan tambahan</option><option value="potongan">− Potongan</option><option value="kasbon">− Kasbon</option></select>
            <input name="label" placeholder="Keterangan, mis. Bonus target Q4" maxlength="80">
            <div class="money-input"><i>Rp</i><input name="amount" inputmode="numeric" placeholder="0" data-money></div>
            <button type="button" class="btn btn-primary" id="adj-add">${ICON.plus}Tambah</button>
          </div>
          <div class="actions" style="justify-content:flex-end"><button type="button" class="btn" id="slip-print">${ICON.print}Cetak slip</button></div>` });
      App.slipEditable = false;
      const dlg = $('#modal');
      const amt = $('[data-money]', dlg);
      amt.oninput = () => { const n = amt.value.replace(/\D/g, ''); amt.value = n ? Number(n).toLocaleString('id-ID') : ''; };
      const reload = async () => { const fresh = (await api(`/payroll?month=${month}`)).rows.find((x) => x.employee_id === r.employee_id); dlg.close(); render(); if (fresh) setTimeout(() => openSlip(fresh), 50); };
      $('#adj-add', dlg).onclick = (e) => busy(e.currentTarget, async () => {
        await api('/payroll/adjustments', { method: 'POST', body: { employee_id: r.employee_id, month,
          kind: $('[name=kind]', dlg).value, label: $('[name=label]', dlg).value, amount: amt.value.replace(/\D/g, '') } });
        toast('Ditambahkan.'); await reload();
      });
      $$('[data-deladj]', dlg).forEach((b) => b.onclick = async () => { await api(`/payroll/adjustments/${b.dataset.deladj}`, { method: 'DELETE' }); toast('Dihapus.'); await reload(); });
      $('#slip-print', dlg).onclick = () => App.printSlip(slipHtml(r, month, company));
    };
    $$('tr[data-i]', el).forEach((tr) => tr.onclick = () => openSlip(rows[+tr.dataset.i]));
  }, ['hr']);

  // =====================================================================
  // Pengaturan & master
  // =====================================================================
  const dayOrder = [1, 2, 3, 4, 5, 6, 0];
  function shiftSummary(sh) {
    const groups = [];
    for (const dow of dayOrder) {
      const d = sh.days.find((x) => x.dow === dow);
      const key = d ? `${d.start}–${d.end}` : null;
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.to = dow; else groups.push({ key, from: dow, to: dow });
    }
    return groups.filter((g) => g.key).map((g) => `${DAYS[g.from].slice(0, 3)}${g.from !== g.to ? `–${DAYS[g.to].slice(0, 3)}` : ''} ${g.key}`).join(' · ');
  }

  route('pengaturan', async (el) => {
    const [s, { rows: shifts }, { rows: rules }, { rows: emps }] = await Promise.all([api('/settings'), api('/shifts'), api('/late-rules'), api('/employees')]);
    const fieldStaff = emps.filter((e) => e.field_work && e.active);
    const superAdmin = App.state.me.user.superAdmin;
    el.innerHTML = `
      <div class="page-head"><div><h1>Pengaturan</h1><p>Jadwal kerja, master potongan, absen online, dan koneksi mesin</p></div></div>

      <section class="card section-gap">
        <div class="card-head"><h2>Jadwal kerja</h2><button class="btn btn-sm" id="add-shift">${ICON.plus}Tambah jadwal</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Nama</th><th>Hari & jam kerja</th><th>Mulai dihitung telat</th><th></th></tr></thead>
          <tbody>${shifts.map((sh) => `<tr><td><b style="font-weight:500">${esc(sh.name)}</b></td><td>${esc(shiftSummary(sh))}</td>
            <td>${sh.late_tolerance ? `Lewat ${sh.late_tolerance} menit` : 'Langsung'}</td>
            <td class="num"><button class="btn btn-sm" data-shift="${sh.id}">Ubah</button> ${shifts.length > 1 ? `<button class="btn btn-sm btn-danger" data-delshift="${sh.id}">Hapus</button>` : ''}</td></tr>`).join('')}</tbody>
        </table></div>
      </section>

      <div class="grid-2 grid-even section-gap">
        <section class="card">
          <div class="card-head"><h2>Master potongan telat</h2></div>
          <div class="card-body">
            <p class="small muted" style="margin:0 0 12px">Menit dihitung dari jam masuk jadwal. Contoh: masuk 08:00, datang 08:05 = telat 5 menit.</p>
            <div id="rules">${rules.map((r) => ruleRow(r)).join('')}</div>
            <div class="actions" style="margin-top:12px"><button type="button" class="btn btn-sm" id="add-rule">${ICON.plus}Tambah aturan</button><button type="button" class="btn btn-primary btn-sm" id="save-rules" style="margin-left:auto">Simpan aturan</button></div>
            <p class="small muted" id="rule-preview" style="margin:12px 0 0"></p>
          </div>
        </section>

        <form class="card" id="f-deduct">
          <div class="card-head"><h2>Master potongan tidak masuk</h2></div>
          <div class="card-body stack" style="gap:12px">
            <label class="field"><span>Tidak masuk tanpa keterangan (alpa) <span class="hint">per hari</span></span>
              <div class="money-input"><i>Rp</i><input name="deduct_absent_per_day" inputmode="numeric" data-money value="${Number(s.deduct_absent_per_day) ? Number(s.deduct_absent_per_day).toLocaleString('id-ID') : ''}" placeholder="Belum diisi"></div></label>
            <label class="field"><span>Izin / sakit tanpa surat dokter atau surat lain <span class="hint">per hari</span></span>
              <div class="money-input"><i>Rp</i><input name="deduct_nodoc_per_day" inputmode="numeric" data-money value="${Number(s.deduct_nodoc_per_day) ? Number(s.deduct_nodoc_per_day).toLocaleString('id-ID') : ''}" placeholder="Belum diisi"></div></label>
            <p class="small muted" style="margin:0">Izin/sakit <b>dengan</b> surat, cuti, dan dinas luar tidak dipotong.</p>
            <label class="field"><span>Izin setengah hari yang disetujui <span class="hint">per kali</span></span>
              <div class="money-input"><i>Rp</i><input name="deduct_half_day" inputmode="numeric" data-money value="${Number(s.deduct_half_day) ? Number(s.deduct_half_day).toLocaleString('id-ID') : ''}" placeholder="Tidak dipotong"></div></label>
            <label class="check-row"><input type="checkbox" name="late_permit_free" ${s.late_permit_free !== '0' ? 'checked' : ''}> Izin telat yang disetujui bebas potongan telat</label>
            <p class="small muted" style="margin:-4px 0 0">Bebas sampai jam yang diizinkan. Lewat dari jam itu, telatnya dihitung dari jam izin.</p>
            <div><button class="btn btn-primary btn-sm">Simpan potongan</button></div>
          </div>
        </form>
      </div>

      <form class="card section-gap" id="f-break">
        <div class="card-head"><h2>Jam istirahat & scan pulang</h2></div>
        <div class="setting-row"><div><h3>Jam istirahat</h3><p>Berlaku untuk semua jadwal.</p></div>
          <div class="form-grid" style="max-width:360px">
            <label class="field"><span>Mulai</span><input type="time" name="break_start" value="${esc(s.break_start || '12:00')}" required></label>
            <label class="field"><span>Selesai</span><input type="time" name="break_end" value="${esc(s.break_end || '13:00')}" required></label>
          </div></div>
        <div class="setting-row"><div><h3>Cara membaca scan</h3><p>Dipakai untuk scan mesin dan absen online.</p></div>
          <ul class="rule-list small" id="break-explain"></ul></div>
        <div class="setting-row"><div></div><div><button class="btn btn-primary">Simpan</button></div></div>
      </form>

      <form class="card section-gap" id="f-online">
        <div class="card-head"><h2>Absen online (WFH & lapangan)</h2></div>
        <div class="setting-row"><div><h3>Siapa boleh absen online</h3><p>Karyawan absen dari aplikasi di HP/laptop.</p></div>
          <div class="radio-cards">
            <label class="radio-card"><input type="radio" name="online_mode" value="wfh" ${s.online_mode !== 'all' ? 'checked' : ''}><div><b>Hari WFH + karyawan lapangan</b><span>Karyawan kantor wajib ajukan WFH & disetujui atasan. Sales outdoor / lapangan boleh setiap hari.</span></div></label>
            <label class="radio-card"><input type="radio" name="online_mode" value="all" ${s.online_mode === 'all' ? 'checked' : ''}><div><b>Semua karyawan</b><span>Siapa pun boleh absen online kapan saja.</span></div></label>
          </div></div>
        <div class="setting-row"><div><h3>Karyawan lapangan</h3><p>Ditandai per karyawan di formulir data karyawan.</p></div>
          <div>${fieldStaff.length ? `<div class="chip-row wrap">${fieldStaff.map((e) => `<a class="chip" href="#/karyawan-edit?id=${e.id}">${esc(e.name)}${e.position ? ` · ${esc(e.position)}` : ''}</a>`).join('')}</div>`
            : '<p class="small muted" style="margin:0">Belum ada. Buka <a href="#/karyawan">Karyawan</a> → Ubah → centang <b>Karyawan lapangan / sales outdoor</b>.</p>'}</div></div>
        <div class="setting-row"><div><h3>Bukti absen</h3><p>Disimpan dan bisa dilihat di Kehadiran → Log scan.</p></div>
          <div class="stack" style="gap:8px">
            <label class="check-row"><input type="checkbox" name="require_selfie" ${s.require_selfie === '1' ? 'checked' : ''}> Wajib swafoto</label>
            <label class="check-row"><input type="checkbox" name="require_location" ${s.require_location === '1' ? 'checked' : ''}> Wajib lokasi GPS</label>
          </div></div>
        <div class="setting-row"><div></div><div><button class="btn btn-primary">Simpan</button></div></div>
      </form>

      <section class="card section-gap" id="hol-card">
        <div class="card-head"><h2>Hari libur</h2><span class="muted small">Tanggal di sini tidak dihitung alpa, tidak dipotong, dan tidak masuk hari kerja</span></div>
        <div class="card-body" id="hol-body"><div class="empty">Memuat…</div></div>
      </section>

      <form class="card section-gap" id="f-device">
        <div class="card-head"><h2>Perusahaan & mesin</h2></div>
        <div class="setting-row"><div><h3>Nama perusahaan</h3><p>Tampil di aplikasi & slip gaji.</p></div><input name="company_name" value="${esc(s.company_name)}" maxlength="60" style="max-width:360px"></div>
        <div class="setting-row"><div><h3>Sumber data scan</h3><p>Daftar mesin, IP, nomor seri, dan cabangnya diatur di halaman <a href="#/mesin">Mesin & cabang</a>.</p></div>
          <div class="radio-cards">
            <label class="radio-card"><input type="radio" name="device_mode" value="${s.device_mode === 'adms' ? 'adms' : 'tcp'}" ${s.device_mode !== 'demo' ? 'checked' : ''}><div><b>Mesin asli</b><span>Tarik dari mesin TCP/IP dan terima kiriman mesin Push/ADMS.</span></div></label>
            <label class="radio-card"><input type="radio" name="device_mode" value="demo" ${s.device_mode === 'demo' ? 'checked' : ''}><div><b>Demo</b><span>Coba aplikasi dengan data contoh, tanpa mesin.</span></div></label>
          </div></div>
        <div class="setting-row"><div><h3>Tarik otomatis</h3><p>Untuk mesin TCP/IP. Mesin Push/ADMS mengirim sendiri secara real-time.</p></div>
          <div class="form-grid" style="max-width:520px">
            <label class="field"><span>Tarik otomatis tiap</span><select name="sync_interval">${[0, 1, 5, 10, 15, 30, 60].map((m) => `<option value="${m}" ${+s.sync_interval === m ? 'selected' : ''}>${m ? `${m} menit` : 'Mati (manual)'}</option>`).join('')}</select></label>
            <label class="field"><span>Batas waktu koneksi</span><select name="device_timeout">${[5000, 10000, 20000].map((m) => `<option value="${m}" ${+s.device_timeout === m ? 'selected' : ''}>${m / 1000} detik</option>`).join('')}</select></label>
          </div></div>
        <div class="setting-row"><div></div><div><button class="btn btn-primary">Simpan</button></div></div>
      </form>

      <div class="grid-2 grid-even">
        ${superAdmin ? `<form class="card" id="pw"><div class="card-head"><h2>Kata sandi admin</h2></div>
          <div class="card-body stack" style="gap:12px">
            <label class="field"><span>Kata sandi lama</span><input type="password" name="current" required autocomplete="current-password"></label>
            <label class="field"><span>Kata sandi baru <span class="hint">(min. 8 karakter)</span></span><input type="password" name="next" required minlength="8" autocomplete="new-password"></label>
            <div><button class="btn btn-primary">Ganti kata sandi</button></div></div></form>` : ''}
        <section class="card"><div class="card-head"><h2>Data contoh</h2></div>
          <div class="card-body stack" style="gap:12px">
            <p class="small muted" style="margin:0">Isi 12 karyawan lengkap (gaji, atasan, akun dengan kata sandi <code>demo1234</code>), riwayat 45 hari, dan contoh pengajuan. Jangan dipakai bila data asli sudah masuk.</p>
            <div><button class="btn" id="seed">Isi data contoh</button></div></div></section>
      </div>`;

    // --- aturan telat
    const rulesBox = $('#rules', el);
    const preview = () => {
      const rs = readRules();
      $('#rule-preview', el).innerHTML = rs.length ? 'Contoh jam masuk 08:00 → ' + rs.map((r) => `${t8(r.from_min)}${r.to_min ? `–${t8(r.to_min)}` : ' ke atas'} = <b>−${rp(r.amount)}</b>`).join(', ') : 'Belum ada aturan: keterlambatan tidak dipotong.';
    };
    const t8 = (m) => { const t = 8 * 60 + m; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
    const readRules = () => $$('.rule-row', rulesBox).map((r) => ({
      from_min: Number($('[name=from]', r).value) || 0, to_min: $('[name=to]', r).value === '' ? null : Number($('[name=to]', r).value),
      amount: Number($('[name=amount]', r).value.replace(/\D/g, '')) || 0 }));
    const bindRules = () => {
      $$('.rule-row [data-delrule]', rulesBox).forEach((b) => b.onclick = () => { b.closest('.rule-row').remove(); preview(); });
      $$('.rule-row input', rulesBox).forEach((i) => i.oninput = () => {
        if (i.name === 'amount') { const n = i.value.replace(/\D/g, ''); i.value = n ? Number(n).toLocaleString('id-ID') : ''; }
        preview();
      });
    };
    bindRules(); preview();
    $('#add-rule', el).onclick = () => {
      const last = readRules().pop();
      const from = last ? (last.to_min ?? last.from_min) + 1 : 5;
      rulesBox.insertAdjacentHTML('beforeend', ruleRow({ from_min: from, to_min: from + 14, amount: '' }));
      bindRules(); preview();
    };
    $('#save-rules', el).onclick = (e) => busy(e.currentTarget, async () => {
      await api('/late-rules', { method: 'PUT', body: { rows: readRules() } }); toast('Aturan potongan telat disimpan.'); render();
    });

    // --- potongan & absen online
    $$('[data-money]', el).forEach((i) => i.oninput = () => { const n = i.value.replace(/\D/g, ''); i.value = n ? Number(n).toLocaleString('id-ID') : ''; });
    const saveSettings = async (body, msg) => { try { const r = await api('/settings', { method: 'PUT', body }); $('#company').textContent = r.company_name; toast(msg); } catch (err) { toast(err.message, true); } };
    $('#f-deduct', el).onsubmit = (e) => { e.preventDefault(); const f = e.target;
      saveSettings({ deduct_absent_per_day: f.deduct_absent_per_day.value.replace(/\D/g, '') || 0, deduct_nodoc_per_day: f.deduct_nodoc_per_day.value.replace(/\D/g, '') || 0,
        deduct_half_day: f.deduct_half_day.value.replace(/\D/g, '') || 0, late_permit_free: f.late_permit_free.checked }, 'Potongan tidak masuk disimpan.'); };
    const fb = $('#f-break', el);
    const explain = () => {
      const bs = fb.break_start.value || '12:00', be = fb.break_end.value || '13:00';
      $('#break-explain', el).innerHTML = `
        <li>Scan pertama = <b>masuk</b>.</li>
        <li>Scan lain sebelum ${esc(bs)} = aktivitas biasa, <b>bukan pulang</b>.</li>
        <li>${esc(bs)}–${esc(be)} = <b>istirahat</b>, tidak dicatat pulang.</li>
        <li>${esc(be)} sampai sebelum jam pulang = aktivitas biasa, <b>bukan pulang</b>.</li>
        <li>Scan terakhir sejak jam pulang jadwal (mis. 17:00, Sabtu 16:00) = <b>pulang</b>.</li>
        <li>Izin setengah hari: masuk siang dihitung dari ${esc(be)}, pulang siang boleh sejak ${esc(bs)}.</li>`;
    };
    fb.oninput = explain; explain();
    fb.onsubmit = (e) => { e.preventDefault(); saveSettings({ break_start: fb.break_start.value, break_end: fb.break_end.value }, 'Jam istirahat disimpan.'); };
    $('#f-online', el).onsubmit = (e) => { e.preventDefault(); const f = e.target;
      saveSettings({ online_mode: f.online_mode.value, require_selfie: f.require_selfie.checked, require_location: f.require_location.checked }, 'Pengaturan absen online disimpan.'); };
    const fd = $('#f-device', el);
    fd.onsubmit = (e) => { e.preventDefault(); saveSettings(Object.fromEntries(new FormData(fd)), 'Pengaturan disimpan.'); App.refreshPill(); };

    // --- hari libur
    let holYear = String(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0));
    const holBody = $('#hol-body', el);
    const KIND_CLS = { nasional: 'b-alpa', cuti_bersama: 'b-izin', perusahaan: 'b-online' };
    const loadHol = async () => {
      const d = await api(`/holidays?year=${holYear}`);
      const y = Number(d.year);
      holBody.innerHTML = `
        <div class="hol-top">
          <div class="seg">${[y - 1, y, y + 1].map((x) => `<button type="button" data-hy="${x}" class="${x === y ? 'on' : ''}">${x}</button>`).join('')}</div>
          <span class="muted small">${d.rows.length} hari libur</span>
          ${d.presetYears.includes(String(y)) ? `<button type="button" class="btn btn-sm" id="hol-preset" style="margin-left:auto">Isi libur nasional & cuti bersama ${y}</button>` : ''}
        </div>
        <form class="hol-form" id="hol-form">
          <label class="field"><span>Tanggal</span><input type="date" name="date" required></label>
          <label class="field"><span>Sampai <span class="hint">(opsional)</span></span><input type="date" name="date_to"></label>
          <label class="field"><span>Keterangan</span><input name="name" required maxlength="80" placeholder="mis. Libur bersama akhir tahun"></label>
          <label class="field"><span>Jenis</span><select name="kind">${Object.entries(d.kinds).map(([k, l]) => `<option value="${k}" ${k === 'perusahaan' ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <button class="btn btn-primary">Tambah</button>
        </form>
        ${d.rows.length ? `<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Jenis</th><th></th></tr></thead>
          <tbody>${d.rows.map((r) => `<tr><td class="tabular">${esc(medDate(r.date))}</td><td>${esc(r.name)}</td>
            <td><span class="badge ${KIND_CLS[r.kind] || ''}">${esc(d.kinds[r.kind] || r.kind)}</span></td>
            <td class="num"><button type="button" class="btn btn-sm btn-danger" data-delhol="${r.id}">Hapus</button></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty">Belum ada hari libur di ${y}.${d.presetYears.includes(String(y)) ? ' Klik <b>Isi libur nasional</b> untuk memasukkan daftar resmi SKB 3 Menteri.' : ' Tambahkan manual, atau impor dari Excel (Impor & Ekspor → Hari libur).'}</div>`}`;
      $$('[data-hy]', holBody).forEach((b) => b.onclick = () => { holYear = b.dataset.hy; loadHol(); });
      if ($('#hol-preset', holBody)) $('#hol-preset', holBody).onclick = (e) => busy(e.currentTarget, async () => {
        const r = await api('/holidays/preset', { method: 'POST', body: { year: y } });
        toast(`${r.added} hari libur ditambahkan (${r.total} di daftar resmi).`); loadHol();
      });
      $('#hol-form', holBody).onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target; const btn = f.querySelector('button.btn-primary'); btn.disabled = true;
        try {
          const r = await api('/holidays', { method: 'POST', body: Object.fromEntries(new FormData(f)) });
          toast(r.days > 1 ? `${r.days} hari libur disimpan.` : 'Hari libur disimpan.');
          holYear = f.date.value.slice(0, 4); loadHol();
        } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
      };
      $$('[data-delhol]', holBody).forEach((b) => b.onclick = async () => {
        await api(`/holidays/${b.dataset.delhol}`, { method: 'DELETE' }); toast('Hari libur dihapus.'); loadHol();
      });
    };
    loadHol().catch((err) => { holBody.innerHTML = `<div class="empty">${esc(err.message)}</div>`; });

    // --- jadwal
    const shiftForm = (sh = { name: '', late_tolerance: 4, days: [] }) => `
      <div class="form-grid"><label class="field"><span>Nama jadwal</span><input name="name" required value="${esc(sh.name)}" placeholder="mis. Reguler, Shift malam"></label>
        <label class="field"><span>Dihitung telat jika lewat <span class="hint">menit</span></span><input type="number" min="0" max="120" name="late_tolerance" value="${sh.late_tolerance}"></label></div>
      <div class="day-table">${dayOrder.map((dow) => { const d = sh.days.find((x) => x.dow === dow);
        return `<div class="day-row" data-dow="${dow}"><label class="check-row"><input type="checkbox" ${d ? 'checked' : ''}> ${DAYS[dow]}</label>
          <input type="time" value="${d?.start || '08:00'}" ${d ? '' : 'disabled'}><span class="muted">s/d</span><input type="time" value="${d?.end || (dow === 6 ? '16:00' : '17:00')}" ${d ? '' : 'disabled'}></div>`; }).join('')}</div>`;
    const openShift = async (sh) => {
      const p = modal({ title: sh ? 'Ubah jadwal' : 'Tambah jadwal', body: shiftForm(sh), onSubmit: (v, form) => {
        const days = $$('.day-row', form).filter((r) => $('input[type=checkbox]', r).checked)
          .map((r) => { const t = $$('input[type=time]', r); return { dow: +r.dataset.dow, start: t[0].value, end: t[1].value }; });
        return api(sh ? `/shifts/${sh.id}` : '/shifts', { method: sh ? 'PUT' : 'POST', body: { name: v.name, late_tolerance: v.late_tolerance, days } });
      } });
      $$('#modal .day-row').forEach((r) => { const cb = $('input[type=checkbox]', r); cb.onchange = () => $$('input[type=time]', r).forEach((t) => t.disabled = !cb.checked); });
      if (await p) { toast('Jadwal disimpan.'); render(); }
    };
    $('#add-shift', el).onclick = () => openShift();
    $$('[data-shift]', el).forEach((b) => b.onclick = () => openShift(shifts.find((x) => x.id === +b.dataset.shift)));
    $$('[data-delshift]', el).forEach((b) => b.onclick = async () => {
      if (!await confirmBox('Hapus jadwal?', 'Karyawan di jadwal ini akan memakai jadwal pertama.')) return;
      try { await api(`/shifts/${b.dataset.delshift}`, { method: 'DELETE' }); render(); } catch (e) { toast(e.message, true); }
    });

    if ($('#pw', el)) $('#pw', el).onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/password', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Kata sandi diganti. Silakan masuk lagi.'); location.reload(); }
      catch (err) { toast(err.message, true); }
    };
    $('#seed', el).onclick = (e) => busy(e.currentTarget, async () => { const r = await api('/demo/seed', { method: 'POST' }); toast(`Data contoh ditambahkan (${r.logs} scan).`); });
  });

  function ruleRow(r) {
    return `<div class="rule-row">
      <span class="small muted">Telat</span>
      <input name="from" type="number" min="1" value="${r.from_min}" aria-label="Dari menit">
      <span class="small muted">s/d</span>
      <input name="to" type="number" min="1" value="${r.to_min ?? ''}" placeholder="∞" aria-label="Sampai menit">
      <span class="small muted">menit</span>
      <div class="money-input"><i>−Rp</i><input name="amount" inputmode="numeric" value="${r.amount ? Number(r.amount).toLocaleString('id-ID') : ''}" placeholder="0"></div>
      <button type="button" class="icon-btn sm" data-delrule title="Hapus">${ICON.x}</button>
    </div>`;
  }
})();
