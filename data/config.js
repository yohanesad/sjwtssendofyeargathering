// Semua yang sering diubah ada di sini. Tidak perlu menyentuh index.html / main.js.
window.SITE_CONFIG = {
  eventName: "End of Year Gathering SJWTSS",
  // Jam mulai mengikuti poster: start 17:00 WIB.
  eventStart: "2026-12-17T17:00:00+07:00",
  venue: "Sapa Cafe",
  city: "Sukabumi",
  // Kata kunci pencarian untuk peta. Kalau ada pin Google Maps yang pasti, ganti dengan nama lengkap/alamat tempatnya.
  mapsQuery: "Sapa Cafe Sukabumi",
  dateLabel: "Kamis, 17 Desember 2026",
  timeLabel: "17.00 WIB",
  dressCode: "Tema 2000an Glow Neon",
  organizer: "SCG · PT Semen Jawa · PT Tambang Semen Sukabumi",
  // Alamat situs, dipakai untuk teks bagikan. Sesuaikan jika nama situs Netlify diganti.
  siteUrl: "https://sjwtss-gathering.netlify.app",
  // Jam selesai belum diberikan; 21:00 WIB hanya untuk entri kalender. Ubah sesuai rencana.
  eventEnd: "2026-12-17T21:00:00+07:00",

  // Link album foto acara (misalnya folder Google Drive, akses "Siapa saja yang memiliki link").
  // Ditampilkan setelah pengunjung mengisi survey (survey.html). Kosong = muncul pesan "foto sedang dikumpulkan".
  photosUrl: "",

  // URL Google Apps Script Web App (lihat README.md & apps-script/Code.gs).
  // Kosong = form hanya menyimpan di browser pengunjung (mode demo).
  formEndpoint: "https://script.google.com/macros/s/AKfycbwgk2wx2EtJs9iwr3A0sbe360pUwa4ECifEmI0WQaC1M065IoMN8y2CpPEK3RL79mmvjg/exec",

  // Check-in & undian doorprize memakai Supabase (proyek "sjwtssunitedgames", lihat supabase/gathering.sql).
  // Ini kunci "publishable": memang dibuat untuk ditaruh di halaman web, bukan rahasia.
  supabaseUrl: "https://oscnrorgictfqfydqoun.supabase.co",
  supabaseKey: "sb_publishable_0b8Io69B66c3-08RGHTUVg_si_-LOcn"
};
