(function () {
  const cfg = window.SITE_CONFIG, S = window.SURVEY;
  const $ = (s, el = document) => el.querySelector(s);
  const form = $("#survey"), status = $(".status", form), btn = $("button[type=submit]", form);

  document.querySelectorAll("[data-bind]").forEach(el => { el.textContent = cfg[el.dataset.bind] || ""; });

  // Tanda "sudah mengisi" hanya disimpan di browser ini, tanpa data pribadi. Bisa gagal di mode privat, jadi dibungkus try.
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(S.id) || "null"); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(S.id, JSON.stringify(v)); } catch (e) { /* abaikan */ } },
    clear() { try { localStorage.removeItem(S.id); } catch (e) { /* abaikan */ } }
  };

  // ---- Membuat pilihan dari data/survey.js ----
  function radio(name, value, text, required) {
    const l = document.createElement("label");
    l.className = "opt-row";
    const i = document.createElement("input");
    i.type = "radio"; i.name = name; i.value = value; i.required = !!required;
    l.append(i, " " + text);
    return l;
  }

  function question(key, text, hint) {
    const fs = document.createElement("fieldset");
    fs.className = "q";
    const lg = document.createElement("legend");
    lg.append(text + " ");
    const star = document.createElement("span"); star.className = "req"; star.textContent = "*";
    lg.append(star);
    fs.append(lg);
    if (hint) {
      const h = document.createElement("p"); h.className = "hint"; h.textContent = hint;
      fs.append(h);
    }
    return fs;
  }

  const deptOpts = $("#dept-opts");
  S.departemen.concat(["Lainnya", "Tidak ingin menyebutkan"]).forEach((d, i) => deptOpts.append(radio("departemen", d, d, i === 0)));

  S.kehadiran.forEach((k, i) => $("#hadir-opts").append(radio("kehadiran", k.value, k.label, i === 0)));

  S.shift.forEach(q => {
    const fs = question(q.key, q.q);
    S.shiftSkala.forEach((o, i) => fs.append(radio(q.key, o, o, i === 0)));
    $("#shift-qs").append(fs);
  });

  S.alasan.forEach(a => { const o = document.createElement("option"); o.textContent = a; $("#s-alasan").append(o); });

  $("#skala-min").textContent = "= " + S.skala.min;
  $("#skala-max").textContent = "= " + S.skala.max;
  S.nilai.forEach(q => {
    const fs = question(q.key, q.q, q.hint);
    const row = document.createElement("div");
    row.className = "scale";
    for (let n = 1; n <= 5; n++) {
      const l = document.createElement("label");
      const i = document.createElement("input");
      i.type = "radio"; i.name = q.key; i.value = String(n); i.required = n === 1;
      i.setAttribute("aria-label", `${n}${n === 1 ? " (" + S.skala.min + ")" : n === 5 ? " (" + S.skala.max + ")" : ""}`);
      const b = document.createElement("span"); b.textContent = n;
      l.append(i, b);
      row.append(l);
    }
    const ends = document.createElement("div");
    ends.className = "scale-ends";
    ends.innerHTML = "<span></span><span></span>";
    ends.children[0].textContent = S.skala.min; ends.children[1].textContent = S.skala.max;
    fs.append(row, ends);
    $("#nilai-qs").append(fs);
  });

  // ---- Bagian yang muncul sesuai jawaban ----
  // Fieldset yang disembunyikan juga dinonaktifkan, sehingga isinya tidak divalidasi dan tidak ikut terkirim.
  function showGroup(id, on) { const g = $(id); g.hidden = !on; g.disabled = !on; }
  function syncBranches() {
    const h = (form.elements.kehadiran.value || "");
    showGroup("#g-hadir", h === "Ya");
    showGroup("#g-shift", h === "Tidak, bekerja shift" && S.shift.length > 0);
    showGroup("#g-tidak", h === "Tidak");
    const lain = form.elements.departemen.value === "Lainnya";
    const dl = $("#dept-lain");
    dl.hidden = !lain; dl.disabled = !lain; dl.required = lain;
  }
  form.addEventListener("change", syncBranches);

  // Satu kata: tanpa spasi di tengah. Spasi di awal/akhir dibuang saat dikirim.
  const kata = $("#s-kata");
  kata.addEventListener("input", () => {
    kata.setCustomValidity(/\s/.test(kata.value.trim()) ? "Cukup satu kata ya, tanpa spasi." : "");
  });

  // ---- Kirim ----
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (!form.checkValidity()) {
      const bad = form.querySelector(":invalid:not(fieldset)");
      status.className = "status err";
      status.textContent = "Masih ada pertanyaan wajib (*) yang belum diisi.";
      if (bad) {
        const box = bad.closest(".q, fieldset, label") || bad;
        box.scrollIntoView({ block: "center", behavior: "smooth" });
        setTimeout(() => bad.reportValidity(), 350);
      }
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    Object.keys(data).forEach(k => { data[k] = String(data[k]).trim(); });
    if (data.departemen === "Lainnya" && data.departemen_lain) data.departemen = "Lainnya: " + data.departemen_lain;
    delete data.departemen_lain;
    data.tipe = "survey";

    btn.disabled = true;
    status.className = "status"; status.textContent = "Mengirim…";
    try {
      if (cfg.formEndpoint) {
        const res = await fetch(cfg.formEndpoint, { method: "POST", body: new URLSearchParams(data) });
        const out = await res.json();
        if (!out.ok) throw new Error(out.error || "server menolak");
      } else {
        const key = "sjwtss-demo-submissions";
        const list = JSON.parse(localStorage.getItem(key) || "[]");
        list.push(data); localStorage.setItem(key, JSON.stringify(list));
      }
      store.set({ done: true, kata: data.satu_kata || "" });
      form.reset(); syncBranches();
      status.textContent = "";
      showThanks(true);
    } catch (err) {
      console.error(err);
      status.className = "status err";
      status.textContent = "Gagal mengirim, jawabanmu belum tersimpan. Periksa koneksi lalu coba lagi.";
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Halaman terima kasih + foto ----
  const lb = $("#lightbox");
  lb.onclick = () => { lb.hidden = true; };
  document.addEventListener("keydown", e => { if (e.key === "Escape") lb.hidden = true; });
  const thumb = src => `/.netlify/images?url=${encodeURIComponent("/" + src)}&w=720`;

  let photosLoaded = false;
  function loadPhotos() {
    if (photosLoaded) return;
    photosLoaded = true;
    const url = (cfg.photosUrl || "").trim();
    $("#photos-link-wrap").hidden = !url;
    if (url) $("#photos-link").href = url;
    const year = String(new Date(cfg.eventStart).getFullYear());
    fetch("data/gallery.json", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then(g => {
        const files = (g && g[year]) || [];
        const grid = $("#photos-grid");
        grid.hidden = !files.length;
        grid.replaceChildren(...files.map(f => {
          const src = `assets/photos/${year}/${f}`;
          const b = document.createElement("button");
          b.type = "button";
          b.setAttribute("aria-label", "Perbesar foto");
          const img = new Image();
          img.loading = "lazy"; img.alt = `Gathering ${year}`;
          let tried = false;
          img.onerror = () => { if (!tried) { tried = true; img.src = src; } };
          img.src = thumb(src);
          b.append(img);
          b.onclick = () => { $("img", lb).src = src; lb.hidden = false; };
          return b;
        }));
        $("#photos-pending").hidden = !!(url || files.length);
      });
  }

  function showThanks(focus) {
    const st = store.get() || {};
    $("#survey-form-wrap").hidden = true;
    const t = $("#thanks");
    t.hidden = false;
    const w = $("#your-word");
    w.hidden = !st.kata;
    $("b", w).textContent = st.kata || "";
    loadPhotos();
    window.scrollTo(0, 0);
    if (focus) t.focus({ preventScroll: true });
  }

  $("#again").onclick = () => {
    store.clear();
    $("#thanks").hidden = true;
    $("#survey-form-wrap").hidden = false;
    window.scrollTo(0, 0);
  };

  syncBranches();
  if (store.get()) showThanks(false);
})();
