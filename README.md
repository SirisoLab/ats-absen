# Web Absensi untuk BioFinger AF-201

Absensi karyawan yang tersambung ke mesin wajah & sidik jari **BioFinger AF-201**, ditambah absen online untuk WFH, pengajuan izin dengan persetujuan atasan, data karyawan lengkap, dan penggajian. Bisa dipasang di HP sebagai aplikasi (PWA).

## Menjalankan

Butuh **Node.js 22 atau lebih baru** (memakai SQLite bawaan Node).

```powershell
npm install
npm start
```

Buka `http://localhost:8080`. Masuk sebagai admin HRD: ID `admin`, kata sandi awal `admin123` (segera ganti di **Pengaturan**).
Port bisa diganti: `$env:PORT=3000; npm start`. Lokasi database bisa dipindah dengan `$env:DATA_DIR`.

### Memperbarui dari GitHub
Di folder aplikasi pada PC server:
```powershell
git pull
npm install
```
Lalu jalankan ulang server (`pm2 restart absensi` bila memakai pm2). Database di folder `data/` tidak tersentuh.

## Peran & akses

| Peran | Masuk dengan | Bisa apa |
|---|---|---|
| Admin HRD | `admin`, atau karyawan berperan *Admin HRD* | Semua menu: ringkasan, kehadiran, data karyawan, persetujuan semua pengajuan, penggajian, laporan, Excel, mesin, pengaturan |
| IT | ID karyawan / NIK / email | Semua menu admin **kecuali** data pribadi karyawan lain (NIK, foto KTP, alamat, HP, NPWP, BPJS, rekening), gaji, nominal potongan, dan menu Penggajian. Tidak bisa mengubah akun Admin HRD atau memberi peran Admin HRD. Pembatasan ini juga berlaku di impor/ekspor Excel. |
| Atasan | ID karyawan / NIK / email | Absen sendiri + menyetujui/menolak pengajuan **bawahan langsung** |
| Karyawan | ID karyawan / NIK / email | Absen online (saat WFH), pengajuan, riwayat, slip gaji, profil |

Akun karyawan dibuat dari **Karyawan → Ubah → Akun aplikasi** (isi kata sandi awal). Atasan ditentukan di kolom **Atasan langsung**; tanpa atasan, pengajuan disetujui oleh HRD.

## Jam kerja & potongan

- Jadwal bawaan: **Senin–Jumat 08:00–17:00, Sabtu 08:00–16:00** (Pengaturan → Jadwal kerja, bisa dibuat lebih dari satu jadwal).
- **Master potongan telat** (Pengaturan): bawaan telat 5–15 menit (08:05–08:15) = −Rp20.000, 16–30 menit (08:16–08:30) = −Rp40.000. Baris bisa ditambah/diubah; kolom "s/d" kosong berarti ke atas.
- **Master potongan tidak masuk** (Pengaturan): nominal per hari untuk alpa dan untuk izin/sakit **tanpa surat**. Izin/sakit dengan surat, cuti, dan dinas luar tidak dipotong.
- **Hari libur** (Pengaturan → Hari libur): libur nasional, cuti bersama, dan libur perusahaan. Tanggal ini bukan hari kerja: tidak dihitung alpa, tidak dipotong, dan tidak masuk jumlah hari kerja. Tombol **Isi libur nasional & cuti bersama 2027** memasukkan daftar resmi SKB 3 Menteri; tahun lain ditambah manual (bisa rentang tanggal) atau lewat impor Excel. Karyawan yang tetap scan di hari libur tercatat hadir.
- **Izin telat**: karyawan menentukan jam datang paling lambat. Setelah disetujui, datang sampai jam itu tidak dihitung telat dan tidak dipotong; lewat dari itu, telat dihitung dari jam izin. Bisa dimatikan di Pengaturan.
- **Izin setengah hari**: masuk siang (dihitung dari selesai istirahat) atau pulang siang (boleh sejak mulai istirahat). Karyawan tetap harus scan. Potongan per kali diatur di Pengaturan (bawaan tidak dipotong).
- Semua potongan otomatis masuk ke **Penggajian** dan slip gaji. Bonus, lembur, tunjangan tambahan, potongan lain, dan kasbon diisi per bulan di Penggajian.

## Absen online & pengajuan

1. Karyawan mengajukan **WFH / izin / izin telat / izin setengah hari / sakit / cuti / dinas** di menu Pengajuan (bisa melampirkan foto/PDF surat dokter).
2. Atasan langsung (atau HRD) menyetujui di menu **Persetujuan**. Penolakan wajib diberi alasan.
3. Di hari WFH yang disetujui, karyawan bisa **absen online** dengan swafoto + lokasi GPS. Buktinya terlihat di Kehadiran → Log scan.
4. **Karyawan lapangan / sales outdoor**: centang di Karyawan → Ubah → Kepegawaian. Mereka boleh absen online (swafoto + GPS) setiap hari kerja tanpa pengajuan WFH; catatan lokasi kunjungan ikut tersimpan.
5. Mode "Semua karyawan" (Pengaturan → Absen online) membolehkan siapa pun absen online kapan saja.

