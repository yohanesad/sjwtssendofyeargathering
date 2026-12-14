// Daftar hadiah doorprize per sesi. SEMUA DATA DI BAWAH MASIH CONTOH (dummy) untuk simulasi.
// Ganti nama, jumlah, dan gambar setelah hadiah dibeli, lalu ubah dummy menjadi false.
//
// - name  : nama hadiah seperti yang akan tampil di layar. Jangan diubah setelah undian sesi itu dimulai,
//           karena hitungan "sisa" dicocokkan dengan nama ini di tab Pemenang.
// - qty   : jumlah unit hadiah itu.
// - image : file gambar di folder assets/prizes/ (misal "assets/prizes/tumbler.jpg"). Kosongkan bila belum ada;
//           layar undian akan memakai gambar pengganti.
window.PRIZE_CONFIG = {
  dummy: true,
  sessions: [
    {
      id: "1",
      title: "Sesi 1",
      subtitle: "Doorprize",
      prizes: [
        { name: "Tumbler (contoh)", qty: 4, image: "" },
        { name: "Payung (contoh)", qty: 3, image: "" },
        { name: "Powerbank (contoh)", qty: 3, image: "" },
        { name: "Headset (contoh)", qty: 3, image: "" },
        { name: "Voucher belanja (contoh)", qty: 4, image: "" },
        { name: "Kipas mini (contoh)", qty: 2, image: "" },
        { name: "Mug (contoh)", qty: 3, image: "" },
        { name: "Speaker mini (contoh)", qty: 3, image: "" }
      ]
    },
    {
      id: "2",
      title: "Sesi 2",
      subtitle: "Hadiah utama",
      prizes: [
        { name: "Logam mulia (contoh)", qty: 3, image: "" }
      ]
    },
    {
      id: "3",
      title: "Sesi 3",
      subtitle: "Hadiah dari expat",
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
