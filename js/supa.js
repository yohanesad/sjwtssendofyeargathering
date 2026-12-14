// Penghubung ke Supabase (check-in & undian) dan kolom pencarian nama karyawan.
// Kunci yang dipakai adalah kunci "publishable": memang aman ditaruh di halaman web.
// Data hanya bisa diakses lewat fungsi database yang aturannya ada di supabase/gathering.sql.
window.Gathering = (function () {
  const cfg = window.SITE_CONFIG;

  async function rpc(fn, args) {
    if (!cfg.supabaseUrl || !cfg.supabaseKey) throw new Error("supabaseUrl/supabaseKey di data/config.js belum diisi.");
    let res;
    try {
      res = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: cfg.supabaseKey, "Content-Type": "application/json" },
        body: JSON.stringify(args || {})
      });
    } catch (e) {
      throw new Error("Tidak tersambung ke server. Cek koneksi internet.");
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error((body && body.message) || `Server menolak (${res.status}).`);
    return body;
  }

  // Saran nama dari daftar karyawan saat mengetik. onPick(member) dipanggil saat nama dipilih,
  // onEdit() saat isian nama diubah lagi (pilihan sebelumnya batal).
  function memberSearch(input, list, { onPick, onEdit }) {
    let timer = 0, seq = 0;
    const hide = () => { list.hidden = true; list.textContent = ""; input.setAttribute("aria-expanded", "false"); };
    input.setAttribute("autocomplete", "off");
    input.setAttribute("aria-expanded", "false");
    input.addEventListener("input", () => {
      onEdit && onEdit();
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { seq++; hide(); return; }
      timer = setTimeout(async () => {
        const my = ++seq;
        let rows = [];
        try { rows = await rpc("gathering_member_search", { q }); } catch (e) { rows = []; }
        if (my !== seq) return;
        list.textContent = "";
        rows.forEach(m => {
          const li = document.createElement("li");
          const b = document.createElement("button");
          b.type = "button";
          b.setAttribute("role", "option");
          const n = document.createElement("strong"); n.textContent = m.nama;
          const d = document.createElement("small"); d.textContent = m.departemen;
          b.append(n, d);
          b.addEventListener("click", () => { input.value = m.nama; hide(); onPick(m); });
          li.append(b);
          list.append(li);
        });
        const none = document.createElement("li");
        none.className = "sugg-none";
        none.textContent = rows.length ? "Bukan salah satu di atas? Lanjutkan isi manual." : "Tidak ada di daftar. Lanjutkan isi manual.";
        list.append(none);
        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }, 250);
    });
    input.addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
    input.addEventListener("blur", () => setTimeout(hide, 250));
    return { hide };
  }

  return { rpc, memberSearch };
})();
