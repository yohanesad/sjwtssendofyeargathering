// Halaman admin: verifikasi check-in, undian doorprize per sesi, dan rekap.
// Semua data ada di Google Sheet lewat Apps Script; setiap aksi admin mengirim PIN yang dicek di server.
(function () {
  const cfg = window.SITE_CONFIG;
  const prizeCfg = window.PRIZE_CONFIG || { sessions: [] };
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const VERIFIED = "Terverifikasi", WAITING = "Menunggu";
  const PIN_KEY = "sjwtss-admin-pin", SKIP_KEY = "sjwtss-skipped";
  const PLACEHOLDER = "assets/prizes/placeholder.svg";

  const state = {
    pin: "", checkins: [], winners: [], loaded: false,
    tab: "verif", filter: WAITING, query: "",
    sessionId: (prizeCfg.sessions[0] || {}).id, prizeIdx: 0,
    pending: null, spinning: false,
    skipped: new Set(readJson(SKIP_KEY, []))
  };

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "null") || fallback; } catch (e) { return fallback; }
  }
  function saveSkipped() {
    try { localStorage.setItem(SKIP_KEY, JSON.stringify([...state.skipped])); } catch (e) { /* abaikan */ }
  }
  const pad = n => String(n).padStart(3, "0");
  const time = iso => iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "";
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---- Server ----
  // Semua aksi admin lewat satu fungsi database yang memeriksa PIN (lihat supabase/gathering.sql).
  async function api(action, args = {}) {
    const out = await window.Gathering.rpc("gathering_admin", { p_pin: state.pin, p_action: action, p_args: args });
    if (out && out.auth === false) {
      logout(out.error);
      throw new Error(out.error);
    }
    return out;
  }

  function showError(msg) {
    const box = $("#adm-error");
    box.textContent = msg || "";
    box.hidden = !msg;
  }

  // Jika sudah ada permintaan yang berjalan, tunggu hasilnya saja (tidak mengirim dua kali).
  let inflight = null;
  function refresh() {
    if (!inflight) inflight = doRefresh().finally(() => { inflight = null; });
    return inflight;
  }
  async function doRefresh() {
    $("#sync").textContent = "Memuat…";
    try {
      const out = await api("list");
      if (!out.ok) throw new Error(out.error || "Gagal memuat data.");
      state.checkins = out.checkins;
      state.winners = out.winners;
      state.checkinOpen = out.checkinOpen;
      state.loaded = true;
      $("#sync").textContent = "Diperbarui " + time(new Date().toISOString());
      showError("");
      renderAll();
      return true;
    } catch (err) {
      console.error(err);
      $("#sync").textContent = "Gagal memuat";
      if (state.pin) showError("Tidak bisa mengambil data: " + err.message);
      return false;
    }
  }

  // ---- Masuk / keluar ----
  function logout(msg) {
    state.pin = "";
    try { sessionStorage.removeItem(PIN_KEY); } catch (e) { /* abaikan */ }
    $("#app").hidden = true;
    $("#login").hidden = false;
    const st = $("#login-form .status");
    st.className = "status" + (msg ? " err" : "");
    st.textContent = msg || "";
  }

  async function login(pin) {
    state.pin = pin;
    const st = $("#login-form .status"), btn = $("#login-form button");
    btn.disabled = true;
    st.className = "status";
    st.textContent = "Memeriksa…";
    try {
      const out = await api("list");
      if (!out.ok) throw new Error(out.error || "Gagal masuk.");
      try { sessionStorage.setItem(PIN_KEY, pin); } catch (e) { /* abaikan */ }
      state.checkins = out.checkins;
      state.winners = out.winners;
      state.checkinOpen = out.checkinOpen;
      state.loaded = true;
      $("#login").hidden = true;
      $("#app").hidden = false;
      $("#sync").textContent = "Diperbarui " + time(new Date().toISOString());
      st.textContent = "";
      renderAll();
    } catch (err) {
      if (state.pin) { st.className = "status err"; st.textContent = err.message; }
      state.pin = "";
    } finally {
      btn.disabled = false;
    }
  }

  $("#login-form").addEventListener("submit", e => {
    e.preventDefault();
    const pin = $("#pin").value.trim();
    if (pin) login(pin);
  });
  $("#btn-logout").onclick = () => logout("");
  $("#btn-reload").onclick = () => refresh();

  // ---- Tab ----
  $$(".adm-tabs .tab").forEach(b => b.onclick = () => {
    state.tab = b.dataset.tab;
    $$(".adm-tabs .tab").forEach(x => x.classList.toggle("active", x === b));
    ["verif", "undian", "rekap"].forEach(t => { $("#tab-" + t).hidden = t !== state.tab; });
    renderAll();
  });

  // ---- Data turunan ----
  const winnerNos = () => new Set(state.winners.map(w => Number(w.nomor)));
  const session = () => prizeCfg.sessions.find(s => s.id === state.sessionId) || prizeCfg.sessions[0];
  const given = (s, p) => state.winners.filter(w => String(w.sesi) === String(s.id) && w.hadiah === p.name).length;
  function pool() {
    const won = winnerNos();
    return state.checkins.filter(c => c.status === VERIFIED && !won.has(Number(c.nomor)) && !state.skipped.has(Number(c.nomor)));
  }

  function renderAll() {
    if (!state.loaded) return;
    renderStats();
    if (state.tab === "verif") renderVerif();
    if (state.tab === "undian") renderDraw();
    if (state.tab === "rekap") renderRekap();
  }

  // ---- Verifikasi ----
  function renderStats() {
    const open = !!state.checkinOpen;
    $("#open-state").textContent = open ? "DIBUKA" : "DITUTUP";
    $("#open-bar").classList.toggle("is-open", open);
    $("#btn-open").textContent = open ? "Tutup check-in" : "Buka check-in";
    $("#btn-open").className = "btn sm" + (open ? " ghost" : "");
    const ok = state.checkins.filter(c => c.status === VERIFIED).length;
    $("#st-all").textContent = state.checkins.length;
    $("#st-ok").textContent = ok;
    $("#st-wait").textContent = state.checkins.length - ok;
    $("#st-win").textContent = state.winners.length;
  }

  function renderVerif() {
    const q = state.query.toLowerCase().trim();
    const won = winnerNos();
    const list = state.checkins
      .filter(c => !state.filter || c.status === state.filter)
      .filter(c => !q || [pad(c.nomor), String(c.nomor), c.nama, c.nik, c.departemen].some(v => String(v).toLowerCase().includes(q)))
      .sort((a, b) => b.nomor - a.nomor);
    const box = $("#v-list");
    box.textContent = "";
    if (!list.length) {
      box.append(el("p", "empty", q ? "Tidak ada yang cocok dengan pencarian." : state.filter === WAITING ? "Tidak ada yang menunggu verifikasi." : "Belum ada data."));
      return;
    }
    list.slice(0, 300).forEach(c => {
      const row = el("div", "person" + (c.status === VERIFIED ? " is-ok" : ""));
      row.append(el("b", "p-no", pad(c.nomor)));
      const info = el("div", "p-info");
      info.append(el("strong", "", c.nama), el("small", "", `NIK ${c.nik} · ${c.departemen || "-"} · ${time(c.waktu)}`));
      if (!c.terdaftar) info.append(el("span", "tag warn", "Di luar daftar karyawan, cek kartu/ID"));
      row.append(info);
      if (won.has(Number(c.nomor))) {
        row.append(el("span", "tag win", "Pemenang"));
      } else if (c.status === VERIFIED) {
        const b = el("button", "btn ghost sm", "Batalkan");
        b.onclick = () => verify(c, WAITING, b);
        row.append(el("span", "tag ok", "✓"), b);
      } else {
        const del = el("button", "btn ghost sm", "Hapus");
        del.title = "Hapus check-in yang salah isi (HP peserta bisa dipakai check-in ulang)";
        del.onclick = () => removeCheckin(c, del);
        const b = el("button", "btn sm", "Verifikasi");
        b.onclick = () => verify(c, VERIFIED, b);
        row.append(del, b);
      }
      box.append(row);
    });
    if (list.length > 300) box.append(el("p", "empty", `Menampilkan 300 dari ${list.length}. Persempit dengan pencarian.`));
  }

  async function verify(c, status, btn) {
    btn.disabled = true;
    try {
      const out = await api("verify", { nomor: c.nomor, status });
      if (!out.ok) throw new Error(out.error);
      c.status = status;
      renderStats();
      renderVerif();
    } catch (err) {
      btn.disabled = false;
      alert("Gagal: " + err.message);
    }
  }

  async function removeCheckin(c, btn) {
    if (!confirm(`Hapus check-in ${pad(c.nomor)} ${c.nama} (NIK ${c.nik})? Nomor ini hilang dan HP peserta bisa dipakai check-in ulang.`)) return;
    btn.disabled = true;
    try {
      const out = await api("delete", { nomor: c.nomor });
      if (!out.ok) throw new Error(out.error);
      state.checkins = state.checkins.filter(x => x.nomor !== c.nomor);
      state.skipped.delete(Number(c.nomor));
      saveSkipped();
      renderStats();
      renderVerif();
    } catch (err) {
      btn.disabled = false;
      alert("Gagal: " + err.message);
    }
  }

  $("#v-search").addEventListener("input", e => { state.query = e.target.value; renderVerif(); });
  $$(".v-filter .tab").forEach(b => b.onclick = () => {
    state.filter = b.dataset.filter;
    $$(".v-filter .tab").forEach(x => x.classList.toggle("active", x === b));
    renderVerif();
  });

  $("#manual-form").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, st = $(".status", f), btn = $("button[type=submit]", f);
    const d = Object.fromEntries(new FormData(f));
    d.nik = d.nik.replace(/\s+/g, "").toUpperCase();
    d.member_id = manualMember ? manualMember.id : "";
    btn.disabled = true;
    st.className = "status";
    st.textContent = "Menyimpan…";
    try {
      const out = await api("checkin", d);
      if (!out.ok) throw new Error(out.error);
      st.className = "status ok";
      st.textContent = out.baru
        ? `Tersimpan dengan nomor ${pad(out.nomor)} dan langsung terverifikasi.`
        : `NIK ini sudah terdaftar dengan nomor ${pad(out.nomor)}; status sekarang terverifikasi.` + (out.namaCocok ? "" : " Nama yang tersimpan berbeda, cek di daftar.");
      f.reset();
      manualMember = null;
      $("#m-dept").readOnly = false;
      refresh();
    } catch (err) {
      st.className = "status err";
      st.textContent = "Gagal: " + err.message;
    } finally {
      btn.disabled = false;
    }
  });

  let manualMember = null;
  window.Gathering.memberSearch($("#m-nama"), $("#m-sugg"), {
    onPick(m) { manualMember = m; $("#m-dept").value = m.departemen; $("#m-dept").readOnly = true; },
    onEdit() { if (manualMember) { manualMember = null; $("#m-dept").value = ""; $("#m-dept").readOnly = false; } }
  });

  $("#btn-open").onclick = async () => {
    const btn = $("#btn-open"), open = !state.checkinOpen;
    if (!open && !confirm("Tutup check-in? Peserta tidak bisa check-in lewat QR sampai dibuka lagi.")) return;
    btn.disabled = true;
    try {
      const out = await api("set_open", { open });
      if (!out.ok) throw new Error(out.error);
      state.checkinOpen = out.checkinOpen;
      renderStats();
    } catch (err) {
      alert("Gagal: " + err.message);
    } finally {
      btn.disabled = false;
    }
  };

  $("#btn-reset").onclick = async () => {
    const msg = $("#reset-msg");
    const typed = prompt(`Ini menghapus ${state.checkins.length} check-in dan ${state.winners.length} pemenang. Ketik HAPUS untuk melanjutkan.`);
    if (typed === null) return;
    if (typed.trim() !== "HAPUS") { msg.className = "status err"; msg.textContent = "Dibatalkan: konfirmasi tidak cocok."; return; }
    try {
      const out = await api("reset", { konfirmasi: "HAPUS" });
      if (!out.ok) throw new Error(out.error);
      state.skipped.clear();
      saveSkipped();
      msg.className = "status ok";
      msg.textContent = `${out.dihapus} data check-in dan semua pemenang dihapus.`;
      refresh();
    } catch (err) {
      msg.className = "status err";
      msg.textContent = "Gagal: " + err.message;
    }
  };

  // ---- Undian ----
  function randInt(n) {
    // Angka acak kriptografis tanpa bias modulo.
    const max = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= max);
    return buf[0] % n;
  }

  function currentPrize() {
    const s = session();
    return s && s.prizes[state.prizeIdx];
  }

  function setPrizeImage(img, p) {
    img.onerror = () => { img.onerror = null; img.src = PLACEHOLDER; };
    img.src = (p && p.image) || PLACEHOLDER;
    img.alt = p ? p.name : "";
  }

  function renderDraw() {
    const s = session();
    if (!s) return;
    const locked = state.spinning || !!state.pending;
    // Tab sesi
    const tabs = $("#sess-tabs");
    tabs.textContent = "";
    prizeCfg.sessions.forEach(x => {
      const left = x.prizes.reduce((n, p) => n + Math.max(0, p.qty - given(x, p)), 0);
      const b = el("button", "tab" + (x.id === s.id ? " active" : ""), `${x.title} · ${x.subtitle} (${left})`);
      b.disabled = locked;
      b.onclick = () => { state.sessionId = x.id; state.prizeIdx = firstOpenPrize(x); clearRoll(); renderDraw(); };
      tabs.append(b);
    });
    // Daftar hadiah
    const list = $("#prize-list");
    list.textContent = "";
    s.prizes.forEach((p, i) => {
      const left = Math.max(0, p.qty - given(s, p));
      const b = el("button", "prize" + (i === state.prizeIdx ? " active" : "") + (left ? "" : " done"));
      const img = el("img");
      img.loading = "lazy";
      setPrizeImage(img, p);
      const t = el("span", "", p.name);
      b.append(img, t, el("small", "", left ? `sisa ${left}/${p.qty}` : "habis"));
      b.disabled = locked;
      b.onclick = () => { state.prizeIdx = i; clearRoll(); renderDraw(); };
      list.append(b);
    });
    // Panggung
    const p = currentPrize();
    const left = p ? Math.max(0, p.qty - given(s, p)) : 0;
    $("#stage-sess").textContent = `${s.title} · ${s.subtitle}`;
    setPrizeImage($("#prize-img"), p);
    $("#prize-name").textContent = p ? p.name : "-";
    $("#prize-left").textContent = p ? (left ? `Sisa ${left} dari ${p.qty}` : "Hadiah ini sudah habis diundi") : "";
    const n = pool().length;
    $("#pool").textContent = `Peserta yang bisa diundi: ${n}`;
    $("#btn-spin").hidden = !!state.pending;
    $("#btn-spin").disabled = state.spinning || !left || !n;
    $("#btn-accept").hidden = !state.pending;
    $("#btn-redraw").hidden = !state.pending;
    // Pemenang sesi ini
    const wl = $("#sess-winners");
    wl.textContent = "";
    state.winners.filter(w => String(w.sesi) === String(s.id)).forEach(w => {
      const li = el("li");
      li.append(el("b", "", pad(w.nomor)), document.createTextNode(` ${w.nama} · ${w.hadiah}`));
      wl.append(li);
    });
    if (!wl.children.length) wl.append(el("li", "empty", "Belum ada."));
    // Dilewati
    const byNo = new Map(state.checkins.map(c => [Number(c.nomor), c]));
    $("#skip-box").hidden = !state.skipped.size;
    const sl = $("#skip-list");
    sl.textContent = "";
    state.skipped.forEach(no => {
      const c = byNo.get(no);
      const chip = el("button", "chip", `${pad(no)} ${c ? c.nama : ""} ↺`);
      chip.title = "Kembalikan ke daftar undian";
      chip.disabled = locked;
      chip.onclick = () => { state.skipped.delete(no); saveSkipped(); renderDraw(); };
      sl.append(chip);
    });
  }

  function firstOpenPrize(s) {
    const i = s.prizes.findIndex(p => p.qty - given(s, p) > 0);
    return i < 0 ? 0 : i;
  }

  function clearRoll() {
    $("#roll").className = "roll";
    $("#roll-no").textContent = "???";
    $("#roll-name").textContent = "Siap diundi";
    $("#roll-dept").textContent = "";
    $("#stage-msg").textContent = "";
  }

  function showPerson(c, cls) {
    $("#roll").className = "roll " + (cls || "");
    $("#roll-no").textContent = pad(c.nomor);
    $("#roll-name").textContent = c.nama;
    $("#roll-dept").textContent = c.departemen || "";
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function spin() {
    if (state.spinning || state.pending) return;
    state.spinning = true;
    const msg = $("#stage-msg");
    msg.className = "status stage-msg";
    msg.textContent = "Mengambil data terbaru…";
    renderDraw();
    const fresh = await refresh();
    if (!fresh) {
      state.spinning = false;
      msg.className = "status stage-msg err";
      msg.textContent = "Gagal mengambil data terbaru. Cek internet lalu putar lagi.";
      renderDraw();
      return;
    }
    const s = session(), p = currentPrize();
    const candidates = pool();
    if (!p || p.qty - given(s, p) <= 0) {
      state.spinning = false;
      msg.textContent = "Hadiah ini sudah habis. Pilih hadiah lain.";
      renderDraw();
      return;
    }
    if (!candidates.length) {
      state.spinning = false;
      msg.textContent = "Tidak ada peserta terverifikasi yang belum menang.";
      renderDraw();
      return;
    }
    msg.textContent = "";
    const pick = candidates[randInt(candidates.length)];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduce && candidates.length > 1) {
      // Animasi: nama berganti cepat lalu melambat sampai berhenti di pemenang yang sudah ditentukan.
      const steps = 34;
      for (let i = 0; i < steps; i++) {
        showPerson(candidates[randInt(candidates.length)], "rolling");
        await sleep(40 + Math.pow(i / steps, 3) * 320);
      }
    }
    showPerson(pick, "winner");
    state.pending = { checkin: pick, sesi: s.id, prize: p };
    state.spinning = false;
    renderDraw();
  }

  async function accept() {
    const pend = state.pending;
    if (!pend) return;
    const btn = $("#btn-accept"), msg = $("#stage-msg");
    btn.disabled = true;
    $("#btn-redraw").disabled = true;
    msg.className = "status stage-msg";
    msg.textContent = "Menyimpan…";
    try {
      const out = await api("win", { nomor: pend.checkin.nomor, sesi: pend.sesi, hadiah: pend.prize.name, jumlah: pend.prize.qty });
      if (!out.ok) {
        state.pending = null;
        clearRoll();
        msg.className = "status stage-msg err";
        msg.textContent = out.error + (out.code === "soldout" ? "" : " Silakan putar lagi.");
        await refresh();
        return;
      }
      state.winners.push({ waktu: new Date().toISOString(), sesi: pend.sesi, hadiah: pend.prize.name, nomor: pend.checkin.nomor, nik: pend.checkin.nik, nama: pend.checkin.nama, departemen: pend.checkin.departemen });
      state.pending = null;
      msg.className = "status stage-msg ok";
      msg.textContent = `Tersimpan: ${pad(pend.checkin.nomor)} ${pend.checkin.nama} mendapat ${pend.prize.name}.`;
      const s = session();
      if (pend.prize.qty - given(s, pend.prize) <= 0) state.prizeIdx = firstOpenPrize(s);
      renderAll();
    } catch (err) {
      msg.className = "status stage-msg err";
      msg.textContent = "Belum tersimpan (" + err.message + "). Tekan Sah lagi.";
    } finally {
      btn.disabled = false;
      $("#btn-redraw").disabled = false;
    }
  }

  function redraw() {
    const pend = state.pending;
    if (!pend) return;
    state.skipped.add(Number(pend.checkin.nomor));
    saveSkipped();
    state.pending = null;
    clearRoll();
    spin();
  }

  $("#btn-spin").onclick = spin;
  $("#btn-accept").onclick = accept;
  $("#btn-redraw").onclick = redraw;
  $("#btn-fs").onclick = () => {
    const st = $("#stage");
    if (document.fullscreenElement) document.exitFullscreen();
    else if (st.requestFullscreen) st.requestFullscreen().catch(() => {});
  };
  document.addEventListener("fullscreenchange", () => {
    $("#btn-fs").textContent = document.fullscreenElement ? "Keluar layar penuh" : "Layar penuh";
  });

  // ---- Rekap ----
  function renderRekap() {
    const box = $("#rekap-sessions");
    box.textContent = "";
    prizeCfg.sessions.forEach(s => {
      const card = el("div", "card");
      const ws = state.winners.filter(w => String(w.sesi) === String(s.id));
      const total = s.prizes.reduce((n, p) => n + p.qty, 0);
      const h = el("h3", "", `${s.title} · ${s.subtitle} `);
      h.append(el("span", "count", `${ws.length}/${total}`));
      card.append(h);
      if (!ws.length) card.append(el("p", "empty", "Belum ada pemenang."));
      const ol = el("ol", "win-list");
      ws.forEach(w => {
        const li = el("li", "rekap-row");
        const info = el("div", "p-info");
        info.append(el("strong", "", `${pad(w.nomor)} · ${w.nama}`), el("small", "", `${w.hadiah} · ${w.departemen || "-"} · ${time(w.waktu)}`));
        const b = el("button", "btn ghost sm", "Batalkan");
        b.onclick = () => cancelWin(w, b);
        li.append(info, b);
        ol.append(li);
      });
      card.append(ol);
      box.append(card);
    });
    const cons = consolation();
    $("#cons-name").textContent = (prizeCfg.consolation || "voucher").toLowerCase();
    $("#cons-count").textContent = cons.length;
    const cl = $("#cons-list");
    cl.textContent = "";
    cons.forEach(c => {
      const li = el("li");
      li.append(el("b", "", pad(c.nomor)), document.createTextNode(` ${c.nama} · ${c.departemen || "-"}`));
      cl.append(li);
    });
    if (!cons.length) cl.append(el("li", "empty", "Belum ada."));
  }

  function consolation() {
    const won = winnerNos();
    return state.checkins.filter(c => c.status === VERIFIED && !won.has(Number(c.nomor))).sort((a, b) => a.nomor - b.nomor);
  }

  async function cancelWin(w, btn) {
    if (!confirm(`Batalkan kemenangan ${pad(w.nomor)} ${w.nama} (${w.hadiah})? Hadiahnya kembali bisa diundi.`)) return;
    btn.disabled = true;
    try {
      const out = await api("cancel", { nomor: w.nomor });
      if (!out.ok) throw new Error(out.error);
      await refresh();
    } catch (err) {
      btn.disabled = false;
      alert("Gagal: " + err.message);
    }
  }

  function download(name, rows) {
    const csv = "﻿" + rows.map(r => r.map(v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $("#btn-csv-win").onclick = () => {
    const title = id => (prizeCfg.sessions.find(s => String(s.id) === String(id)) || {}).title || id;
    download("pemenang-doorprize.csv", [["Sesi", "Hadiah", "Nomor", "Nama", "NIK", "Departemen", "Waktu"]]
      .concat(state.winners.map(w => [title(w.sesi), w.hadiah, pad(w.nomor), w.nama, w.nik, w.departemen, w.waktu])));
  };
  $("#btn-csv-cons").onclick = () => {
    download("penerima-voucher.csv", [["Nomor", "Nama", "NIK", "Departemen"]]
      .concat(consolation().map(c => [pad(c.nomor), c.nama, c.nik, c.departemen])));
  };
  $("#btn-copy-cons").onclick = async () => {
    const text = ["Nomor\tNama\tNIK\tDepartemen"].concat(consolation().map(c => [pad(c.nomor), c.nama, c.nik, c.departemen].join("\t"))).join("\n");
    const m = $("#cons-msg");
    try { await navigator.clipboard.writeText(text); m.textContent = "Tersalin. Tempel di Sheet atau chat."; }
    catch (e) { m.textContent = "Browser menolak menyalin; pakai Unduh CSV."; }
  };

  // ---- Mulai ----
  $("#dummy-banner").hidden = !prizeCfg.dummy;
  // Muat ulang otomatis supaya check-in baru dan verifikasi dari HP tim lain ikut tampil.
  setInterval(() => {
    if (!state.pin || document.hidden || state.spinning || state.pending) return;
    refresh();
  }, 15000);
  let savedPin = "";
  try { savedPin = sessionStorage.getItem(PIN_KEY) || ""; } catch (e) { /* abaikan */ }
  if (savedPin) login(savedPin);
})();
