// Tempel di Google Sheet: Extensions > Apps Script. Deploy > New deployment > Web app
// (Execute as: Me, Who has access: Anyone). Salin URL-nya ke formEndpoint di data/config.js.
// Setiap kali kode ini diubah, buat versi baru: Deploy > Manage deployments > pensil > Version: New version > Deploy.
//
// Data masuk ke beberapa tab (dibuat otomatis bila belum ada):
//  - "Konfirmasi Kehadiran": satu baris per NIK. Isian ulang dengan NIK yang sama memperbarui barisnya.
//  - Tab pertama di Sheet: pendaftaran pengisi acara, satu baris per isian.
//  - "Check-in": daftar hadir di lokasi, satu baris per NIK, berisi nomor undian dan status verifikasi.
//  - "Pemenang": hasil undian doorprize.
//
// PIN ADMIN (halaman admin.html) TIDAK ditulis di kode ini. Atur sendiri di:
//   Project Settings (ikon roda gigi) > Script Properties > Add script property
//   Property: ADMIN_PIN   Value: PIN pilihanmu (minimal 8 karakter, campuran huruf dan angka).
// Jangan menulis PIN di repo, chat, atau grup.

const RSVP_SHEET = "Konfirmasi Kehadiran";
const RSVP_COLUMNS = ["waktu", "nik", "nama", "departemen", "shift", "hadir", "saran"];
const OTHER_COLUMNS = ["waktu", "tipe", "nama", "kategori", "ide", "kontak", "jenis", "durasi", "deskripsi"];
const CHECKIN_SHEET = "Check-in";
const CHECKIN_COLUMNS = ["nomor", "waktu", "nik", "nama", "departemen", "status", "waktu_verifikasi"];
const WINNER_SHEET = "Pemenang";
const WINNER_COLUMNS = ["waktu", "sesi", "hadiah", "nomor", "nik", "nama", "departemen"];
const WAITING = "Menunggu";
const VERIFIED = "Terverifikasi";

// Kosongkan jika skrip dibuat dari menu Extensions > Apps Script di dalam Sheet.
// Jika skrip berdiri sendiri (script.google.com), isi dengan ID Sheet (bagian antara /d/ dan /edit di URL Sheet).
const SPREADSHEET_ID = "";

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function spreadsheet_() {
  return SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

// Isian orang lain masuk ke Sheet, jadi cegah sel yang dibaca sebagai rumus.
function clean_(v) {
  const s = (v == null ? "" : v).toString().trim().slice(0, 1000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// Tanda ' di depan membuat Sheet menyimpan teks apa adanya (angka 0 di depan NIK tidak hilang).
function text_(v) {
  return "'" + (v == null ? "" : v).toString();
}

function normNik_(v) {
  return (v == null ? "" : v).toString().replace(/\s+/g, "").toUpperCase().slice(0, 30);
}

function normName_(v) {
  return (v == null ? "" : v).toString().replace(/\s+/g, " ").trim().toLowerCase();
}

function sheet_(name, columns) {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(columns);
  }
  return sh;
}

function rsvpSheet_() {
  return sheet_(RSVP_SHEET, RSVP_COLUMNS);
}

// Baca semua baris data sebagai objek {kolom: nilai, _row: nomor baris di Sheet}.
function rows_(sh, columns) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, columns.length).getValues()
    .map((r, i) => {
      const o = { _row: i + 2 };
      columns.forEach((c, j) => { o[c] = r[j]; });
      return o;
    })
    .filter(o => o[columns[0]] !== "" && o[columns[0]] !== null);
}

function publicRow_(o) {
  const out = {};
  Object.keys(o).forEach(k => {
    if (k === "_row") return;
    const v = o[k];
    out[k] = v instanceof Date ? v.toISOString() : (v == null ? "" : v.toString());
  });
  out.nomor = Number(o.nomor) || 0;
  return out;
}

