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
- Semua potongan otomatis masuk ke **Penggajian** dan slip gaji. Bonus, lembur, tunjangan tambahan, potongan lain, dan kasbon diisi per bulan di Penggajian.

## Absen online & pengajuan

1. Karyawan mengajukan **WFH / izin / sakit / cuti / dinas** di menu Pengajuan (bisa melampirkan foto/PDF surat dokter).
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

## Menghubungkan mesin

AF-201 memakai protokol komunikasi standar ZKTeco. Ada dua cara:

### 1. TCP/IP (server menarik data) — disarankan
1. Sambungkan mesin ke jaringan kantor dengan kabel LAN.
2. Di mesin: **M/OK → Komunikasi → Ethernet**, isi IP tetap (mis. `192.168.1.201`).
3. Pastikan **Port 4370** dan **Comm Key 0**.
4. Di web: **Pengaturan → TCP/IP**, isi IP yang sama → **Mesin → Tes koneksi**.
5. Data ditarik otomatis tiap 5 menit (bisa diubah), atau klik **Tarik data**.

> Mesin hanya melayani satu koneksi. Tutup software absensi bawaan saat web ini menarik data.

### 2. Push / ADMS (mesin mengirim real-time)
1. Di mesin: **Komunikasi → Cloud Server / ADMS**.
2. Alamat server = IP komputer yang menjalankan web ini, port = `8080`.
3. Di web: **Pengaturan → Push / ADMS**, isi nomor seri mesin (lihat label SN di belakang mesin) agar hanya mesin ini yang diterima.

Nama menu bisa sedikit berbeda tergantung firmware.

## Mode demo

Pengaturan → Koneksi mesin → **Demo**, lalu **Isi data contoh**. Terisi 12 karyawan lengkap dengan gaji, atasan, dan riwayat 45 hari. Semua akun demo memakai kata sandi `demo1234`, contoh:

- ID `9` (Maya): punya WFH disetujui hari ini → bisa coba absen online.
- ID `1` (Rina), ID `2` (Budi), ID `6` (Hendra): berperan atasan, bisa menyetujui pengajuan timnya.

Jangan isi data contoh bila data asli sudah masuk.

## Impor & ekspor Excel
Menu **Excel** (admin & IT) memakai berkas `.xlsx`:

| Data | Ekspor | Impor |
|---|---|---|
| Data karyawan (biodata, jadwal, atasan, akses, rekening, BPJS, gaji) | ✓ | ✓ tambah/perbarui per ID |
| Jadwal kerja, master potongan telat | ✓ | ✓ |
| Log scan | ✓ per rentang tanggal | ✓ (cocok untuk log dari mesin lain / BioCloud; kolom Waktu, atau Tanggal + Jam) |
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
Scan pertama = masuk. Scan lain sebelum jam istirahat (bawaan 12:00) = aktivitas biasa, dan 12:00–13:00 = istirahat; keduanya tidak pernah dihitung pulang. Scan terakhir sejak 13:00 = pulang (sebelum jam pulang jadwal tercatat pulang awal). Jam istirahat diatur di **Pengaturan → Jam istirahat & scan pulang**. Terlambat bila jam masuk melewati jam jadwal + "dihitung telat jika lewat" (bawaan 4 menit, jadi 08:05 sudah terlambat).

## Struktur
```
server.js             web server, keamanan, rute API
src/db.js             skema SQLite (data/absensi.db) + migrasi
src/auth.js           login admin & karyawan, sesi
src/attendance.js     hitung kehadiran, telat, potongan
src/payroll.js        hitung gaji bersih
src/employees.js      aturan data karyawan & batas akses peran IT
src/excel.js          impor & ekspor Excel semua jenis data (exceljs)
src/files.js          unggahan foto/KTP/surat (data/uploads)
src/routes/           API admin, persetujuan, portal karyawan
src/device.js         koneksi TCP/IP ke mesin (node-zklib)
src/adms.js           endpoint push /iclock dari mesin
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
