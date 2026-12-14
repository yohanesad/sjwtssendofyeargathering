// Halaman check-in di lokasi (dibuka dari QR). Mengirim nama, NIK, departemen ke Apps Script,
// lalu menampilkan nomor undian untuk diverifikasi tim pendaftaran. Data disimpan di browser supaya
// tiket tetap tampil saat halaman dibuka lagi.
(function () {
  const cfg = window.SITE_CONFIG;
  const $ = s => document.querySelector(s);
  const KEY = "sjwtss-checkin-2026";
  const VERIFIED = "Terverifikasi";

  document.querySelectorAll("[data-bind]").forEach(el => { el.textContent = cfg[el.dataset.bind] || ""; });

  const form = $("#ci-form"), ticket = $("#ci-ticket");
  const formStatus = $(".status", form);

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }
  function save(t) {
    try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) { /* mode privat: tiket tetap tampil di layar */ }
  }

  async function send(data) {
    if (!cfg.formEndpoint) throw new Error("Server belum disambungkan.");
    const res = await fetch(cfg.formEndpoint, { method: "POST", body: new URLSearchParams({ tipe: "checkin", ...data }) });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || "Server menolak.");
    if (!out.nomor) throw new Error("Server belum mendukung check-in (Apps Script versi lama).");
    return out;
  }

  function show(t) {
    form.hidden = true;
    ticket.hidden = false;
    $("#t-nomor").textContent = String(t.nomor).padStart(3, "0");
    $("#t-nama").textContent = t.nama;
    $("#t-nik").textContent = "NIK " + t.nik;
    $("#t-dept").textContent = t.departemen;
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
      departemen: raw.departemen.replace(/\s+/g, " ").trim()
    };
    if (!data.nama || !data.nik || !data.departemen) {
      formStatus.className = "status err";
      formStatus.textContent = "Nama, NIK, dan departemen wajib diisi.";
      return;
    }
    btn.disabled = true;
    formStatus.className = "status";
    formStatus.textContent = "Mengirim…";
    try {
      const out = await send(data);
      const t = { ...data, nomor: out.nomor, status: out.status, namaCocok: out.namaCocok };
      save(t);
      formStatus.textContent = "";
      show(t);
      window.scrollTo(0, 0);
    } catch (err) {
      console.error(err);
      formStatus.className = "status err";
      formStatus.textContent = "Gagal check-in: " + err.message + " Coba lagi, atau minta tim pendaftaran mencatat manual.";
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
      const out = await send({ nama: t.nama, nik: t.nik, departemen: t.departemen });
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
    if (!confirm("Hapus tiket di HP ini dan check-in dengan nama lain? Nomor undian yang sudah terdaftar tetap tersimpan di panitia.")) return;
    try { localStorage.removeItem(KEY); } catch (e) { /* abaikan */ }
    form.reset();
    ticket.hidden = true;
    form.hidden = false;
    $("#t-status-msg").textContent = "";
    $("#ci-nama").focus();
  };

  const saved = load();
  if (saved && saved.nomor) show(saved);
})();
