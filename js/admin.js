// Halaman admin: verifikasi check-in, undian doorprize per sesi, dan rekap.
// Data ada di Supabase (schema gathering); setiap aksi admin mengirim PIN yang dicek di database.
(function () {
  const cfg = window.SITE_CONFIG;
  const prizeCfg = window.PRIZE_CONFIG || { sessions: [] };
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const VERIFIED = "Terverifikasi", WAITING = "Menunggu";
  const PIN_KEY = "sjwtss-admin-pin", SKIP_KEY = "sjwtss-skipped", ABSENT_KEY = "sjwtss-absent-log";
  const PLACEHOLDER = "assets/prizes/placeholder.svg";

  const state = {
    pin: "", checkins: [], winners: [], loaded: false,
    tab: "verif", filter: WAITING, query: "",
    sessionId: (prizeCfg.sessions[0] || {}).id,
    round: null, spinning: false, saving: false, justWon: new Set(),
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
    ["verif", "undian", "rekap", "setting"].forEach(t => { $("#tab-" + t).hidden = t !== state.tab; });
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
    if (state.tab === "setting") renderSetting();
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

  function randInt(n) {
    // Angka acak kriptografis tanpa bias modulo.
    const max = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= max);
    return buf[0] % n;
  }

  function setPrizeImage(img, p) {
    img.onerror = () => { img.onerror = null; img.src = PLACEHOLDER; };
    img.src = (p && p.image) || PLACEHOLDER;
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
      const t = el("div", "tile" + (u.winner ? " won" : "") + (drawingKeys.has(u.key) ? " drawing" : "") + (state.justWon.has(u.key) ? " just" : ""));
      t.dataset.key = u.key;
      const box = el("div", "tile-img");
      const img = el("img");
      setPrizeImage(img, u.prize);
      box.append(img);
      const win = el("p", "tile-win");
      if (u.winner) {
        win.append(el("b", "", pad(u.winner.nomor)), el("span", "", u.winner.nama));
      }
      t.append(box, el("p", "tile-name", u.prize.name), win);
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
      setPrizeImage(img, it.unit.prize);
      head.append(img, el("span", "", it.unit.prize.name));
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
    state.round = { sesi: s.id, items: open.slice(0, n).map((u, k) => ({ unit: u, pick: picks[k], absentIds: k === 0 && absentIds ? absentIds.slice() : [] })) };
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

  // ---- Mulai ----
  $("#dummy-banner").hidden = !prizeCfg.dummy;
  // Muat ulang otomatis supaya check-in baru dan verifikasi dari HP tim lain ikut tampil.
  setInterval(() => {
    if (!state.pin || document.hidden || state.spinning || state.saving || state.round) return;
    refresh();
  }, 15000);
  let savedPin = "";
  try { savedPin = sessionStorage.getItem(PIN_KEY) || ""; } catch (e) { /* abaikan */ }
  if (savedPin) login(savedPin);
})();
