// DAFTAR AWAL saja: setelah daftar disimpan dari admin.html (tab Pengaturan > Daftar hadiah & sesi),
// yang dipakai adalah versi di database, bukan file ini.
// Daftar hadiah doorprize per sesi. Sesi 1 (30 hadiah asli) dibagi dua sub-sesi, 1A dan 1B (15 + 15), satu per leader.
// Sesi 2 dan Sesi 3 MASIH CONTOH: ganti nama, jumlah, dan gambarnya, lalu ubah dummy menjadi false.
// Urutan di sini = urutan kotak di layar undian dan urutan hadiah yang diundi (3 sekaligus).
//
// - name  : nama hadiah seperti yang akan tampil di layar. Jangan diubah setelah undian sesi itu dimulai,
//           karena hitungan "sisa" dicocokkan dengan nama ini di tab Pemenang.
// - qty   : jumlah unit hadiah itu.
// - image : file gambar di folder assets/prizes/ (misal "assets/prizes/tumbler.jpg"). Kosongkan bila belum ada;
//           layar undian akan memakai gambar pengganti. Gambar .svg bawaan hanya ikon; foto asli hadiah lebih baik.
window.PRIZE_CONFIG = {
  dummy: true,
  sessions: [
    {
      id: "1a",
      title: "Sesi 1A",
      subtitle: "Doorprize",
      prizes: [
        { name: "Pel Spray Mop", qty: 2, image: "assets/prizes/spray-mop.svg" },
        { name: "Chopper", qty: 1, image: "assets/prizes/chopper.svg" },
        { name: "Kompor Portable", qty: 1, image: "assets/prizes/kompor-portable.svg" },
        { name: "Hair Dryer", qty: 1, image: "assets/prizes/hair-dryer.svg" },
        { name: "Setrika Maspion", qty: 1, image: "assets/prizes/setrika.svg" },
        { name: "Headphone", qty: 1, image: "assets/prizes/headphone.svg" },
        { name: "Kursi Lipat", qty: 1, image: "assets/prizes/kursi-lipat.svg" },
        { name: "Silicone Set", qty: 2, image: "assets/prizes/silicone-set.svg" },
        { name: "Pan", qty: 1, image: "assets/prizes/pan.svg" },
        { name: "Setrika Philips Seri 500", qty: 1, image: "assets/prizes/setrika.svg" },
        { name: "Panci", qty: 1, image: "assets/prizes/panci.svg" },
        { name: "Set Perkakas", qty: 2, image: "assets/prizes/perkakas.svg" }
      ]
    },
    {
      id: "1b",
      title: "Sesi 1B",
      subtitle: "Doorprize",
      prizes: [
        { name: "Blender", qty: 1, image: "assets/prizes/blender.svg" },
        { name: "Panggangan Roti", qty: 1, image: "assets/prizes/toaster.svg" },
        { name: "Lemari Napoly 3 Tingkat", qty: 1, image: "assets/prizes/lemari-3-tingkat.svg" },
        { name: "Set Pisau", qty: 1, image: "assets/prizes/set-pisau.svg" },
        { name: "Stand Mixer", qty: 1, image: "assets/prizes/stand-mixer.svg" },
        { name: "Oven Toaster Black", qty: 1, image: "assets/prizes/oven.svg" },
        { name: "Oven", qty: 1, image: "assets/prizes/oven.svg" },
        { name: "Xiaomi Smart Band 11 Active", qty: 2, image: "assets/prizes/smart-band.svg" },
        { name: "Air Fryer", qty: 2, image: "assets/prizes/air-fryer.svg" },
        { name: "Vacuum Cleaner", qty: 1, image: "assets/prizes/vacuum.svg" },
        { name: "Bed Cover", qty: 1, image: "assets/prizes/bed-cover.svg" },
        { name: "Rice Cooker", qty: 1, image: "assets/prizes/rice-cooker.svg" },
        { name: "Kirin Set Blender", qty: 1, image: "assets/prizes/blender.svg" }
      ]
    },
    {
      id: "2",
      title: "Sesi 2",
      subtitle: "Hadiah utama",
      perRound: 1, // emas diundi satu per satu (sesi lain 3 sekaligus)
      prizes: [
        { name: "Logam mulia (contoh)", qty: 3, image: "" }
      ]
    },
    {
      id: "3",
      title: "Sesi 3",
      subtitle: "Hadiah dari expat",
      tabLabel: "???", // tombol sesi di layar undian hanya menampilkan "???" (kejutan); isi panggung tetap terlihat
      prizes: [
        { name: "Hadiah expat A (contoh)", qty: 1, image: "" },
        { name: "Hadiah expat B (contoh)", qty: 1, image: "" },
        { name: "Hadiah expat C (contoh)", qty: 1, image: "" }
      ]
    }
  ],
  // Peserta terverifikasi yang tidak memenangkan hadiah apa pun mendapat ini (tampil di tab Rekap).
  consolation: "Voucher"
};