## Kunjungan sales lapangan

- Setelah absen masuk, karyawan lapangan menekan **Check-in kunjungan** di setiap toko: nama toko, tujuan, swafoto, dan GPS (wajib). Setelah selesai: **Selesai kunjungan** + hasil (mis. "order 20 karton"). Hanya satu kunjungan aktif dalam satu waktu.
- Kunjungan **tidak** dihitung sebagai absen masuk/pulang.
- Menu **Kunjungan** (admin) / **Tim lapangan** (atasan, hanya untuk bawahan langsung): ringkasan per sales (hari aktif, jumlah kunjungan, rata-rata per hari, toko berbeda, total waktu di lokasi), riwayat per hari, bukti swafoto + peta, tautan **Lihat rute** di Google Maps, dan unduhan CSV.

## Dipakai di HP (HTTPS wajib)

Kamera, GPS, dan tombol **Pasang aplikasi** di HP hanya berfungsi lewat **HTTPS**. Di `localhost` semuanya jalan, tetapi dari HP lewat `http://192.168.x.x` tidak. Pilihan:

- **Cloudflare Tunnel** (gratis, tanpa buka port router): `cloudflared tunnel --url http://localhost:8080` lalu pakai alamat `https://…trycloudflare.com`, atau domain sendiri untuk pemakaian tetap.
- Reverse proxy (Caddy/Nginx) dengan sertifikat, di depan server ini.

Bila memakai proxy/tunnel, jalankan dengan `$env:TRUST_PROXY=1; npm start` agar IP & cookie aman terbaca benar.
Setelah dibuka lewat HTTPS: Android/Chrome → tombol **Pasang aplikasi**; iPhone/Safari → **Bagikan → Tambahkan ke Layar Utama**.

## Mesin & cabang

Menu **Mesin** mengelola semua mesin absensi dan cabang. Satu aplikasi bisa menerima scan dari banyak mesin di banyak cabang sekaligus; setiap scan ditandai mesinnya, dan cabang mesin itu terlihat di Kehadiran → Log scan.

- **Cabang**: tambahkan di kartu *Cabang*. Setiap karyawan punya satu cabang (Karyawan → Ubah → Kepegawaian, atau kolom *Cabang* di impor Excel). Tombol **Isi otomatis dari mesin tempat scan** memberi cabang ke karyawan yang belum punya, berdasarkan mesin yang paling sering dipakainya 60 hari terakhir.
- **Filter cabang** muncul di Ringkasan, Kehadiran, Laporan, dan Karyawan bila ada lebih dari satu cabang. Scan dari mesin mana pun tetap dihitung untuk karyawannya (mis. karyawan pusat yang scan di cabang).

### 1. Mesin satu jaringan dengan server: TCP/IP
1. Sambungkan mesin ke jaringan kantor dengan kabel LAN.
2. Di mesin: **M/OK → Komunikasi → Ethernet**, isi IP tetap (mis. `192.168.1.201`). Pastikan **Port 4370** dan **Comm Key 0**.
3. Di web: **Mesin → Tambah mesin → TCP/IP**, isi IP yang sama → **Tes**.
4. Data ditarik otomatis tiap 5 menit (Pengaturan → Perusahaan & mesin), atau klik **Tarik data**.

> Mesin hanya melayani satu koneksi. Tutup software absensi bawaan saat web ini menarik data.

### 2. Mesin di cabang lain: Push / ADMS
Mesin cabang mengirim scan sendiri lewat internet ke server ini, jadi server harus bisa dibuka dari luar (domain publik lewat Cloudflare Tunnel atau port forwarding).
1. Di mesin cabang: **Komunikasi → Pengaturan Server cloud**, mode server **ADMS**.
2. Alamat server = domain publik server ini (mis. `absen.namaperusahaan.com`), port `443` dengan **HTTPS** aktif. Bila tanpa HTTPS: IP publik + port yang diteruskan ke server.
3. Mesin akan muncul di menu **Mesin** sebagai **menunggu persetujuan**. Klik **Setujui**, beri nama, dan pilih cabangnya. Sebelum disetujui datanya ditolak; setelah disetujui mesin mengirim ulang scan yang tersimpan, jadi tidak ada yang hilang.

Catatan: satu mesin hanya bisa mengirim ke satu server cloud, jadi mesin yang diarahkan ke sini berhenti mengirim ke BioCloud. Nama menu bisa sedikit berbeda tergantung firmware.

