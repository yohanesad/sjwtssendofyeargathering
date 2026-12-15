// Halaman check-in di lokasi (dibuka dari QR). Peserta memilih namanya dari daftar karyawan
// (departemen terisi otomatis), mengisi NIK, lalu mendapat nomor undian untuk diverifikasi tim pendaftaran.
// Tiket disimpan di browser supaya tetap tampil saat halaman dibuka lagi.
(function () {
  const cfg = window.SITE_CONFIG;
  const G = window.Gathering;
  const $ = s => document.querySelector(s);
  const KEY = "sjwtss-checkin-2026";
  const DEVICE_KEY = "sjwtss-device-2026";
  const VERIFIED = "Terverifikasi";

  document.querySelectorAll("[data-bind]").forEach(el => { el.textContent = cfg[el.dataset.bind] || ""; });

  const form = $("#ci-form"), ticket = $("#ci-ticket");
  const formStatus = $(".status", form);
  const nameInput = $("#ci-nama"), deptInput = $("#ci-dept"), hint = $("#ci-name-hint");
  let member = null;

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }
  // Penanda acak untuk HP/browser ini. Server menolak check-in kedua dari HP yang sama (satu HP satu orang).
  function deviceId() {
    let id = "";
    try { id = localStorage.getItem(DEVICE_KEY) || ""; } catch (e) { /* abaikan */ }
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join(""));
      try { localStorage.setItem(DEVICE_KEY, id); } catch (e) { /* mode privat: berlaku selama halaman terbuka */ }
    }
    return id;
  }
  const DEVICE = deviceId();

  function save(t) {
    try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) { /* mode privat: tiket tetap tampil di layar */ }
  }

  G.memberSearch(nameInput, $("#ci-sugg"), {
    onPick(m) {
      member = m;
      deptInput.value = m.departemen;
      deptInput.readOnly = true;
      hint.textContent = "✓ Ada di daftar karyawan. Tinggal isi NIK.";
      hint.className = "field-hint ok";
      $("#ci-nik").focus();
    },
    onEdit() {
      if (!member) return;
      member = null;
      deptInput.value = "";
      deptInput.readOnly = false;
      hint.textContent = "Ketik minimal 2 huruf lalu pilih namamu dari daftar.";
      hint.className = "field-hint";
    }
  });

  async function send(data) {
    const out = await G.rpc("gathering_checkin", {
      p_nik: data.nik, p_nama: data.nama, p_departemen: data.departemen, p_member_id: data.member_id || null,
      p_device_id: DEVICE
    });
    if (!out || !out.ok) throw new Error((out && out.error) || "Server menolak.");
    return out;
  }

  function show(t) {
    form.hidden = true;
    ticket.hidden = false;
    $("#t-nomor").textContent = String(t.nomor).padStart(3, "0");
    $("#t-nama").textContent = t.nama;
    $("#t-nik").textContent = "NIK " + t.nik;
    $("#t-dept").textContent = t.departemen || "-";
    const ok = t.status === VERIFIED;
    const badge = $("#t-status");
    badge.textContent = ok ? "Terverifikasi ✓" : "Menunggu verifikasi";
    badge.className = "badge " + (ok ? "ok" : "wait");
    $("#t-help").textContent = ok
      ? "Kamu sudah masuk daftar undian doorprize. Simpan nomor ini dan selamat bersenang-senang!"
      : "Tunjukkan layar ini ke tim pendaftaran untuk dicocokkan. Setelah diverifikasi, nomormu ikut diundi.";
    const warn = $("#t-warn");
    warn.hidden = t.namaCocok !== false;
    warn.textContent = "NIK ini sudah check-in sebelumnya dengan nama yang berbeda. Hubungi tim pendaftaran.";
    ticket.classList.toggle("verified", ok);
  }

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = $("button[type=submit]", form);
    const raw = Object.fromEntries(new FormData(form));
    const data = {
      nama: raw.nama.replace(/\s+/g, " ").trim(),
      nik: raw.nik.replace(/\s+/g, "").toUpperCase(),
      departemen: raw.departemen.replace(/\s+/g, " ").trim(),
      member_id: member ? member.id : null
    };
    if (!data.nama || !data.nik || !data.departemen) {
      formStatus.className = "status err";
      formStatus.textContent = "Nama, departemen, dan NIK wajib diisi.";
      return;
    }
    btn.disabled = true;
    formStatus.className = "status";
    formStatus.textContent = "Mengirim…";
    try {
      const out = await send(data);
      const t = {
        ...data, nama: out.nama || data.nama, departemen: out.departemen || data.departemen,
        nomor: out.nomor, status: out.status, namaCocok: out.namaCocok
      };
      save(t);
      formStatus.textContent = "";
      show(t);
      window.scrollTo(0, 0);
    } catch (err) {
      formStatus.className = "status err";
      formStatus.textContent = "Gagal check-in: " + err.message;
    } finally {
      btn.disabled = false;
    }
  });

  $("#t-refresh").onclick = async () => {
    const t = load();
    const msg = $("#t-status-msg"), btn = $("#t-refresh");
    if (!t) return;
    btn.disabled = true;
    msg.className = "status";
    msg.textContent = "Memeriksa…";
    try {
      const out = await send(t);
      Object.assign(t, { nomor: out.nomor, status: out.status, namaCocok: out.namaCocok });
      save(t);
      show(t);
      msg.textContent = "Status diperbarui " + new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) + ".";
    } catch (err) {
      msg.className = "status err";
      msg.textContent = "Gagal memeriksa: " + err.message;
    } finally {
      btn.disabled = false;
    }
  };

  $("#t-other").onclick = () => {
    if (!confirm("Satu HP hanya bisa dipakai check-in untuk satu orang. Isi ulang hanya bisa setelah tim pendaftaran menghapus check-in lamamu. Lanjutkan?")) return;
    try { localStorage.removeItem(KEY); } catch (e) { /* abaikan */ }
    form.reset();
    member = null;
    deptInput.readOnly = false;
    hint.textContent = "Ketik minimal 2 huruf lalu pilih namamu dari daftar.";
    hint.className = "field-hint";
    ticket.hidden = true;
    form.hidden = false;
    $("#t-status-msg").textContent = "";
    nameInput.focus();
  };

  const saved = load();
  if (saved && saved.nomor) show(saved);
})();
