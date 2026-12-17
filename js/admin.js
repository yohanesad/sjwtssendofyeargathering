// Halaman admin: verifikasi check-in, undian doorprize per sesi, dan rekap.
// Data ada di Supabase (schema gathering); setiap aksi admin mengirim PIN yang dicek di database.
(function () {
  const cfg = window.SITE_CONFIG;
  const clone = o => JSON.parse(JSON.stringify(o));
  // Daftar hadiah: versi di database (diedit di tab Pengaturan) bila sudah pernah disimpan,
  // kalau belum memakai bawaan data/prizes.js.
  const DEFAULT_CFG = clone(window.PRIZE_CONFIG || { sessions: [] });
  let prizeCfg = clone(DEFAULT_CFG);
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const VERIFIED = "Terverifikasi", WAITING = "Menunggu";
  const PIN_KEY = "sjwtss-admin-pin", SKIP_KEY = "sjwtss-skipped", ABSENT_KEY = "sjwtss-absent-log";
  const PLACEHOLDER = "assets/prizes/placeholder.svg";

  const state = {
    pin: "", checkins: [], winners: [], loaded: false,
    tab: "verif", filter: WAITING, query: "",
    sessionId: (prizeCfg.sessions[0] || {}).id, cfgVer: null,
    draft: null, draftDirty: false, uploading: 0,
    round: null, spinning: false, saving: false, justWon: new Set(), revealed: new Set(),
    skipped: new Set(), absent: readJson(ABSENT_KEY, [])
  };

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "null") || fallback; } catch (e) { return fallback; }
  }
  // Riwayat "tidak hadir" (per laptop). Orang berstatus "skipped" tidak ikut diundi.
  // Status lain: "restored" (ternyata hadir, dijadikan pemenang lagi) dan "returned" (dikembalikan ke undian).
  function saveAbsent() {
    state.skipped = new Set(state.absent.filter(e => e.status === "skipped").map(e => Number(e.nomor)));
    try {
      localStorage.setItem(ABSENT_KEY, JSON.stringify(state.absent));
      localStorage.setItem(SKIP_KEY, JSON.stringify([...state.skipped]));
    } catch (e) { /* abaikan */ }
  }
  // Daftar lama (sebelum ada riwayat) ikut dipindahkan supaya tidak hilang.
  readJson(SKIP_KEY, []).forEach(no => {
    if (!state.absent.some(e => Number(e.nomor) === Number(no) && e.status === "skipped")) {
      state.absent.push({ id: "lama-" + no, nomor: Number(no), nama: "", departemen: "", sesi: null, hadiah: null, waktu: null, status: "skipped", replacedBy: null });
    }
  });
  saveAbsent();
  function markAbsent(c, sesi, hadiah) {
    const e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), nomor: Number(c.nomor), nama: c.nama, departemen: c.departemen || "",
      sesi: String(sesi), hadiah, waktu: new Date().toISOString(), status: "skipped", replacedBy: null };
    state.absent.push(e);
    saveAbsent();
    return e.id;
  }
  function returnToPool(nomor) {
    state.absent.forEach(e => { if (Number(e.nomor) === Number(nomor) && e.status === "skipped") e.status = "returned"; });
    saveAbsent();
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
      applyList(out);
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

  function applyList(out) {
    state.checkins = out.checkins;
    state.winners = out.winners;
    state.checkinOpen = out.checkinOpen;
    state.loaded = true;
    applyConfig(out.prizeConfig, out.prizeConfigVer || "");
  }

  // Pasang daftar hadiah dari server bila versinya berubah (disimpan dari laptop ini atau laptop lain).
  function applyConfig(cfgFromServer, ver) {
    if (state.cfgVer === ver) return;
    const first = state.cfgVer === null;
    state.cfgVer = ver;
    prizeCfg = cfgFromServer && Array.isArray(cfgFromServer.sessions) && cfgFromServer.sessions.length ? clone(cfgFromServer) : clone(DEFAULT_CFG);
    if (!prizeCfg.sessions.some(x => x.id === state.sessionId)) state.sessionId = (prizeCfg.sessions[0] || {}).id;
    if (!state.draftDirty) state.draft = null;
    else if (!first) setCfgMsg("Daftar hadiah baru saja diubah dari perangkat lain. Perubahanmu belum tersimpan; tekan \"Batalkan perubahan\" untuk memuat versi terbaru.", "err");
    updateDummyBanner();
    loadImages();
  }

  // ---- Foto hadiah dari database ("db:<id>") ----
  const imgCache = new Map();
  function imgSrc(image) {
    if (!image) return PLACEHOLDER;
    if (image.startsWith("db:")) return imgCache.get(image.slice(3)) || PLACEHOLDER;
    return image;
  }
  let imgLoading = null;
  function loadImages() {
    const ids = new Set();
    prizeCfg.sessions.forEach(x => x.prizes.forEach(p => { if (p.image && p.image.startsWith("db:") && !imgCache.has(p.image.slice(3))) ids.add(p.image.slice(3)); }));
    if (!ids.size || imgLoading) return imgLoading;
    imgLoading = api("images", { ids: [...ids] }).then(out => {
      if (!out.ok) throw new Error(out.error);
      Object.entries(out.images || {}).forEach(([id, data]) => imgCache.set(id, data));
      $$("img[data-img]").forEach(img => { if (img.dataset.img.startsWith("db:")) img.src = imgSrc(img.dataset.img); });
    }).catch(err => console.error("Gagal memuat foto hadiah", err)).finally(() => { imgLoading = null; });
    return imgLoading;
  }

  function updateDummyBanner() {
    $("#dummy-banner").hidden = !prizeCfg.sessions.some(x => x.prizes.some(p => /\(contoh\)/i.test(p.name)));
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
      applyList(out);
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
    ["verif", "undian", "rekap", "setting"].forEach(t => { $("#tab-" + t).hidden = t !== state.tab; });
    renderAll();
  });

  // ---- Data turunan ----
  const winnerNos = () => new Set(state.winners.map(w => Number(w.nomor)));
  const session = () => prizeCfg.sessions.find(s => s.id === state.sessionId) || prizeCfg.sessions[0];
  const given = (s, p) => state.winners.filter(w => String(w.sesi) === String(s.id) && w.hadiah === p.name).length;
  function pool() {
    const won = winnerNos();
    // Yang sudah mengambil voucher tidak ikut diundi (supaya tidak dapat dua hadiah).
    return state.checkins.filter(c => c.status === VERIFIED && !c.voucher && !won.has(Number(c.nomor)) && !state.skipped.has(Number(c.nomor)));
  }

  function renderAll() {
    if (!state.loaded) return;
    renderStats();
    if (state.tab === "verif") renderVerif();
    if (state.tab === "undian") renderDraw();
    if (state.tab === "rekap") renderRekap();
    if (state.tab === "setting") {
      renderSetting();
      // Editor dibuat ulang bila belum ada, atau bila pemenang berubah dan belum ada perubahan yang belum disimpan.
      if (!state.draft || (!state.draftDirty && winnerSig() !== state.editorSig)) { state.draft = null; renderEditor(); }
    }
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
      } else if (c.voucher) {
        row.append(el("span", "tag ok", "Voucher diambil"));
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
      returnToPool(c.nomor);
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
      state.revealed.clear();
      state.absent = [];
      saveAbsent();
      msg.className = "status ok";
      msg.textContent = `${out.dihapus} data check-in dan semua pemenang dihapus.`;
      refresh();
    } catch (err) {
      msg.className = "status err";
      msg.textContent = "Gagal: " + err.message;
    }
  };

  // ---- Undian ----
  // Layar: semua hadiah sesi tampil sebagai kotak di atas, 3 kartu undian di bawah.
  // Satu putaran mengundi 3 hadiah berikutnya yang belum ada pemenangnya (urutan data/prizes.js).
  // Setelah "Sah", tiap kartu terbang naik ke kotak hadiahnya.
  const PER_ROUND = 3;
  // perRound di data/prizes.js (misal 1 untuk hadiah emas) mengganti jumlah kartu per putaran.
  const perRound = s => Math.max(1, Number(s && s.perRound) || PER_ROUND);
  // Mode kejutan (bawaan): hadiah yang belum diundi tampil sebagai kotak "?" dan baru terbuka saat pemenangnya keluar.
  // reveal: "all" di daftar hadiah menampilkan semua hadiah sejak awal.
  const surprise = s => !s || s.reveal !== "all";
  const MYSTERY = { name: "Hadiah kejutan", image: "assets/prizes/mystery.svg" };

  function randInt(n) {
    // Angka acak kriptografis tanpa bias modulo.
    const max = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= max);
    return buf[0] % n;
  }

  function setPrizeImage(img, p) {
    img.onerror = () => { img.onerror = null; img.src = PLACEHOLDER; };
    img.dataset.img = (p && p.image) || "";
    img.src = imgSrc(p && p.image);
    img.alt = "";
  }

  // Satu kotak per unit hadiah. Pemenang hadiah X mengisi unit X sesuai urutan waktu menang.
  function units(s) {
    const byPrize = new Map();
    state.winners
      .filter(w => String(w.sesi) === String(s.id))
      .sort((a, b) => String(a.waktu).localeCompare(String(b.waktu)))
      .forEach(w => { if (!byPrize.has(w.hadiah)) byPrize.set(w.hadiah, []); byPrize.get(w.hadiah).push(w); });
    const out = [];
    s.prizes.forEach(p => {
      const ws = byPrize.get(p.name) || [];
      for (let k = 0; k < p.qty; k++) out.push({ key: p.name + "#" + k, prize: p, winner: ws[k] || null });
    });
    return out;
  }

  const locked = () => state.spinning || state.saving || !!state.round;

  function renderDraw() {
    const s = session();
    if (!s) return;
    const lock = locked();
    // Tab sesi
    const tabs = $("#sess-tabs");
    tabs.textContent = "";
    prizeCfg.sessions.forEach(x => {
      const left = x.prizes.reduce((n, p) => n + Math.max(0, p.qty - given(x, p)), 0);
      // tabLabel (opsional di data/prizes.js) menggantikan teks tombol sesi, misalnya "???" untuk kejutan.
      const b = el("button", "tab" + (x.id === s.id ? " active" : ""), x.tabLabel || `${x.title} · ${x.subtitle} (${left})`);
      if (x.tabLabel) b.setAttribute("aria-label", `${x.title} · ${x.subtitle}`);
      b.disabled = lock;
      b.onclick = () => { state.sessionId = x.id; $("#stage-msg").textContent = ""; renderDraw(); };
      tabs.append(b);
    });
    const us = units(s);
    const drawingKeys = new Set(state.round ? state.round.items.map(it => it.unit.key) : []);
    const doneCount = us.filter(u => u.winner).length;
    $("#stage-sess").textContent = `${s.title} · ${s.subtitle}`;
    $("#stage-count").textContent = `${doneCount} / ${us.length} hadiah terundi`;
    // Papan hadiah
    const board = $("#board");
    board.textContent = "";
    us.forEach(u => {
      // Hadiah yang pernah terbuka (pernah dimenangkan, lalu dibatalkan) tetap terlihat.
      if (u.winner) state.revealed.add(s.id + "|" + u.key);
      const hide = !u.winner && surprise(s) && !state.revealed.has(s.id + "|" + u.key);
      const t = el("div", "tile" + (u.winner ? " won" : "") + (hide ? " mystery" : "") + (drawingKeys.has(u.key) ? " drawing" : "") + (state.justWon.has(u.key) ? " just" : ""));
      t.dataset.key = u.key;
      const box = el("div", "tile-img");
      const img = el("img");
      setPrizeImage(img, hide ? MYSTERY : u.prize);
      box.append(img);
      const win = el("p", "tile-win");
      if (u.winner) {
        win.append(el("b", "", pad(u.winner.nomor)), el("span", "", u.winner.nama));
      }
      t.append(box, el("p", "tile-name", hide ? MYSTERY.name : u.prize.name), win);
      if (u.winner) {
        const ed = el("button", "tile-edit", "✎");
        ed.type = "button";
        ed.title = "Edit pemenang";
        ed.setAttribute("aria-label", `Edit pemenang ${u.prize.name}`);
        ed.disabled = lock;
        ed.onclick = () => openEdit(u);
        t.append(ed);
      }
      board.append(t);
    });
    layoutBoard();
    // Kartu undian
    renderSlots(s, us);
    // Tombol
    const n = pool().length;
    const open = us.filter(u => !u.winner).length;
    $("#pool").textContent = `Peserta yang bisa diundi: ${n}`;
    $("#btn-spin").hidden = !!state.round;
    $("#btn-spin").disabled = state.spinning || state.saving || !open || !n;
    $("#btn-spin").textContent = open ? `Putar ${Math.min(perRound(s), open, n || perRound(s))} hadiah` : "Sesi selesai";
    $("#btn-accept").hidden = !state.round || state.spinning;
    $("#btn-accept").disabled = state.saving;
    renderAbsent(lock);
  }

  function renderSlots(s, us) {
    const box = $("#slots");
    box.textContent = "";
    const items = state.round
      ? state.round.items
      : us.filter(u => !u.winner).slice(0, perRound(s)).map(u => ({ unit: u, pick: null }));
    box.classList.toggle("single", items.length === 1);
    if (!items.length) {
      box.append(el("p", "slots-done", "Semua hadiah sesi ini sudah diundi."));
      return;
    }
    items.forEach((it, i) => {
      const card = el("div", "slot" + (it.pick ? " picked" : ""));
      card.dataset.i = i;
      const head = el("div", "slot-prize");
      const img = el("img");
      const hide = surprise(s) && !it.revealed && !state.revealed.has(s.id + "|" + it.unit.key);
      setPrizeImage(img, hide ? MYSTERY : it.unit.prize);
      head.append(img, el("span", "", hide ? MYSTERY.name : it.unit.prize.name));
      if (hide) head.classList.add("hidden-prize");
      const no = el("p", "slot-no", it.pick ? pad(it.pick.nomor) : "???");
      const nm = el("p", "slot-name", it.pick ? it.pick.nama : "Siap diundi");
      const dp = el("p", "slot-dept", it.pick ? (it.pick.departemen || "") : "");
      card.append(head, no, nm, dp);
      if (state.round && it.pick && !state.spinning) {
        const redo = el("button", "btn ghost sm slot-redo", "Tidak hadir, undi ulang");
        redo.type = "button";
        redo.disabled = state.saving;
        redo.onclick = () => redrawOne(i);
        const btns = el("div", "slot-btns");
        btns.append(redo);
        card.append(btns);
        const lastId = (it.absentIds || []).slice(-1)[0];
        const last = lastId && state.absent.find(e => e.id === lastId);
        if (last) {
          const undo = el("button", "linkish slot-undo", `↶ ${pad(last.nomor)} ${last.nama} ternyata hadir`);
          undo.type = "button";
          undo.disabled = state.saving;
          undo.onclick = () => restoreAbsent(last);
          btns.append(undo);
        }
      }
      box.append(card);
    });
  }

  // Jumlah kolom papan dipilih supaya semua kotak muat di area papan dengan kotak sebesar mungkin.
  function layoutBoard() {
    const board = $("#board");
    const n = board.children.length;
    if (!n) return;
    const W = board.clientWidth, H = board.clientHeight, gap = 8;
    const narrow = window.innerWidth < 700 && !document.fullscreenElement;
    let best = { c: 1, w: 0 };
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const w = (W - gap * (c - 1)) / c;
      const h = (H - gap * (r - 1)) / r;
      const size = narrow ? (w >= 96 ? w : 0) : Math.min(w, h / 1.25);
      if (narrow ? c > best.c && size : size > best.w) best = { c, w: size };
    }
    if (narrow && !best.w) best = { c: 1, w: W };
    board.style.gridTemplateColumns = `repeat(${best.c}, minmax(0, 1fr))`;
    board.style.setProperty("--tw", Math.max(60, Math.floor((W - gap * (best.c - 1)) / best.c)) + "px");
    board.classList.toggle("auto-h", narrow);
  }
  window.addEventListener("resize", () => { if (state.tab === "undian") layoutBoard(); });

  function slotEl(i) { return $(`#slots .slot[data-i="${i}"]`); }

  function showInSlot(i, c, cls) {
    const card = slotEl(i);
    if (!card) return;
    card.className = "slot " + (cls || "");
    // Kartu berhenti: hadiahnya dibuka (mode kejutan).
    const it = state.round && state.round.items[i];
    if (it && /\bpicked\b/.test(cls || "") && !it.revealed) {
      it.revealed = true;
      state.revealed.add(state.round.sesi + "|" + it.unit.key);
      const head = $(".slot-prize", card);
      if (head && head.classList.contains("hidden-prize")) {
        setPrizeImage($("img", head), it.unit.prize);
        $("span", head).textContent = it.unit.prize.name;
        head.classList.remove("hidden-prize");
        head.classList.add("reveal");
      }
    }
    $(".slot-no", card).textContent = pad(c.nomor);
    $(".slot-name", card).textContent = c.nama;
    $(".slot-dept", card).textContent = c.departemen || "";
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Animasi undian sengaja selalu jalan (tidak mengikuti setelan "kurangi animasi" di Windows/macOS):
  // ini pertunjukan di layar panggung, dan laptop venue sering mematikan animasi sistem.

  // Animasi beberapa kartu sekaligus; kartu ke-k berhenti sedikit lebih lambat dari kartu sebelumnya.
  async function rollSlots(indices, candidates, picks) {
    if (candidates.length <= 1) {
      indices.forEach((i, k) => showInSlot(i, picks[k], "picked winner"));
      return;
    }
    const base = 18, extra = 5;
    const stopAt = indices.map((_, k) => base + k * extra);
    const total = stopAt[stopAt.length - 1];
    for (let step = 0; step <= total; step++) {
      indices.forEach((i, k) => {
        if (step < stopAt[k]) showInSlot(i, candidates[randInt(candidates.length)], "rolling");
        else if (step === stopAt[k]) showInSlot(i, picks[k], "picked winner");
      });
      // Melambat menjelang kartu yang sedang berjalan berhenti.
      const next = stopAt.find(x => x >= step);
      const left = next - step, span = base;
      await sleep(25 + Math.pow(Math.max(0, span - left) / span, 3) * 110);
    }
  }

  function choose(candidates, n) {
    const bag = candidates.slice(), out = [];
    while (out.length < n && bag.length) out.push(bag.splice(randInt(bag.length), 1)[0]);
    return out;
  }

  // prizeName diisi bila hanya mengundi ulang satu hadiah (dari tombol edit).
  async function spin(prizeName, absentIds) {
    if (typeof prizeName !== "string") prizeName = null;
    if (locked()) return;
    state.spinning = true;
    const msg = $("#stage-msg");
    msg.className = "status stage-msg";
    msg.textContent = "Mengambil data terbaru…";
    renderDraw();
    const fresh = await refresh();
    const s = session();
    const open = units(s).filter(u => !u.winner && (!prizeName || u.prize.name === prizeName));
    const candidates = pool();
    const stop = text => { state.spinning = false; msg.className = "status stage-msg" + (text ? " err" : ""); msg.textContent = text; renderDraw(); };
    if (!fresh) return stop("Gagal mengambil data terbaru. Cek internet lalu putar lagi.");
    if (!open.length) return stop("Semua hadiah sesi ini sudah diundi.");
    if (!candidates.length) return stop("Tidak ada peserta terverifikasi yang belum menang.");
    const n = Math.min(prizeName ? 1 : perRound(s), open.length, candidates.length);
    const picks = choose(candidates, n);
    state.round = { sesi: s.id, items: open.slice(0, n).map((u, k) => ({ unit: u, pick: picks[k], revealed: !!prizeName, absentIds: k === 0 && absentIds ? absentIds.slice() : [] })) };
    msg.textContent = candidates.length < perRound(s) && open.length > n ? `Peserta tersisa hanya ${candidates.length}.` : "";
    // Tampilkan kartu kosong dulu, lalu jalankan animasi.
    const keep = state.round.items.map(it => it.pick);
    state.round.items.forEach(it => { it.pick = null; });
    renderDraw();
    state.round.items.forEach((it, k) => { it.pick = keep[k]; });
    await rollSlots(state.round.items.map((_, i) => i), candidates, keep);
    state.spinning = false;
    renderDraw();
  }

  async function redrawOne(i) {
    const round = state.round;
    if (!round || state.spinning || state.saving) return;
    const it = round.items[i];
    it.absentIds = (it.absentIds || []).concat(markAbsent(it.pick, round.sesi, it.unit.prize.name));
    const taken = new Set(round.items.map(x => Number(x.pick.nomor)));
    const candidates = pool().filter(c => !taken.has(Number(c.nomor)));
    const msg = $("#stage-msg");
    msg.className = "status stage-msg";
    if (!candidates.length) {
      round.items.splice(i, 1);
      msg.textContent = "Tidak ada peserta lain untuk diundi.";
      if (!round.items.length) state.round = null;
      renderDraw();
      return;
    }
    msg.textContent = "";
    state.spinning = true;
    const pick = candidates[randInt(candidates.length)];
    it.pick = null;
    renderDraw();
    it.pick = pick;
    await rollSlots([i], candidates, [pick]);
    state.spinning = false;
    renderDraw();
  }

  // Kartu terbang dari bawah ke kotak hadiahnya.
  async function flyToTile(card, key) {
    const tile = $$("#board .tile").find(t => t.dataset.key === key);
    if (!card || !tile || !card.animate) return;
    const a = card.getBoundingClientRect(), b = tile.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.add("ghost");
    $$("button", ghost).forEach(x => x.remove());
    Object.assign(ghost.style, { position: "fixed", left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px", margin: 0, zIndex: 50 });
    (document.fullscreenElement || document.body).append(ghost);
    card.style.visibility = "hidden";
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const sc = Math.min(b.width / a.width, b.height / a.height);
    const anim = ghost.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.15}px, ${dy * 0.15 - 30}px) scale(1.06)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, opacity: 0.15 }
    ], { duration: 650, easing: "cubic-bezier(.5,0,.2,1)" });
    await anim.finished.catch(() => {});
    ghost.remove();
  }

  async function accept() {
    const round = state.round;
    if (!round || state.saving || state.spinning) return;
    state.saving = true;
    const msg = $("#stage-msg");
    msg.className = "status stage-msg";
    msg.textContent = "Menyimpan…";
    renderDraw();
    const saved = [], failed = [];
    let netErr = null;
    for (const it of round.items) {
      try {
        const out = await api("win", { nomor: it.pick.nomor, sesi: round.sesi, hadiah: it.unit.prize.name, jumlah: it.unit.prize.qty });
        if (out.ok) saved.push(it);
        else failed.push(`${pad(it.pick.nomor)} ${it.pick.nama}: ${out.error}`);
      } catch (err) {
        netErr = err;
        break;
      }
    }
    // Animasi naik untuk yang tersimpan.
    const cards = saved.map(it => slotEl(round.items.indexOf(it)));
    await Promise.all(saved.map((it, k) => sleep(k * 140).then(() => flyToTile(cards[k], it.unit.key))));
    saved.forEach(it => {
      (it.absentIds || []).forEach(id => { const e = state.absent.find(x => x.id === id); if (e) e.replacedBy = Number(it.pick.nomor); });
      state.winners.push({ waktu: new Date().toISOString(), sesi: round.sesi, hadiah: it.unit.prize.name, nomor: it.pick.nomor, nik: it.pick.nik, nama: it.pick.nama, departemen: it.pick.departemen });
    });
    // Yang belum terkirim karena internet tetap di kartu supaya bisa ditekan Sah lagi.
    const savedSet = new Set(saved);
    const rest = netErr ? round.items.filter(it => !savedSet.has(it) && !failed.some(f => f.startsWith(pad(it.pick.nomor) + " "))) : [];
    state.round = rest.length ? { sesi: round.sesi, items: rest } : null;
    saveAbsent();
    state.saving = false;
    state.justWon = new Set(units(session()).filter(u => u.winner && saved.some(it => Number(it.pick.nomor) === Number(u.winner.nomor))).map(u => u.key));
    const parts = [];
    if (saved.length) parts.push(`Tersimpan ${saved.length} pemenang.`);
    if (failed.length) parts.push("Tidak tersimpan: " + failed.join("; ") + ". Putar lagi untuk hadiah itu.");
    if (netErr) parts.push(`Belum tersimpan (${netErr.message}). Tekan Sah lagi.`);
    msg.className = "status stage-msg " + (failed.length || netErr ? "err" : "ok");
    msg.textContent = parts.join(" ");
    renderAll();
    setTimeout(() => { state.justWon = new Set(); $$("#board .tile.just").forEach(t => t.classList.remove("just")); }, 2600);
    if (failed.length) refresh();
  }

  $("#btn-spin").onclick = () => spin();

  // ---- Riwayat tidak hadir & undo ----
  function renderAbsent(lock) {
    const list = $("#skip-list");
    list.textContent = "";
    const items = state.absent.slice().reverse();
    $("#skip-box").hidden = !items.length;
    const sesiTitle = id => { const x = prizeCfg.sessions.find(z => String(z.id) === String(id)); return x ? x.title : ""; };
    const byNo = new Map(state.checkins.map(c => [Number(c.nomor), c]));
    items.forEach(e => {
      const li = el("li", "absent-row" + (e.status === "skipped" ? "" : " is-done"));
      const info = el("div", "p-info");
      const nama = e.nama || (byNo.get(Number(e.nomor)) || {}).nama || "";
      info.append(el("strong", "", `${pad(e.nomor)} · ${nama}`));
      const where = e.hadiah ? `${e.hadiah} (${sesiTitle(e.sesi)})` : "";
      const label = { skipped: "Tidak hadir", restored: "Ternyata hadir, jadi pemenang lagi", returned: "Dikembalikan ke undian" }[e.status];
      info.append(el("small", "", [label, where, time(e.waktu)].filter(Boolean).join(" · ")));
      li.append(info);
      if (e.status === "skipped") {
        const acts = el("div", "absent-acts");
        if (e.hadiah) {
          const b1 = el("button", "btn sm", "Hadir, jadikan pemenang");
          b1.type = "button";
          b1.disabled = state.spinning || state.saving;
          b1.onclick = () => restoreAbsent(e);
          acts.append(b1);
        }
        const b2 = el("button", "btn ghost sm", "Kembalikan ke undian");
        b2.type = "button";
        b2.disabled = lock;
        b2.onclick = () => { returnToPool(e.nomor); renderDraw(); };
        acts.append(b2);
        li.append(acts);
      }
      list.append(li);
    });
  }

  // Orang yang ditandai tidak hadir ternyata ada: kembalikan sebagai pemenang hadiah tadi.
  async function restoreAbsent(e) {
    if (state.spinning || state.saving || e.status !== "skipped") return;
    const msg = $("#stage-msg");
    const fail = text => { msg.className = "status stage-msg err"; msg.textContent = text; };
    const c = state.checkins.find(x => Number(x.nomor) === Number(e.nomor));
    if (!c) return fail(`Data check-in ${pad(e.nomor)} tidak ditemukan.`);
    if (winnerNos().has(Number(e.nomor))) return fail(`${pad(e.nomor)} ${c.nama} sudah tercatat sebagai pemenang.`);
    // 1) Masih di putaran yang belum disahkan: cukup tukar kartu.
    if (state.round) {
      const it = state.round.items.find(x => (x.absentIds || []).includes(e.id));
      if (!it) return fail("Sahkan atau selesaikan dulu putaran yang sedang tampil, lalu kembalikan pemenang ini.");
      it.pick = c;
      it.absentIds = it.absentIds.slice(0, it.absentIds.indexOf(e.id));
      e.status = "restored";
      saveAbsent();
      msg.className = "status stage-msg ok";
      msg.textContent = `${pad(c.nomor)} ${c.nama} dikembalikan ke kartu ${it.unit.prize.name}. Tekan Sah bila sudah benar.`;
      renderDraw();
      return;
    }
    // 2) Sudah disahkan: batalkan pengganti, simpan orang ini sebagai pemenang hadiah yang sama.
    const s = prizeCfg.sessions.find(x => String(x.id) === String(e.sesi));
    const prize = s && s.prizes.find(p => p.name === e.hadiah);
    if (!prize) return fail(`Hadiah "${e.hadiah}" tidak ada lagi di daftar hadiah.`);
    const repl = e.replacedBy != null
      ? state.winners.find(w => Number(w.nomor) === Number(e.replacedBy) && w.hadiah === e.hadiah && String(w.sesi) === String(e.sesi))
      : null;
    if (!repl && given(s, prize) >= prize.qty) return fail(`Hadiah ${prize.name} sudah ada pemenangnya. Pakai ✎ di kotak hadiah untuk membatalkannya dulu.`);
    const q = repl
      ? `Jadikan ${pad(c.nomor)} ${c.nama} pemenang ${prize.name} lagi?\n\nPemenang sekarang, ${pad(repl.nomor)} ${repl.nama}, dibatalkan dan kembali ikut undian.`
      : `Jadikan ${pad(c.nomor)} ${c.nama} pemenang ${prize.name}?`;
    if (!confirm(q)) return;
    state.saving = true;
    renderDraw();
    msg.className = "status stage-msg";
    msg.textContent = "Menyimpan…";
    try {
      if (repl) {
        const out = await api("cancel", { nomor: repl.nomor });
        if (!out.ok) throw new Error(out.error);
      }
      const out = await api("win", { nomor: c.nomor, sesi: s.id, hadiah: prize.name, jumlah: prize.qty });
      if (!out.ok) {
        if (repl) await api("win", { nomor: repl.nomor, sesi: s.id, hadiah: prize.name, jumlah: prize.qty }).catch(() => {});
        throw new Error(out.error);
      }
      e.status = "restored";
      if (repl) state.absent.forEach(x => { if (Number(x.replacedBy) === Number(repl.nomor) && x.hadiah === e.hadiah) x.replacedBy = Number(c.nomor); });
      saveAbsent();
      msg.className = "status stage-msg ok";
      msg.textContent = `${pad(c.nomor)} ${c.nama} kembali menjadi pemenang ${prize.name}.` + (repl ? ` ${pad(repl.nomor)} ${repl.nama} kembali ikut undian.` : "");
    } catch (err) {
      fail("Gagal: " + err.message);
    } finally {
      state.saving = false;
      await refresh();
    }
  }

  // ---- Edit pemenang (salah tekan Sah / ternyata tidak ada) ----
  let editing = null;
  function openEdit(u) {
    if (locked() || !u.winner) return;
    editing = { sesi: session().id, prize: u.prize, winner: u.winner };
    $("#ed-prize").textContent = u.prize.name;
    $("#ed-who").textContent = `${pad(u.winner.nomor)} · ${u.winner.nama}` + (u.winner.departemen ? ` · ${u.winner.departemen}` : "");
    $("#ed-msg").textContent = "";
    $$("#edit-dlg .ed-actions button").forEach(b => { b.disabled = false; });
    $("#edit-dlg").showModal();
  }
  async function editAction(redraw) {
    const ed = editing;
    if (!ed) return;
    const msg = $("#ed-msg");
    $$("#edit-dlg .ed-actions button").forEach(b => { b.disabled = true; });
    msg.className = "status";
    msg.textContent = "Menyimpan…";
    try {
      const out = await api("cancel", { nomor: ed.winner.nomor });
      if (!out.ok) throw new Error(out.error);
      const absentId = redraw ? markAbsent(ed.winner, ed.sesi, ed.prize.name) : null;
      state.winners = state.winners.filter(w => Number(w.nomor) !== Number(ed.winner.nomor));
      editing = null;
      $("#edit-dlg").close();
      const m = $("#stage-msg");
      m.className = "status stage-msg ok";
      m.textContent = `${pad(ed.winner.nomor)} ${ed.winner.nama} dibatalkan dari ${ed.prize.name}.` + (redraw ? " Mengundi ulang…" : " Hadiah ini akan ikut di putaran berikutnya.");
      renderDraw();
      if (redraw) await spin(ed.prize.name, [absentId]);
      else refresh();
    } catch (err) {
      msg.className = "status err";
      msg.textContent = "Gagal: " + err.message;
      $$("#edit-dlg .ed-actions button").forEach(b => { b.disabled = false; });
    }
  }
  $("#ed-redraw").onclick = () => editAction(true);
  $("#ed-cancel").onclick = () => editAction(false);
  $("#ed-close").onclick = () => { editing = null; $("#edit-dlg").close(); };
  $("#edit-dlg").addEventListener("close", () => { editing = null; });
  $("#btn-accept").onclick = accept;
  $("#btn-fs").onclick = () => {
    const st = $("#stage");
    if (document.fullscreenElement) document.exitFullscreen();
    else if (st.requestFullscreen) st.requestFullscreen().catch(() => {});
  };
  document.addEventListener("fullscreenchange", () => {
    $("#btn-fs").textContent = document.fullscreenElement ? "Keluar layar penuh" : "Layar penuh";
    requestAnimationFrame(layoutBoard);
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
    renderVoucher();
  }

  // ---- Voucher: tandai sudah diambil ----
  const consState = { filter: "belum", query: "", busy: new Set() };
  function renderVoucher() {
    const cons = consolation();
    const name = (prizeCfg.consolation || "voucher").toLowerCase();
    $("#cons-name").textContent = name;
    const taken = cons.filter(c => c.voucher).length;
    $("#cons-count").textContent = `${taken}/${cons.length} sudah ambil`;
    $("#cons-n-belum").textContent = cons.length - taken;
    $("#cons-n-sudah").textContent = taken;
    const q = consState.query.toLowerCase().trim();
    // Saat mencari, semua status ikut ditampilkan (supaya yang sudah ambil langsung terlihat).
    const list = cons
      .filter(c => q || (consState.filter === "belum" ? !c.voucher : consState.filter === "sudah" ? !!c.voucher : true))
      .filter(c => !q || [pad(c.nomor), String(c.nomor), c.nama, c.nik, c.departemen].some(v => String(v).toLowerCase().includes(q)))
      .sort((a, b) => consState.filter === "sudah" ? String(b.voucher).localeCompare(String(a.voucher)) : a.nomor - b.nomor);
    const box = $("#cons-list");
    box.textContent = "";
    if (!list.length) {
      box.append(el("p", "empty", q ? "Tidak ada yang cocok. Pemenang doorprize dan peserta yang belum terverifikasi tidak ada di daftar ini."
        : consState.filter === "belum" ? "Semua penerima sudah mengambil." : consState.filter === "sudah" ? "Belum ada yang mengambil." : "Belum ada."));
      return;
    }
    list.slice(0, 300).forEach(c => {
      const row = el("div", "cons-row" + (c.voucher ? " taken" : ""));
      row.append(el("b", "p-no", pad(c.nomor)));
      const info = el("div", "p-info");
      info.append(el("strong", "", c.nama), el("small", "", `NIK ${c.nik} · ${c.departemen || "-"}`));
      row.append(info);
      const busy = consState.busy.has(Number(c.nomor));
      if (c.voucher) {
        row.append(el("span", "taken-at", "✓ Diambil " + time(c.voucher)));
        const b = el("button", "btn ghost sm", "Batalkan");
        b.type = "button";
        b.disabled = busy;
        b.title = "Salah klik: kembalikan ke belum ambil";
        b.onclick = () => takeVoucher(c, false);
        row.append(b);
      } else {
        const b = el("button", "btn sm", busy ? "Menyimpan…" : "Sudah ambil");
        b.type = "button";
        b.disabled = busy;
        b.onclick = () => takeVoucher(c, true);
        row.append(b);
      }
      box.append(row);
    });
    if (list.length > 300) box.append(el("p", "empty", `Menampilkan 300 dari ${list.length}. Persempit dengan pencarian.`));
  }

  async function takeVoucher(c, ambil) {
    const msg = $("#cons-take-msg");
    const no = Number(c.nomor);
    if (consState.busy.has(no)) return;
    if (!ambil && !confirm(`Batalkan status "sudah ambil" ${pad(c.nomor)} ${c.nama}? Pastikan vouchernya memang belum diserahkan.`)) return;
    consState.busy.add(no);
    renderVoucher();
    try {
      const out = await api("voucher", { nomor: c.nomor, ambil });
      if (out.voucher !== undefined) c.voucher = out.voucher; // juga saat ditolak karena sudah diambil di perangkat lain
      if (!out.ok) throw new Error(out.error);
      msg.className = "status ok";
      msg.textContent = ambil ? `${pad(c.nomor)} ${c.nama}: voucher diserahkan (${time(c.voucher)}).` : `${pad(c.nomor)} ${c.nama} kembali ke "belum ambil".`;
      if (ambil && consState.query) { consState.query = ""; $("#cons-search").value = ""; $("#cons-search").focus(); }
    } catch (err) {
      msg.className = "status err";
      msg.textContent = "Gagal: " + err.message;
    } finally {
      consState.busy.delete(no);
      renderStats();
      renderVoucher();
    }
  }

  $("#cons-search").addEventListener("input", e => { consState.query = e.target.value; renderVoucher(); });
  $$(".cons-filter .tab").forEach(b => b.onclick = () => {
    consState.filter = b.dataset.filter;
    $$(".cons-filter .tab").forEach(x => x.classList.toggle("active", x === b));
    renderVoucher();
  });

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
    download("penerima-voucher.csv", [["Nomor", "Nama", "NIK", "Departemen", "Diambil"]]
      .concat(consolation().map(c => [pad(c.nomor), c.nama, c.nik, c.departemen, c.voucher ? new Date(c.voucher).toLocaleString("id-ID") : ""])));
  };
  $("#btn-copy-cons").onclick = async () => {
    const text = ["Nomor\tNama\tNIK\tDepartemen\tDiambil"].concat(consolation().map(c => [pad(c.nomor), c.nama, c.nik, c.departemen, c.voucher ? time(c.voucher) : ""].join("\t"))).join("\n");
    const m = $("#cons-msg");
    try { await navigator.clipboard.writeText(text); m.textContent = "Tersalin. Tempel di Sheet atau chat."; }
    catch (e) { m.textContent = "Browser menolak menyalin; pakai Unduh CSV."; }
  };

  // ---- Pengaturan ----
  function renderSetting() {
    const box = $("#set-sessions");
    box.textContent = "";
    const row = (label, count, sesi) => {
      const r = el("div", "set-row");
      const t = el("span");
      t.append(document.createTextNode(label + " — "), el("b", "", String(count)), document.createTextNode(" pemenang"));
      const b = el("button", "btn ghost sm", sesi ? "Hapus pemenang sesi ini" : "Hapus semua pemenang");
      b.type = "button";
      b.disabled = !count;
      b.onclick = () => resetWinners(sesi, label, count);
      r.append(t, b);
      box.append(r);
    };
    prizeCfg.sessions.forEach(x => row(`${x.title} · ${x.subtitle}`, state.winners.filter(w => String(w.sesi) === String(x.id)).length, x.id));
    // Pemenang dengan sesi yang tidak ada di data/prizes.js tetap ikut terhitung di "Semua sesi".
    row("Semua sesi", state.winners.length, null);
    $("#set-skip-n").textContent = state.skipped.size;
    $("#btn-clear-skip").disabled = !state.skipped.size;
  }

  async function resetWinners(sesi, label, count) {
    const msg = $("#set-win-msg");
    const typed = prompt(`Hapus ${count} pemenang (${label})? Hadiahnya bisa diundi lagi, data peserta tetap. Ketik HAPUS untuk melanjutkan.`);
    if (typed === null) return;
    if (typed.trim() !== "HAPUS") { msg.className = "status err"; msg.textContent = "Dibatalkan: konfirmasi tidak cocok."; return; }
    try {
      const out = await api("reset_winners", sesi ? { konfirmasi: "HAPUS", sesi } : { konfirmasi: "HAPUS" });
      if (!out.ok) throw new Error(out.error);
      if (!sesi) { state.absent.forEach(e => { if (e.status === "skipped") e.status = "returned"; }); saveAbsent(); }
      // Setelah set ulang, hadiah kembali tersembunyi (mode kejutan).
      [...state.revealed].forEach(k => { if (!sesi || k.startsWith(sesi + "|")) state.revealed.delete(k); });
      msg.className = "status ok";
      msg.textContent = `${out.dihapus} pemenang dihapus (${label}).` + (sesi ? "" : " Daftar tidak hadir juga dikosongkan.");
      await refresh();
    } catch (err) {
      msg.className = "status err";
      msg.textContent = "Gagal: " + err.message;
    }
  }

  $("#btn-clear-skip").onclick = () => {
    if (!confirm(`Kembalikan ${state.skipped.size} peserta yang dilewati ke daftar undian?`)) return;
    state.absent.forEach(e => { if (e.status === "skipped") e.status = "returned"; });
    saveAbsent();
    renderSetting();
  };

  // ---- Pengaturan: daftar hadiah & sesi ----
  // Diedit sebagai salinan (draft); baru dipakai di layar undian setelah "Simpan perubahan".
  // Hadiah yang sudah ada pemenangnya: nama terkunci, jumlah minimal = jumlah pemenang, tidak bisa dihapus.
  const ICONS = [
    ["mystery", "Kotak kejutan ?"], ["air-fryer", "Air fryer"], ["bed-cover", "Bed cover"], ["blender", "Blender"], ["chopper", "Chopper"],
    ["hair-dryer", "Hair dryer"], ["headphone", "Headphone"], ["kompor-portable", "Kompor portable"], ["kursi-lipat", "Kursi lipat"],
    ["lemari-3-tingkat", "Lemari"], ["oven", "Oven"], ["pan", "Pan"], ["panci", "Panci"], ["perkakas", "Perkakas"],
    ["rice-cooker", "Rice cooker"], ["set-pisau", "Set pisau"], ["setrika", "Setrika"], ["silicone-set", "Silicone set"],
    ["smart-band", "Smart band"], ["spray-mop", "Spray mop"], ["stand-mixer", "Stand mixer"], ["toaster", "Toaster"], ["vacuum", "Vacuum"]
  ].map(([f, label]) => ["assets/prizes/" + f + ".svg", label]);
  const MAX_QTY = 200;

  function setCfgMsg(text, kind) {
    const m = $("#cfg-msg");
    if (!m) return;
    m.className = "status" + (kind ? " " + kind : "");
    m.textContent = text || "";
  }
  const winnersOf = (sesiId, name) => state.winners.filter(w => String(w.sesi) === String(sesiId) && w.hadiah === name).length;
  const winnersInSession = sesiId => state.winners.filter(w => String(w.sesi) === String(sesiId)).length;

  function touch() {
    state.draftDirty = true;
    $("#cfg-dirty").hidden = false;
  }

  const winnerSig = () => state.winners.map(w => w.sesi + "|" + w.hadiah).sort().join("\n");
  function renderEditor() {
    state.editorSig = winnerSig();
    if (!state.draft) {
      state.draft = clone(prizeCfg);
      state.draftDirty = false;
    }
    const d = state.draft;
    $("#cfg-dirty").hidden = !state.draftDirty;
    const box = $("#cfg-editor");
    box.textContent = "";
    d.sessions.forEach((x, si) => box.append(sessionEditor(d, x, si)));
    $("#cfg-cons").value = d.consolation || "";
    $("#cfg-save").disabled = state.uploading > 0;
  }

  function field(label, input, hint) {
    const f = el("label", "cfg-field");
    f.append(el("span", "", label), input);
    if (hint) f.append(el("small", "", hint));
    return f;
  }
  function textInput(value, onInput, opts = {}) {
    const i = el("input");
    i.type = opts.type || "text";
    i.value = value == null ? "" : value;
    if (opts.placeholder) i.placeholder = opts.placeholder;
    if (opts.maxLength) i.maxLength = opts.maxLength;
    i.addEventListener("input", () => { onInput(i.value); touch(); });
    return i;
  }
  function iconBtn(text, title, onClick, disabled) {
    const b = el("button", "btn ghost sm cfg-ib", text);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.disabled = !!disabled;
    b.onclick = onClick;
    return b;
  }
  function move(list, i, dir) {
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    touch();
    renderEditor();
  }

  function sessionEditor(d, x, si) {
    const nWin = winnersInSession(x.id);
    const wrap = el("div", "cfg-sess");
    const head = el("div", "cfg-sess-head");
    const t = el("b", "", x.title || `Sesi baru`);
    head.append(t, el("span", "cfg-note", nWin ? `${nWin} pemenang` : "belum ada pemenang"));
    const acts = el("div", "cfg-acts");
    acts.append(
      iconBtn("↑", "Pindah sesi ke atas", () => move(d.sessions, si, -1), si === 0),
      iconBtn("↓", "Pindah sesi ke bawah", () => move(d.sessions, si, 1), si === d.sessions.length - 1),
      iconBtn("Hapus sesi", nWin ? "Sesi ini sudah ada pemenangnya. Hapus pemenangnya dulu." : "Hapus sesi", () => {
        if (!confirm(`Hapus ${x.title || "sesi ini"} beserta daftar hadiahnya?`)) return;
        d.sessions.splice(si, 1);
        touch();
        renderEditor();
      }, nWin > 0 || d.sessions.length <= 1)
    );
    head.append(acts);
    wrap.append(head);

    const grid = el("div", "cfg-grid");
    grid.append(
      field("Judul", textInput(x.title, v => { x.title = v; t.textContent = v || "Sesi baru"; }, { maxLength: 40, placeholder: "mis. Sesi 4" })),
      field("Keterangan", textInput(x.subtitle, v => { x.subtitle = v; }, { maxLength: 60, placeholder: "mis. Doorprize tambahan" })),
      field("Label tombol (opsional)", textInput(x.tabLabel, v => { x.tabLabel = v; }, { maxLength: 30, placeholder: "kosongkan, atau ??? untuk kejutan" }))
    );
    const sel = el("select");
    [["3", "3 orang sekaligus"], ["1", "1 per 1 (lebih meriah)"]].forEach(([v, label]) => {
      const o = el("option", "", label);
      o.value = v;
      sel.append(o);
    });
    sel.value = String(perRound(x) === 1 ? 1 : 3);
    sel.onchange = () => { if (sel.value === "1") x.perRound = 1; else delete x.perRound; touch(); };
    grid.append(field("Kartu per putaran", sel));
    const rev = el("select");
    [["hide", "Disembunyikan sampai diundi (kejutan)"], ["all", "Tampilkan semua sejak awal"]].forEach(([v, label]) => {
      const o = el("option", "", label);
      o.value = v;
      rev.append(o);
    });
    rev.value = surprise(x) ? "hide" : "all";
    rev.onchange = () => { if (rev.value === "all") x.reveal = "all"; else delete x.reveal; touch(); };
    grid.append(field("Hadiah di layar", rev));
    wrap.append(grid);

    const list = el("div", "cfg-prizes");
    x.prizes.forEach((p, pi) => list.append(prizeEditor(x, p, pi)));
    wrap.append(list);
    const total = x.prizes.reduce((n, p) => n + (Number(p.qty) || 0), 0);
    const foot = el("div", "cfg-sess-foot");
    const add = el("button", "btn ghost sm", "+ Tambah hadiah");
    add.type = "button";
    add.onclick = () => {
      x.prizes.push({ name: "", qty: 1, image: "" });
      touch();
      renderEditor();
      const inputs = $$(".cfg-sess")[si] && $$(".cfg-prize .cfg-name", $$(".cfg-sess")[si]);
      if (inputs && inputs.length) inputs[inputs.length - 1].focus();
    };
    foot.append(add, el("span", "cfg-note", `${total} unit hadiah`));
    wrap.append(foot);
    return wrap;
  }

  function prizeEditor(x, p, pi) {
    // Nama asli (yang tersimpan) dipakai untuk menghitung pemenang, supaya penguncian tidak lepas saat mengetik.
    if (p._orig === undefined) Object.defineProperty(p, "_orig", { value: p.name, enumerable: false, writable: true });
    const nWin = p._orig ? winnersOf(x.id, p._orig) : 0;
    const row = el("div", "cfg-prize" + (nWin ? " locked" : ""));

    const thumb = el("button", "cfg-thumb");
    thumb.type = "button";
    thumb.title = "Unggah foto hadiah";
    const img = el("img");
    setPrizeImage(img, p);
    thumb.append(img);
    const file = el("input");
    file.type = "file";
    file.accept = "image/*";
    file.hidden = true;
    thumb.onclick = () => file.click();
    file.onchange = () => { if (file.files[0]) uploadPhoto(p, file.files[0], img, iconSel); file.value = ""; };

    const name = textInput(p.name, v => { p.name = v; }, { maxLength: 80, placeholder: "Nama hadiah" });
    name.className = "cfg-name";
    name.setAttribute("aria-label", "Nama hadiah");
    if (nWin) { name.readOnly = true; name.title = `Sudah ada ${nWin} pemenang. Hapus pemenangnya dulu untuk mengganti nama.`; }

    const qty = textInput(p.qty, v => { p.qty = Math.floor(Number(v)) || 0; }, { type: "number" });
    qty.className = "cfg-qty";
    qty.min = String(Math.max(1, nWin));
    qty.max = String(MAX_QTY);
    qty.setAttribute("aria-label", "Jumlah");

    const iconSel = el("select", "cfg-icon");
    iconSel.setAttribute("aria-label", "Gambar");
    fillIconSelect(iconSel, p);
    iconSel.onchange = () => {
      if (iconSel.value === "__upload") { iconSel.value = p.image || ""; file.click(); return; }
      p.image = iconSel.value;
      setPrizeImage(img, p);
      fillIconSelect(iconSel, p);
      touch();
    };

    const acts = el("div", "cfg-acts");
    acts.append(
      iconBtn("↑", "Pindah ke atas", () => move(x.prizes, pi, -1), pi === 0),
      iconBtn("↓", "Pindah ke bawah", () => move(x.prizes, pi, 1), pi === x.prizes.length - 1),
      iconBtn("✕", nWin ? "Sudah ada pemenang, tidak bisa dihapus" : "Hapus hadiah", () => {
        x.prizes.splice(pi, 1);
        touch();
        renderEditor();
      }, nWin > 0 || x.prizes.length <= 1)
    );
    row.append(thumb, file, name, qty, iconSel, acts);
    if (nWin) row.append(el("small", "cfg-lock", `🔒 ${nWin} pemenang: nama terkunci, jumlah minimal ${nWin}`));
    return row;
  }

  function fillIconSelect(sel, p) {
    sel.textContent = "";
    const opt = (v, label) => { const o = el("option", "", label); o.value = v; sel.append(o); };
    if (p.image && p.image.startsWith("db:")) opt(p.image, "Foto unggahan");
    opt("__upload", "Unggah foto…");
    opt("", "Tanpa gambar");
    ICONS.forEach(([v, label]) => opt(v, "Ikon: " + label));
    if (p.image && !p.image.startsWith("db:") && !ICONS.some(([v]) => v === p.image)) opt(p.image, "Gambar: " + p.image.split("/").pop());
    sel.value = p.image || "";
  }

  // Foto diperkecil di browser (sisi terpanjang 720 px) sebelum diunggah, supaya ringan dimuat di semua laptop.
  async function shrinkImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) {
      throw new Error("Foto tidak bisa dibaca. Pakai JPG atau PNG (foto HEIC dari iPhone: kirim/ekspor sebagai JPG dulu).");
    }
    const k = Math.min(1, 720 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext("2d");
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/webp", 0.86);
    if (!url.startsWith("data:image/webp")) {
      url = c.toDataURL("image/png");
      if (url.length > 900000) {
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        url = c.toDataURL("image/jpeg", 0.86);
      }
    }
    return url;
  }

  async function uploadPhoto(p, file, img, sel) {
    state.uploading++;
    $("#cfg-save").disabled = true;
    setCfgMsg("Mengunggah foto…");
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error("File terlalu besar (maksimal 25 MB).");
      const data = await shrinkImage(file);
      const out = await api("image_put", { data });
      if (!out.ok) throw new Error(out.error);
      imgCache.set(out.id, data);
      p.image = "db:" + out.id;
      setPrizeImage(img, p);
      fillIconSelect(sel, p);
      touch();
      setCfgMsg("Foto terunggah. Tekan \"Simpan perubahan\" supaya dipakai di layar undian.", "ok");
    } catch (err) {
      setCfgMsg("Gagal mengunggah foto: " + err.message, "err");
    } finally {
      state.uploading--;
      $("#cfg-save").disabled = state.uploading > 0;
    }
  }

  // Bersihkan & periksa draft sebelum disimpan. Mengembalikan [config, daftar kesalahan].
  function cleanDraft(d) {
    const errs = [];
    const ids = new Set();
    const out = { sessions: [], consolation: (d.consolation || "").trim() || "Voucher" };
    d.sessions.forEach((x, si) => {
      const title = (x.title || "").trim();
      const label = title || `Sesi ke-${si + 1}`;
      if (!title) errs.push(`${label}: judul belum diisi.`);
      if (ids.has(x.id)) errs.push(`${label}: kode sesi ganda.`);
      ids.add(x.id);
      const s = { id: x.id, title, subtitle: (x.subtitle || "").trim(), prizes: [] };
      if ((x.tabLabel || "").trim()) s.tabLabel = x.tabLabel.trim();
      if (perRound(x) === 1) s.perRound = 1;
      if (!surprise(x)) s.reveal = "all";
      const names = new Set();
      x.prizes.forEach((p, pi) => {
        const name = (p.name || "").replace(/\s+/g, " ").trim();
        const qty = Math.floor(Number(p.qty));
        if (!name) { errs.push(`${label}: nama hadiah ke-${pi + 1} belum diisi.`); return; }
        if (names.has(name.toLowerCase())) errs.push(`${label}: "${name}" tertulis dua kali. Gabungkan jadi satu baris dengan jumlah lebih dari 1.`);
        names.add(name.toLowerCase());
        const nWin = p._orig ? winnersOf(x.id, p._orig) : 0;
        if (!(qty >= 1 && qty <= MAX_QTY)) errs.push(`${label}: jumlah "${name}" harus 1 sampai ${MAX_QTY}.`);
        else if (qty < nWin) errs.push(`${label}: "${name}" sudah punya ${nWin} pemenang, jumlah minimal ${nWin}.`);
        s.prizes.push({ name, qty, image: p.image || "" });
      });
      if (!s.prizes.length && !errs.some(e => e.startsWith(label))) errs.push(`${label}: belum ada hadiah.`);
      out.sessions.push(s);
    });
    if (!out.sessions.length) errs.push("Minimal harus ada satu sesi.");
    return [out, errs];
  }

  async function saveConfig() {
    if (locked()) { setCfgMsg("Selesaikan dulu putaran undian yang sedang tampil (Sah atau batalkan), lalu simpan.", "err"); return; }
    const [cfgOut, errs] = cleanDraft(state.draft);
    if (errs.length) { setCfgMsg("Belum bisa disimpan: " + errs.join(" "), "err"); return; }
    const btn = $("#cfg-save");
    btn.disabled = true;
    setCfgMsg("Menyimpan…");
    try {
      const out = await api("config_set", { config: cfgOut, base: state.cfgVer || "" });
      if (!out.ok) throw new Error(out.error);
      state.draftDirty = false;
      state.draft = null;
      state.cfgVer = null; // paksa pasang versi baru
      applyConfig(out.prizeConfig, out.prizeConfigVer);
      renderAll();
      setCfgMsg("Tersimpan. Layar undian di semua laptop admin memakai daftar ini (laptop lain dalam ±15 detik).", "ok");
    } catch (err) {
      setCfgMsg("Gagal menyimpan: " + err.message, "err");
    } finally {
      btn.disabled = state.uploading > 0;
    }
  }

  $("#cfg-save").onclick = saveConfig;
  $("#cfg-revert").onclick = async () => {
    if (state.draftDirty && !confirm("Buang semua perubahan yang belum disimpan?")) return;
    state.draftDirty = false;
    state.draft = null;
    setCfgMsg("Memuat versi terbaru…");
    state.cfgVer = null; // muat ulang dari server walau versinya sama
    await refresh();
    if (!state.draft) renderEditor();
    setCfgMsg("");
  };
  $("#cfg-add-sess").onclick = () => {
    const d = state.draft;
    const n = d.sessions.length + 1;
    d.sessions.push({ id: "s" + Date.now().toString(36), title: `Sesi ${n}`, subtitle: "Doorprize tambahan", prizes: [{ name: "", qty: 1, image: "" }] });
    touch();
    renderEditor();
    const last = $$(".cfg-sess").pop();
    if (last) { last.scrollIntoView({ behavior: "smooth", block: "start" }); const i = $(".cfg-name", last); if (i) i.focus(); }
  };
  $("#cfg-cons").addEventListener("input", e => { state.draft.consolation = e.target.value; touch(); });
  window.addEventListener("beforeunload", e => { if (state.draftDirty) { e.preventDefault(); e.returnValue = ""; } });

  // ---- Mulai ----
  updateDummyBanner();
  // Muat ulang otomatis supaya check-in baru dan verifikasi dari HP tim lain ikut tampil.
  setInterval(() => {
    if (!state.pin || document.hidden || state.spinning || state.saving || state.round) return;
    refresh();
  }, 15000);
  let savedPin = "";
  try { savedPin = sessionStorage.getItem(PIN_KEY) || ""; } catch (e) { /* abaikan */ }
  if (savedPin) login(savedPin);
})();