## Mode demo

Pengaturan → Koneksi mesin → **Demo**, lalu **Isi data contoh**. Terisi 12 karyawan lengkap dengan gaji, atasan, dan riwayat 45 hari. Semua akun demo memakai kata sandi `demo1234`, contoh:

- ID `9` (Maya): punya WFH disetujui hari ini → bisa coba absen online.
- ID `1` (Rina), ID `2` (Budi), ID `6` (Hendra): berperan atasan, bisa menyetujui pengajuan timnya.

Jangan isi data contoh bila data asli sudah masuk.

## Impor & ekspor Excel
Menu **Excel** (admin & IT) memakai berkas `.xlsx`:

| Data | Ekspor | Impor |
|---|---|---|
| Data karyawan (biodata, cabang, jadwal, atasan, akses, rekening, BPJS, gaji) | ✓ | ✓ tambah/perbarui per ID; cabang baru dibuat otomatis |
| Jadwal kerja, master potongan telat | ✓ | ✓ |
| Log scan | ✓ per rentang tanggal, dengan mesin & cabang | ✓ (cocok untuk log dari mesin lain / BioCloud; kolom Waktu, atau Tanggal + Jam; kolom Mesin opsional berisi nama, SN, atau IP mesin) |
| Hari libur | ✓ | ✓ tambah/perbarui per tanggal |
| Izin, sakit, cuti & dinas | ✓ | ✓ |
| Bonus, lembur & potongan manual | ✓ per bulan | ✓ |
| Kunjungan sales | ✓ | ✓ |
| Kehadiran harian, rekap bulanan, pengajuan, absen online, penggajian | ✓ | — (hasil olahan) |
| **Backup lengkap** (semua sheet sekaligus) | ✓ | ✓ |

- **Unduh template** untuk melihat format; sheet *Petunjuk* menjelaskan tiap kolom, kolom pilihan punya daftar dropdown.
- Impor selalu **diperiksa dulu**: tampil jumlah baris baru/diperbarui dan daftar baris bermasalah (nomor baris + alasannya). Baris yang salah dilewati, sisanya baru disimpan setelah klik **Simpan**.
- Data karyawan: sel kosong = tidak diubah, isi `-` untuk mengosongkan. Format kolom NIK/rekening sebagai **Teks** di Excel, karena angka lebih dari 15 digit dibulatkan oleh Excel (aplikasi menolak NIK yang sudah terbulatkan).
- Tanggal boleh `YYYY-MM-DD`, `DD/MM/YYYY`, atau sel tanggal Excel. Nominal boleh `5000000` atau `Rp 5.000.000`.
- Foto KTP, swafoto, dan lampiran tidak ikut di Excel; untuk itu tetap salin folder `data/`.

## Aturan hitung
Scan pertama = masuk. Scan terakhir sejak jam pulang jadwal (bawaan 17:00, Sabtu 16:00) = pulang. Scan lain di antaranya = aktivitas biasa atau istirahat, tidak pernah dihitung pulang; scan sore sebelum jam pulang tetap ditampilkan di keterangan Kehadiran. Jam istirahat (**Pengaturan → Jam istirahat & scan pulang**) dipakai untuk izin setengah hari. Terlambat bila jam masuk melewati jam jadwal + "dihitung telat jika lewat" (bawaan 4 menit, jadi 08:05 sudah terlambat).

## Struktur
```
server.js             web server, keamanan, rute API
src/db.js             skema SQLite (data/absensi.db) + migrasi
src/auth.js           login admin & karyawan, sesi
src/attendance.js     hitung kehadiran, telat, potongan
src/permits.js        izin telat & izin setengah hari
src/holidays.js       hari libur nasional, cuti bersama, libur perusahaan
src/device.js         daftar mesin, tarik data TCP/IP per mesin
src/adms.js           terima push ADMS, mesin baru menunggu persetujuan
src/payroll.js        hitung gaji bersih
src/employees.js      aturan data karyawan & batas akses peran IT
src/excel.js          impor & ekspor Excel semua jenis data (exceljs)
src/files.js          unggahan foto/KTP/surat (data/uploads)
src/routes/           API admin, persetujuan, portal karyawan
src/demo.js           data contoh
public/               tampilan (HTML/CSS/JS tanpa build), manifest & service worker
scripts/make-icons.js membuat ikon aplikasi
```

## Agar jalan terus di PC server
Jalankan dengan [pm2](https://pm2.keymetrics.io/) supaya otomatis hidup lagi saat PC restart:
```powershell
npm install -g pm2 pm2-windows-startup
pm2 start server.js --name absensi
pm2 save
pm2-startup install
```

Backup cukup dengan menyalin folder `data/` (berisi database **dan** foto KTP/dokumen karyawan — simpan di tempat aman).
