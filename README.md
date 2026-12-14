# End of Year Gathering SJWTSS 2026

Situs statis (HTML/CSS/JS, tanpa build) dengan countdown menuju 17 Desember 2026, galeri foto per tahun, dan form usul acara / daftar pengisi acara.

Coba lokal: `python3 -m http.server` lalu buka http://localhost:8000. Bisa di-deploy ke Vercel, Netlify, atau GitHub Pages apa adanya.

## Menambah foto galeri
Taruh foto di `assets/photos/<tahun>/` (misalnya `assets/photos/2025/`). Netlify membuat daftar galeri otomatis saat deploy (`scripts/build-gallery.js`), jadi tidak ada file lain yang perlu diedit. Format: jpg, jpeg, png, webp, avif. Tahun baru = folder baru bernama empat digit.

Lewat web GitHub: buka folder `assets/photos`, klik **Add file → Upload files**, seret foto, lalu **Commit changes** ke branch produksi. Untuk tahun baru, pilih **Create new file** dan ketik `2022/.gitkeep` sebagai nama, lalu unggah fotonya ke folder itu.

## Pengaturan lain
- **Jam acara** — `eventStart` dan `timeLabel` di `data/config.js`.
- **Foto hero** — ganti `assets/hero.jpg`. **Poster** — ganti `assets/poster.jpg` (dan `assets/og.jpg` untuk pratinjau WhatsApp). Dress code dan penyelenggara ada di `data/config.js`.
- **Lokasi/peta** — `venue`, `city`, `mapsQuery` di `data/config.js`. Jam selesai (`eventEnd`) dipakai untuk entri kalender.
- **Form** — `formEndpoint` di `data/config.js` berisi URL Google Apps Script (`apps-script/Code.gs`). Konfirmasi kehadiran masuk ke tab "Konfirmasi Kehadiran" (satu baris per NIK), pendaftaran pengisi acara masuk ke tab pertama (usul acara sekarang ada di kolom saran pada form konfirmasi). Setelah mengubah `Code.gs`, buat versi baru di Deploy → Manage deployments.
- **Pratinjau link di WhatsApp** — `og:image` di `index.html` memakai alamat Netlify lengkap. Jika nama situs diganti, perbarui alamat itu.

## Check-in & undian doorprize
- **Check-in peserta** — `checkin.html`. Cetak `assets/print/checkin-poster-a4.pdf` (QR ke `https://sjwtss-gathering.netlify.app/checkin.html`). Peserta mengisi nama, NIK, departemen dan mendapat nomor undian (satu NIK = satu nomor). Data masuk ke tab "Check-in".
- **Admin** — `admin.html` (tidak ditautkan dari halaman utama). Masuk dengan PIN admin.
  - *Verifikasi*: cocokkan nama/NIK di HP peserta, tekan Verifikasi. Hanya yang terverifikasi ikut diundi. Peserta tanpa HP ditambahkan lewat "Tambah peserta manual".
  - *Undian*: pilih sesi dan hadiah, tekan Putar. Pemenang baru tercatat setelah **Sah, simpan pemenang**. "Tidak ada di tempat, undi ulang" melewati orang itu (bisa dikembalikan). Satu orang hanya bisa menang satu kali; aturan ini juga dicek di server.
  - *Rekap*: pemenang per sesi (bisa dibatalkan) dan daftar penerima voucher (terverifikasi yang belum menang).
- **PIN admin** — tidak disimpan di repo. Atur di Apps Script: Project Settings → Script Properties → `ADMIN_PIN`.
- **Hadiah** — `data/prizes.js` (nama, jumlah, gambar di `assets/prizes/`). Saat ini masih data contoh (`dummy: true`).
- **Hapus data uji coba** — hapus baris (selain judul) di tab "Check-in" dan "Pemenang" di Google Sheet. Nomor undian mulai lagi dari 001.
