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
- **Survey kepuasan** — `survey.html`, anonim (tanpa nama/NIK/nomor HP). Pertanyaan diatur di `data/survey.js`. Jawaban dikirim ke Apps Script yang sama dan masuk ke tab "Survey 2026" (dibuat otomatis, satu baris per isian, nilai 1–5 tersimpan sebagai angka). Sebelum `Code.gs` versi baru di-deploy, jawaban tetap tersimpan di tab pertama (kolom terakhir berisi isian lengkap). Setelah mengisi, pengunjung melihat tombol album foto dari `photosUrl` di `data/config.js` dan foto di `assets/photos/2026/` jika ada. Setelah `eventEnd`, beranda otomatis menyembunyikan konfirmasi & pendaftaran pengisi acara dan menampilkan ajakan mengisi survey.
- **Pratinjau link di WhatsApp** — `og:image` di `index.html` memakai alamat Netlify lengkap. Jika nama situs diganti, perbarui alamat itu.

## Check-in & undian doorprize
Data check-in dan pemenang disimpan di Supabase (proyek `sjwtssunitedgames`, schema `gathering`), bukan di Google Sheet. Struktur dan aturannya ada di `supabase/gathering.sql`. Konfirmasi kehadiran (RSVP) tetap lewat Apps Script.

- **Check-in peserta** — `checkin.html`. Cetak poster QR dari `assets/print/`: `checkin-poster-a4.pdf` (printer kantor), `checkin-poster-a3.pdf`, atau `checkin-poster-a4-percetakan.pdf` (bleed 3 mm + garis potong, untuk percetakan). QR dan teks vektor, QR ke `https://sjwtss-gathering.netlify.app/checkin.html`. Peserta mengetik namanya, memilih dari daftar karyawan (`public.members`; departemen terisi otomatis), mengisi NIK, dan mendapat nomor undian. Satu NIK = satu nomor; satu nama karyawan hanya bisa dipakai satu NIK. Karyawan yang belum ada di daftar tetap bisa isi manual (ditandai "di luar daftar" di halaman admin). Check-in hanya berjalan saat dibuka oleh admin.
- **Admin** — `admin.html` (tidak ditautkan dari halaman utama). Masuk dengan PIN admin.
  - *Verifikasi*: buka/tutup check-in; cocokkan nama/NIK di HP peserta lalu tekan Verifikasi. Hanya yang terverifikasi ikut diundi. Peserta tanpa HP ditambahkan lewat "Tambah peserta manual".
  - *Undian*: semua hadiah sesi tampil sebagai kotak di atas; tiga kartu di bawah. Putar mengundi 3 hadiah berikutnya sekaligus (urutan `data/prizes.js`; sesi dengan `perRound: 1`, misalnya emas, satu per satu). Pemenang baru tercatat setelah **Sah, simpan pemenang**, lalu kartunya naik ke kotak hadiah. "Tidak hadir, undi ulang" di satu kartu hanya mengundi ulang kartu itu dan melewati orang tersebut. Semua yang ditandai tidak hadir tercatat di "Riwayat tidak hadir" (per laptop): kalau ternyata ada, "Hadir, jadikan pemenang" mengembalikannya ke hadiah tadi dan membatalkan penggantinya, atau "Kembalikan ke undian". Pakai "Layar penuh" untuk proyektor. Salah tekan Sah: arahkan kursor ke kotak hadiah, tekan ✎, lalu pilih "Tidak hadir, undi ulang hadiah ini" atau "Batalkan pemenang saja". Satu orang hanya bisa menang satu kali dan stok hadiah tidak bisa terlampaui; keduanya dijaga database.
  - *Rekap → Penerima voucher*: cari nomor/nama/NIK lalu tekan **Sudah ambil** saat voucher diserahkan (tersimpan di Supabase, ditolak bila sudah diambil di perangkat lain, bisa dibatalkan). Yang sudah ambil voucher tidak ikut diundi lagi.
  - *Pengaturan*: edit daftar hadiah & sesi (nama, jumlah, foto, ikon, urutan, label tombol, 3 sekaligus atau 1 per 1, hadiah disembunyikan sampai diundi (bawaan) atau tampil semua, tambah/hapus sesi; tersimpan di Supabase dan dipakai semua laptop admin), hapus pemenang per sesi atau semua (data peserta tetap), kembalikan daftar "tidak hadir", dan "Hapus data uji coba" (mengosongkan semua check-in dan pemenang).
  - *Rekap*: pemenang per sesi (bisa dibatalkan) dan daftar penerima voucher (terverifikasi yang belum menang), bisa disalin atau diunduh CSV.
- **PIN admin** — tidak disimpan di repo. Atur di Supabase Dashboard → proyek `sjwtssunitedgames` → SQL Editor: `select gathering.set_admin_pin('PIN-PILIHANMU');` (minimal 8 karakter). Jalankan lagi untuk mengganti PIN.
- **Hadiah** — diedit dari halaman admin, tab Pengaturan → Daftar hadiah & sesi (foto diperkecil di browser lalu disimpan di tabel `gathering.prize_images`). `data/prizes.js` hanya daftar awal yang dipakai sampai daftar pertama kali disimpan dari halaman admin. Hadiah yang sudah ada pemenangnya terkunci (nama tidak bisa diganti, jumlah tidak bisa di bawah jumlah pemenang).
