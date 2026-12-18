// Isi survey kepuasan (halaman survey.html). Ubah pertanyaan di sini, tidak perlu menyentuh survey.html / js/survey.js.
// Setiap "key" menjadi nama kolom di tab "Survey 2026" pada Google Sheet. Kolom baru dibuat otomatis jika key baru muncul.
// Key hanya boleh huruf kecil, angka, dan garis bawah (maksimal 40 karakter).
window.SURVEY = {
  // Ganti id jika survey baru dibuat (misalnya tahun depan), supaya tanda "sudah mengisi" di browser ikut baru.
  id: "sjwtss-survey-2026",

  departemen: ["Production", "PPD", "Maintenance", "TSS", "Administration", "SOD"],

  kehadiran: [
    { value: "Ya", label: "Ya, saya datang" },
    { value: "Tidak, bekerja shift", label: "Tidak, karena sedang bekerja (shift)" },
    { value: "Tidak", label: "Tidak, karena alasan lain" }
  ],

  // Hanya untuk yang menjawab "Tidak, karena sedang bekerja (shift)". Kosongkan daftarnya ([]) jika tahun ini tidak ada yang disiapkan untuk shift.
  shift: [
    { key: "shift_makanan", q: "Bagaimana makanan yang disiapkan untuk rekan yang bekerja shift?" },
    { key: "shift_doorprize", q: "Bagaimana doorprize yang disiapkan untuk rekan yang bekerja shift?" }
  ],
  shiftSkala: ["Sangat Memuaskan", "Memuaskan", "Netral", "Kurang Memuaskan", "Tidak Memuaskan", "Tidak menerima"],

  // Hanya untuk yang tidak datang karena alasan lain. Boleh dikosongkan oleh pengisi.
  alasan: ["Sakit", "Urusan keluarga", "Cuti / sedang di luar kota", "Jarak atau transportasi", "Lainnya"],

  // Penilaian 1–5 untuk yang datang.
  skala: { min: "Sangat tidak puas", max: "Sangat puas" },
  nilai: [
    { key: "nilai_keseluruhan", q: "Acara secara keseluruhan" },
    { key: "nilai_rangkaian", q: "Rangkaian acara", hint: "Opening, sambutan manajemen, games, dll." },
    { key: "nilai_tema", q: "Tema & dress code 2000an Glow Neon" },
    { key: "nilai_dekorasi", q: "Dekorasi & spot foto / photobooth" },
    { key: "nilai_venue", q: "Venue (Sapa Cafe) & suasana acara" },
    { key: "nilai_konsumsi", q: "Konsumsi (makanan & minuman)" },
    { key: "nilai_doorprize", q: "Doorprize & hadiah" },
    { key: "nilai_undian", q: "Check-in QR & undian doorprize di layar" },
    { key: "nilai_hiburan", q: "Hiburan (DJ, musik, penampilan)" }
  ]
};
