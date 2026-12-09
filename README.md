# SakuPas

Dashboard pengelolaan keuangan pribadi berbahasa Indonesia. Aplikasi statis tanpa build step dan kompatibel dengan GitHub Pages. Tanpa konfigurasi Supabase, aplikasi tetap dapat digunakan dalam mode lokal.

## Fitur

- Ringkasan pemasukan, pengeluaran, saldo transaksi, dan progres target untuk periode pilihan.
- Gaji bersih awal otomatis diisi dari UMR/UMP pada data wilayah saat domisili dipilih; nominal tetap bisa disesuaikan.
- Pencatatan transaksi; daftar transaksi dimulai kosong dan hanya berisi data yang dimasukkan pengguna.
- Rencana anggaran, batas anggaran kategori, serta notifikasi dalam aplikasi saat pengeluaran mencapai 80% atau melewati batas.
- Mode Anak Kos, target tabungan dan dana darurat, kalkulator UMR, grafik laporan, ekspor CSV/Excel/cetak PDF, dan tema gelap.
- Registrasi, verifikasi email, login, reset password, profil, foto profil, ganti password, logout, dan hapus akun dengan Supabase.
- Transaksi, anggaran bulanan, target, dan pengaturan keuangan tersinkron ke Supabase saat pengguna masuk.
- Antarmuka mobile-first bergaya aplikasi dengan navigasi bawah, kontrol ramah sentuh, dan layout bertingkat untuk tablet/desktop.
- Dapat dipasang sebagai aplikasi web progresif (PWA); shell statis dan data wilayah tersedia offline setelah kunjungan pertama.

## Menjalankan lokal

Jalankan server HTTP dari folder proyek:

```sh
python3 -m http.server 8000
```

Buka `http://localhost:8000`. Jangan membuka `index.html` sebagai file lokal karena browser akan memblokir pengambilan data JSON.

Pemasangan PWA dan Service Worker memerlukan HTTPS atau `localhost`. GitHub Pages menyediakan HTTPS secara otomatis. Setelah aset berhasil dimuat satu kali, aplikasi dapat membuka shell dan memakai cache lokal tanpa jaringan; layanan akun Supabase tetap memerlukan internet.

Untuk mengaktifkan fitur akun secara lokal, buat berkas yang diabaikan Git `assets/js/supabase-config.json`:

```json
{
  "url": "https://PROJECT_REF.supabase.co",
  "anonKey": "SUPABASE_PUBLIC_ANON_OR_PUBLISHABLE_KEY"
}
```

Gunakan hanya URL proyek dan public anon/publishable key. Jangan pernah memakai `service_role`, secret key, atau password di berkas frontend.

## Menyiapkan Supabase

1. Buat proyek Supabase dan jalankan [migrasi SQL](./supabase/migrations/20261209000000_user_accounts.sql) melalui SQL Editor atau Supabase CLI (`supabase db push`).
2. Pada **Authentication → URL Configuration**, atur Site URL serta Redirect URLs untuk alamat GitHub Pages dan lokal, contohnya:
   - `https://sitihindunmawaddah-bot.github.io/SakuPas-/**`
   - `http://localhost:8000/**`
3. Aktifkan konfirmasi/verifikasi email di pengaturan **Authentication → Providers → Email**. Atur juga kebijakan password dan SMTP sesuai kebutuhan produksi.
4. Migrasi membuat tabel profil, transaksi, anggaran, target, dan pengaturan dengan RLS; migration juga membuat bucket foto profil privat. Semua tabel memiliki `user_id`; policy membatasi akses ke baris milik `auth.uid()` dan menolak session yang email-nya belum diverifikasi. RPC sinkronisasi mengambil `user_id` langsung dari sesi JWT, bukan dari payload browser.
5. Deploy Edge Function penghapusan akun: `supabase functions deploy delete-account`. Atur `SUPABASE_ALLOWED_ORIGIN` pada secrets Edge Functions ke origin situs tanpa path (misalnya `https://sitihindunmawaddah-bot.github.io`). Untuk menguji juga di localhost, pisahkan beberapa origin dengan koma. Pastikan `SUPABASE_SERVICE_ROLE_KEY` hanya tersedia sebagai secret server Supabase; jangan menaruhnya di GitHub Pages, HTML, JavaScript, atau berkas konfigurasi publik.
6. Di **GitHub repository → Settings → Secrets and variables → Actions**, tambahkan:
   - Repository variable `SUPABASE_URL`: URL proyek Supabase.
   - Repository secret `SUPABASE_ANON_KEY`: public anon/publishable key proyek, bukan service-role/secret key.
