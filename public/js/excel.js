/* Impor & ekspor Excel (.xlsx) untuk semua jenis data */
(() => {
  'use strict';
  const { $, esc, todayStr, ICON, api, toast, busy, route } = window.App;

  // Unduh lewat fetch agar pesan error dari server bisa ditampilkan sebagai toast.
  async function download(url) {
    const res = await fetch(url, { headers: { 'X-Requested-With': 'fetch' } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Gagal mengunduh (${res.status})`);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'data.xlsx';
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`${name} diunduh.`);
  }

  const n = (x) => Number(x || 0).toLocaleString('id-ID');

  function periodFields(ds) {
    const t = todayStr();
    if (ds.period === 'month') {
      return `<label class="field"><span>Bulan</span><input type="month" name="month" value="${t.slice(0, 7)}" max="${t.slice(0, 7)}"></label>`;
    }
    if (ds.period === 'range') {
      return `<label class="field"><span>Dari tanggal</span><input type="date" name="from" value="${t.slice(0, 8)}01" max="${t}"></label>
        <label class="field"><span>Sampai tanggal</span><input type="date" name="to" value="${t}" max="${t}"></label>`;
    }
    return '<p class="muted small xl-all">Semua data diekspor.</p>';
  }

  function resultView(out, key) {
    const totalOk = out.results.reduce((a, r) => a + r.created + r.updated, 0);
    const totalErr = out.results.reduce((a, r) => a + r.errorCount, 0);
    if (!out.results.some((r) => r.total)) {
      return '<div class="xl-summary has-err"><b>Belum ada data</b><span>Sheet ditemukan, tetapi tidak ada baris yang diisi di bawah judul kolom.</span></div>';
    }
    return `
      <div class="xl-summary ${totalErr ? 'has-err' : 'ok'}">
        <b>${out.dry ? 'Hasil pemeriksaan' : 'Impor selesai'}</b>
        <span>${out.dry ? `${n(totalOk)} baris siap disimpan` : `${n(totalOk)} baris tersimpan`}${totalErr ? ` · ${n(totalErr)} baris bermasalah${out.dry ? ' (akan dilewati)' : ' dilewati'}` : ''}</span>
      </div>
      ${out.results.map((r) => `
        <div class="xl-res">
          <div class="xl-res-head"><b>${esc(r.title)}</b><span class="muted small">sheet "${esc(r.sheet)}" · ${n(r.total)} baris</span></div>
          <div class="xl-chips">
            <span class="chip ok">${n(r.created)} baru</span>
            ${r.updated ? `<span class="chip">${n(r.updated)} diperbarui</span>` : ''}
            ${r.skipped ? `<span class="chip">${n(r.skipped)} dilewati</span>` : ''}
            ${r.errorCount ? `<span class="chip err">${n(r.errorCount)} error</span>` : ''}
          </div>
          ${r.warnings.map((w) => `<p class="xl-warn">${esc(w)}</p>`).join('')}
          ${r.errors.length ? `<div class="table-wrap xl-errs"><table><thead><tr><th class="num">Baris</th><th>Masalah</th></tr></thead><tbody>
            ${r.errors.map((e) => `<tr><td class="num">${e.row}</td><td>${esc(e.msg)}</td></tr>`).join('')}
            ${r.errorCount > r.errors.length ? `<tr><td></td><td class="muted">… dan ${n(r.errorCount - r.errors.length)} lainnya</td></tr>` : ''}
          </tbody></table></div>` : ''}
        </div>`).join('')}
      ${out.dry && totalOk ? `<div class="xl-actions"><button class="btn btn-primary" id="do-import">${ICON.tick}Simpan ${n(totalOk)} baris</button>
        <span class="muted small">${key === 'karyawan' ? 'Data karyawan dengan ID yang sama akan diperbarui.' : ''}</span></div>` : ''}`;
  }

  route('excel', async (el) => {
    const { rows, isIT } = await api('/excel/datasets');
    const byKey = Object.fromEntries(rows.map((d) => [d.key, d]));
    const importable = rows.filter((d) => d.canImport);
    const opts = (list, sel) => list.map((d) => `<option value="${d.key}" ${d.key === sel ? 'selected' : ''}>${esc(d.title)}</option>`).join('');

    el.innerHTML = `
      <div class="page-head">
        <div><h1>Impor & ekspor Excel</h1><p>Unduh data ke Excel, atau masukkan data dari Excel sekaligus.</p></div>
        <div class="actions"><button class="btn" id="backup">${ICON.down}Backup lengkap (.xlsx)</button></div>
      </div>
      ${isIT ? '<div class="notice-inline">Akses IT: data pribadi karyawan (NIK, KTP, NPWP, BPJS, rekening, alamat) dan penggajian tidak ikut diekspor maupun diimpor.</div>' : ''}
      <div class="xl-grid">
        <section class="card">
          <div class="card-head"><h2>Ekspor</h2></div>
          <form class="xl-body" id="exp">
            <label class="field"><span>Jenis data</span><select name="key">${opts(rows, 'karyawan')}</select></label>
            <p class="muted small" id="exp-desc"></p>
            <div class="form-grid" id="exp-period"></div>
            <div><button class="btn btn-primary">${ICON.down}Unduh Excel</button></div>
          </form>
        </section>
        <section class="card">
          <div class="card-head"><h2>Impor</h2><a class="small" href="#" id="tpl">${ICON.down}Unduh template</a></div>
          <form class="xl-body" id="imp">
            <label class="field"><span>Jenis data</span><select name="key">${opts(importable, 'karyawan')}
              <option value="backup">Backup lengkap (semua sheet)</option></select></label>
            <p class="muted small" id="imp-note"></p>
            <label class="xl-drop" id="drop">
              <input type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
              ${ICON.doc}<b id="drop-name">Pilih berkas .xlsx</b><span class="muted small">atau seret berkas ke sini · maks. 25 MB</span>
            </label>
            <div><button class="btn btn-primary" id="check">${ICON.check}Periksa berkas</button></div>
          </form>
          <div id="imp-result"></div>
        </section>
      </div>`;

    // ---- Ekspor ----
    const exp = $('#exp', el);
    const syncExp = () => {
      const ds = byKey[exp.key.value];
      $('#exp-desc', el).textContent = ds.desc + (ds.maxDays && ds.maxDays < 400 ? ` Maksimal ${ds.maxDays} hari.` : '');
      $('#exp-period', el).innerHTML = periodFields(ds);
    };
    exp.key.onchange = syncExp; syncExp();
    exp.onsubmit = (e) => {
      e.preventDefault();
      const q = new URLSearchParams();
      for (const k of ['month', 'from', 'to']) if (exp[k]?.value) q.set(k, exp[k].value);
      busy(e.submitter, () => download(`/api/excel/export/${exp.key.value}?${q}`));
    };
    $('#backup', el).onclick = (e) => busy(e.currentTarget, () => download('/api/excel/export/backup'));

    // ---- Impor ----
    const imp = $('#imp', el);
    const result = $('#imp-result', el);
    let file = null;
    const syncImp = () => {
      const key = imp.key.value;
      const ds = byKey[key];
      result.innerHTML = '';
      $('#tpl', el).hidden = key === 'backup';
      $('#imp-note', el).innerHTML = key === 'backup'
        ? 'Gunakan berkas dari tombol <b>Backup lengkap</b>. Setiap sheet (jadwal, karyawan, keterangan, kunjungan, log, dan lainnya) diimpor sesuai namanya.'
        : `${esc(ds.importNote)} Kolom wajib: <b>${esc(ds.columns.filter((c) => c.req).map((c) => c.h).join(', ') || '—')}</b>.`;
    };
    imp.key.onchange = syncImp; syncImp();
    $('#tpl', el).onclick = (e) => { e.preventDefault(); busy(e.currentTarget, () => download(`/api/excel/template/${imp.key.value}`)); };

    const setFile = (f) => {
      if (f && !/\.xlsx$/i.test(f.name)) { toast('Pilih berkas Excel .xlsx. Berkas .xls/.csv: buka di Excel lalu Simpan Sebagai → Excel Workbook.', true); return; }
      if (f && f.size > 25 * 1024 * 1024) { toast('Berkas lebih dari 25 MB.', true); return; }
      file = f || null;
      $('#drop-name', el).textContent = file ? file.name : 'Pilih berkas .xlsx';
      $('#drop', el).classList.toggle('has-file', !!file);
      result.innerHTML = '';
    };
    imp.file.onchange = () => setFile(imp.file.files[0]);
    const drop = $('#drop', el);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); setFile(e.dataTransfer.files[0]); };

    async function send(dry) {
      if (!file) throw new Error('Pilih berkas Excel terlebih dahulu.');
      const key = imp.key.value;
      const res = await fetch(`/api/excel/import/${key}${dry ? '?dry=1' : ''}`, {
        method: 'POST', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/octet-stream' }, body: file,
      }).catch(() => { throw new Error('Tidak bisa terhubung ke server.'); });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Gagal (${res.status})`);
      result.innerHTML = resultView(data, key);
      const btn = $('#do-import', result);
      if (btn) btn.onclick = () => busy(btn, () => send(false));
      if (!dry) {
        const saved = data.results.reduce((a, r) => a + r.created + r.updated, 0);
        toast(`${saved.toLocaleString('id-ID')} baris tersimpan.`);
        file = null; imp.file.value = ''; $('#drop-name', el).textContent = 'Pilih berkas .xlsx'; drop.classList.remove('has-file');
      }
      result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    imp.onsubmit = (e) => { e.preventDefault(); busy(e.submitter, () => send(true)); };
  });
})();