// Buka URL /exec di browser: {"ok":true,...} berarti deployment dan akses sudah benar.
// "hadir" = jumlah NIK yang menjawab "Ya" (dipakai untuk penghitung di halaman undangan).
// "version": 2 menandakan skrip yang sudah mendukung check-in dan undian.
function doGet() {
  try {
    const sh = rsvpSheet_();
    const last = sh.getLastRow();
    let hadir = 0;
    if (last > 1) {
      hadir = sh.getRange(2, RSVP_COLUMNS.indexOf("hadir") + 1, last - 1, 1).getValues()
        .filter(r => r[0] === "Ya").length;
    }
    return json_({ ok: true, service: "sjwtss-gathering-form", hadir: hadir, version: 2 });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// PIN dicek sebelum mengambil kunci, supaya percobaan PIN salah tidak menahan check-in orang lain.
function adminError_(pin) {
  const expected = PropertiesService.getScriptProperties().getProperty("ADMIN_PIN");
  if (!expected) return "ADMIN_PIN belum diatur di Project Settings > Script Properties.";
  if ((pin || "").toString() !== expected) {
    Utilities.sleep(1500);
    return "PIN salah.";
  }
  return "";
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  const tipe = (p.tipe || "").toString();
  if (tipe.indexOf("admin_") === 0) {
    const err = adminError_(p.pin);
    if (err) return json_({ ok: false, auth: false, error: err });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    switch (tipe) {
      case "rsvp": return rsvp_(p);
      case "checkin": return json_(checkin_(p, false));
      case "admin_checkin": return json_(checkin_(p, true));
      case "admin_list": return json_(adminList_());
      case "admin_verify": return json_(adminVerify_(p));
      case "admin_win": return json_(adminWin_(p));
      case "admin_cancel": return json_(adminCancel_(p));
      default:
        if (tipe.indexOf("admin_") === 0) return json_({ ok: false, error: "Aksi admin tidak dikenal." });
        return other_(p);
    }
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function rsvp_(p) {
  const sh = rsvpSheet_();
  const row = RSVP_COLUMNS.map(c => clean_(p[c]));
  const nik = (p.nik || "").toString().trim().toLowerCase();
  if (!nik) return json_({ ok: false, error: "NIK kosong" });
  const last = sh.getLastRow();
  let target = -1;
  if (last > 1) {
    const niks = sh.getRange(2, 2, last - 1, 1).getValues();
    for (let i = 0; i < niks.length; i++) {
      if (niks[i][0].toString().trim().toLowerCase() === nik) { target = i + 2; break; }
    }
  }
  if (target > 0) sh.getRange(target, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return json_({ ok: true, saved: "rsvp" });
}

function other_(p) {
  delete p.pin; // jangan pernah menyimpan PIN di Sheet
  const sh = spreadsheet_().getSheets()[0];
  if (sh.getLastRow() === 0) sh.appendRow(OTHER_COLUMNS);
  // Kolom terakhir menyimpan seluruh isian mentah, supaya tidak ada data yang hilang jika ada kolom baru.
  sh.appendRow(OTHER_COLUMNS.map(c => clean_(p[c])).concat(clean_(JSON.stringify(p))));
  return json_({ ok: true, saved: "other" });
}

// ---- Check-in di lokasi ----
// Satu NIK = satu nomor undian. Check-in ulang dengan NIK yang sama mengembalikan nomor yang sama
// dan tidak mengubah nama yang tersimpan (nama yang dicocokkan tim pendaftaran tetap yang pertama).
function checkin_(p, byAdmin) {
  const nik = normNik_(p.nik);
  const nama = clean_((p.nama || "").toString().replace(/\s+/g, " ").slice(0, 100));
  const dept = clean_((p.departemen || "").toString().replace(/\s+/g, " ").slice(0, 100));
  if (!nik || !nama) return { ok: false, error: "Nama dan NIK wajib diisi." };
  const sh = sheet_(CHECKIN_SHEET, CHECKIN_COLUMNS);
  const rows = rows_(sh, CHECKIN_COLUMNS);
  const found = rows.filter(r => normNik_(r.nik) === nik)[0];
  if (found) {
    if (byAdmin && found.status !== VERIFIED) {
      sh.getRange(found._row, 6, 1, 2).setValues([[VERIFIED, new Date()]]);
      found.status = VERIFIED;
    }
    return {
      ok: true, baru: false, nomor: Number(found.nomor), status: found.status,
      namaCocok: normName_(found.nama) === normName_(nama)
    };
  }
  const nomor = rows.reduce((m, r) => Math.max(m, Number(r.nomor) || 0), 0) + 1;
  const now = new Date();
  const status = byAdmin ? VERIFIED : WAITING;
  sh.appendRow([nomor, now, text_(nik), nama, dept, status, byAdmin ? now : ""]);
  return { ok: true, baru: true, nomor: nomor, status: status, namaCocok: true };
}

// ---- Admin ----
function adminList_() {
  const checkins = rows_(sheet_(CHECKIN_SHEET, CHECKIN_COLUMNS), CHECKIN_COLUMNS).map(publicRow_);
  const winners = rows_(sheet_(WINNER_SHEET, WINNER_COLUMNS), WINNER_COLUMNS).map(publicRow_);
  return { ok: true, checkins: checkins, winners: winners, serverTime: new Date().toISOString() };
}

function findCheckin_(nomor) {
  const sh = sheet_(CHECKIN_SHEET, CHECKIN_COLUMNS);
  const n = Number(nomor);
  return { sh: sh, row: rows_(sh, CHECKIN_COLUMNS).filter(r => Number(r.nomor) === n)[0] };
}

function adminVerify_(p) {
  const status = p.status === WAITING ? WAITING : VERIFIED;
  const f = findCheckin_(p.nomor);
  if (!f.row) return { ok: false, error: "Nomor " + p.nomor + " tidak ditemukan." };
  if (status === WAITING) {
    const won = rows_(sheet_(WINNER_SHEET, WINNER_COLUMNS), WINNER_COLUMNS)
      .some(w => Number(w.nomor) === Number(p.nomor));
    if (won) return { ok: false, error: "Nomor ini sudah menang. Batalkan kemenangannya dulu di tab Rekap." };
  }
  f.sh.getRange(f.row._row, 6, 1, 2).setValues([[status, status === VERIFIED ? new Date() : ""]]);
  return { ok: true, nomor: Number(p.nomor), status: status };
}

// Pengundian dilakukan di browser admin; server memastikan aturannya: peserta sudah terverifikasi,
// satu orang hanya satu hadiah, dan jumlah pemenang per hadiah tidak melebihi stok.
function adminWin_(p) {
  const sesi = clean_(p.sesi), hadiah = clean_(p.hadiah);
  const jumlah = Number(p.jumlah) || 1;
  if (!sesi || !hadiah) return { ok: false, error: "Sesi dan hadiah wajib diisi." };
  const f = findCheckin_(p.nomor);
  if (!f.row) return { ok: false, error: "Nomor " + p.nomor + " tidak ditemukan." };
  if (f.row.status !== VERIFIED) return { ok: false, code: "unverified", error: "Nomor " + p.nomor + " belum terverifikasi." };
  const wsh = sheet_(WINNER_SHEET, WINNER_COLUMNS);
  const winners = rows_(wsh, WINNER_COLUMNS);
  if (winners.some(w => Number(w.nomor) === Number(p.nomor))) {
    return { ok: false, code: "already", error: "Nomor " + p.nomor + " sudah mendapat hadiah." };
  }
  const given = winners.filter(w => clean_(w.sesi) === sesi && clean_(w.hadiah) === hadiah).length;
  if (given >= jumlah) return { ok: false, code: "soldout", error: "Hadiah \"" + hadiah + "\" sudah habis diundi." };
  const row = [new Date(), sesi, hadiah, Number(f.row.nomor), text_(f.row.nik), clean_(f.row.nama), clean_(f.row.departemen)];
  wsh.appendRow(row);
  return { ok: true, winner: { sesi: sesi, hadiah: hadiah, nomor: Number(f.row.nomor), nama: f.row.nama.toString() } };
}

function adminCancel_(p) {
  const wsh = sheet_(WINNER_SHEET, WINNER_COLUMNS);
  const w = rows_(wsh, WINNER_COLUMNS).filter(r => Number(r.nomor) === Number(p.nomor))[0];
  if (!w) return { ok: false, error: "Pemenang dengan nomor " + p.nomor + " tidak ditemukan." };
  wsh.deleteRow(w._row);
  return { ok: true, nomor: Number(p.nomor) };
}