7. Pilih **Settings → Pages → GitHub Actions**, lalu push ke `main` atau jalankan workflow Pages manual. Workflow menyuntikkan konfigurasi publik ke artefak deploy. Jika konfigurasi belum diatur, aplikasi tetap berjalan dalam mode lokal dan fitur akun memberi pemberitahuan.

Tambahkan juga URL callback yang sesuai jika menggunakan domain GitHub Pages kustom. Foto profil dibatasi pada JPEG/PNG/WebP hingga 5 MB dan disimpan pada bucket privat.

## Penyimpanan, session, dan privasi

- Mode tanpa login menyimpan data ke `localStorage` browser.
- Saat login, cache keuangan lokal dipisahkan berdasarkan ID pengguna dan sinkronisasi memakai Supabase Auth, Postgres RLS, serta RPC transaksi atomik dengan pemeriksaan revisi. Kegagalan sinkronisasi ditampilkan; perubahan bersamaan dari perangkat lain memblokir penimpaan otomatis. Tombol pemuatan ulang mengunduh cadangan lokal sebelum memuat versi cloud terbaru.
- Supabase JS mengelola session dan refresh token sesuai konfigurasi Auth. Aplikasi tidak menyimpan password; token session browser disimpan oleh SDK dan cache keuangan lokal tidak dienkripsi oleh aplikasi.
- Data keuangan akun tersimpan pada layanan Supabase proyek yang dikonfigurasi. Untuk memindahkan data lokal lama, buat cadangan JSON, masuk ke akun, lalu pulihkan cadangan tersebut agar datanya disimpan dan disinkronkan ke akun.
- Logout menutup session dan kembali ke data mode lokal. Penghapusan akun memakai Edge Function terautentikasi, menghapus data terkait, foto profil, serta cache lokal akun pada perangkat saat ini.
- Service Worker hanya menyimpan file shell/aset statis dan data wilayah. Konfigurasi Supabase serta respons API/session tidak masuk cache; penggunaan offline tidak mengaktifkan sinkronisasi akun.

## Pemeriksaan

Pemeriksaan sintaks JavaScript:

```sh
node --input-type=module --check < assets/js/app.js
node --input-type=module --check < assets/js/account.js
node --input-type=module --check < assets/js/budget.js
node --input-type=module --check < assets/js/storage.js
node --input-type=module --check < assets/js/export.js
node --input-type=module --check < sw.js
git diff --check
```

Sesudah mengonfigurasi Supabase, uji pada browser:

1. Daftarkan akun dengan nama, email, password, dan konfirmasi yang berbeda; pastikan validasi menolak ketidakcocokan.
2. Buka tautan verifikasi email, lalu masuk. Muat ulang halaman untuk memastikan session tetap aktif.
3. Buat transaksi dan batas anggaran, tunggu status sinkronisasi berhasil, lalu periksa data tetap ada setelah reload.
4. Keluar, masuk kembali, dan uji ganti profil/foto serta password.
5. Uji lupa password, buka tautan email pada browser, lalu simpan password baru dan login dengannya.
6. Gunakan akun kedua di browser/profil terpisah. Pastikan transaksi dan anggaran akun pertama tidak tampil atau dapat diakses. Coba juga mengubah data secara bersamaan; penulisan dari revisi lama harus ditolak, lalu muat ulang data akun setelah mencadangkan perubahan lokal.
7. Hapus akun uji dan periksa bahwa data, profil, foto profil, dan cache lokal akun terhapus.
8. Ulangi uji transaksi, anggaran, target, backup, laporan, dan tema untuk memastikan fitur keuangan yang sudah ada tetap bekerja.
9. Periksa tampilan pada lebar 320 px, ponsel umum, tablet, dan desktop. Pastikan tidak ada scroll horizontal pada konten, navigasi bawah menandai bagian aktif, tombol/formulir mudah disentuh, dan dialog akun tetap dapat digulir pada layar pendek.
10. Pada HTTPS/localhost, pasang aplikasi dari menu browser. Setelah shell termuat, matikan jaringan dan periksa halaman serta data lokal; pulihkan jaringan untuk menguji kembali autentikasi dan sinkronisasi.
11. Pilih domisili berbeda dan pastikan nominal gaji awal mengikuti UMR/UMP serta tahun wilayah di data; ubah nominal secara manual, muat ulang, lalu pastikan nilai manual tetap tersimpan. Pilih lagi domisili untuk mengisi ulang acuannya.

Nilai UMR/UMP dan tahun acuannya dibaca dari `data/data-umr.json`. Nilai ini merupakan acuan minimum dan tidak selalu sama dengan gaji bersih setelah potongan; periksa sumber/tahun yang tercantum dan sesuaikan dengan nominal yang benar-benar diterima. Jika nilai UMR/UMP wilayah tidak tersedia, isi pendapatan secara manual.
