-- Check-in & undian doorprize End of Year Gathering SJWTSS 2026 (Supabase / Postgres).
-- Dipasang di proyek Supabase "sjwtssunitedgames", schema terpisah "gathering".
--
-- Browser hanya bisa memanggil tiga fungsi di schema public:
--   gathering_member_search(q)              -> cari nama di public.members (untuk isi otomatis)
--   gathering_checkin(p_nik, p_nama, ...)   -> check-in peserta (hanya saat check-in dibuka admin)
--   gathering_admin(p_pin, p_action, ...)   -> semua aksi admin, wajib PIN
-- Tabel di schema "gathering" tidak bisa dibaca atau diubah langsung dari luar.
--
-- PIN ADMIN diatur sendiri oleh panitia di Supabase Dashboard > SQL Editor:
--   select gathering.set_admin_pin('PIN-PILIHANMU');
-- PIN disimpan sebagai hash bcrypt. Jangan menulis PIN di repo atau chat.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists gathering;
revoke all on schema gathering from public;
revoke all on schema gathering from anon, authenticated;

create table if not exists gathering.checkins (
  nomor integer primary key,
  nik text not null unique,
  nama text not null,
  departemen text not null default '',
  member_id uuid unique,
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Terverifikasi')),
  waktu timestamptz not null default now(),
  waktu_verifikasi timestamptz
);

-- Satu baris per orang (primary key = nomor): satu orang hanya bisa menang satu kali.
create table if not exists gathering.winners (
  nomor integer primary key references gathering.checkins (nomor) on delete cascade,
  sesi text not null,
  hadiah text not null,
  waktu timestamptz not null default now()
);
create index if not exists winners_sesi_hadiah on gathering.winners (sesi, hadiah);

create table if not exists gathering.settings (
  key text primary key,
  value text not null
);
insert into gathering.settings (key, value) values ('checkin_open', 'false') on conflict (key) do nothing;

-- Penanda acak per browser HP (bukan data pribadi). Satu HP hanya untuk satu check-in dari halaman QR.
alter table gathering.checkins add column if not exists device_id text;
create unique index if not exists checkins_device_id on gathering.checkins (device_id);

-- Waktu peserta mengambil voucher (hadiah hiburan). Terisi = sudah ambil; tidak bisa diambil dua kali
-- dan tidak ikut diundi lagi.
alter table gathering.checkins add column if not exists voucher_diambil timestamptz;

-- Foto hadiah yang diunggah dari halaman admin (Pengaturan > Daftar hadiah), disimpan sebagai data URL.
-- Daftar hadiah sendiri disimpan sebagai JSON di gathering.settings (key 'prize_config').
create table if not exists gathering.prize_images (
  id uuid primary key default gen_random_uuid(),
  data text not null,
  created_at timestamptz not null default now()
);

alter table gathering.checkins enable row level security;
alter table gathering.prize_images enable row level security;
alter table gathering.winners enable row level security;
alter table gathering.settings enable row level security;
revoke all on all tables in schema gathering from public, anon, authenticated;

drop function if exists public.gathering_checkin(text, text, text, uuid);
drop function if exists gathering.do_checkin(text, text, text, uuid, boolean);

-- ---------- Fungsi internal (tidak bisa dipanggil dari browser) ----------

create or replace function gathering.set_admin_pin(p_pin text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if length(coalesce(p_pin, '')) < 8 then
    raise exception 'PIN minimal 8 karakter.';
  end if;
  insert into gathering.settings (key, value)
  values ('admin_pin_hash', extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (key) do update set value = excluded.value;
  return 'PIN admin tersimpan.';
end $$;

create or replace function gathering.norm_nik(v text)
returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(v, ''), '\s', '', 'g'))
$$;

create or replace function gathering.norm_text(v text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(btrim(coalesce(v, '')), '\s+', ' ', 'g')
$$;

create or replace function gathering.checkin_row(c gathering.checkins)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'nomor', c.nomor, 'waktu', c.waktu, 'nik', c.nik, 'nama', c.nama, 'departemen', c.departemen,
    'status', c.status, 'waktu_verifikasi', c.waktu_verifikasi, 'terdaftar', c.member_id is not null,
    'voucher', c.voucher_diambil)
$$;

-- Satu NIK = satu nomor undian. Check-in ulang dengan NIK yang sama mengembalikan nomor yang sama
-- dan tidak mengubah nama yang tersimpan. Bila nama dipilih dari daftar karyawan, nama dan departemen
-- diambil dari public.members, dan satu nama karyawan hanya bisa dipakai oleh satu NIK.
-- Check-in dari halaman QR membawa p_device (penanda browser HP): satu HP hanya bisa membuat satu check-in.
create or replace function gathering.do_checkin(p_nik text, p_nama text, p_departemen text, p_member_id uuid, p_by_admin boolean, p_device text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_nik text := gathering.norm_nik(p_nik);
  v_nama text := gathering.norm_text(p_nama);
  v_dept text := gathering.norm_text(p_departemen);
  v_member_id uuid := null;
  v_device text := nullif(left(btrim(coalesce(p_device, '')), 64), '');
  v_row gathering.checkins;
  v_other integer;
  v_nomor integer;
begin
  if p_member_id is not null then
    select m.id, gathering.norm_text(m.name), gathering.norm_text(m.dept)
      into v_member_id, v_nama, v_dept
      from public.members m where m.id = p_member_id;
    if v_member_id is null then
      v_nama := gathering.norm_text(p_nama);
      v_dept := gathering.norm_text(p_departemen);
    end if;
  end if;
  if v_nik = '' or v_nama = '' then
    return jsonb_build_object('ok', false, 'error', 'Nama dan NIK wajib diisi.');
  end if;
  if length(v_nik) > 30 or length(v_nama) > 100 or length(v_dept) > 100 then
    return jsonb_build_object('ok', false, 'error', 'Isian terlalu panjang.');
  end if;

  perform pg_advisory_xact_lock(hashtext('gathering.checkin'));

  select * into v_row from gathering.checkins c where c.nik = v_nik;
  if found then
    if p_by_admin and v_row.status <> 'Terverifikasi' then
      update gathering.checkins c set status = 'Terverifikasi', waktu_verifikasi = now()
        where c.nomor = v_row.nomor returning * into v_row;
    end if;
    return jsonb_build_object('ok', true, 'baru', false, 'nomor', v_row.nomor, 'status', v_row.status,
      'namaCocok', lower(v_row.nama) = lower(v_nama));
  end if;

  if v_device is not null then
    select c.nomor into v_other from gathering.checkins c where c.device_id = v_device;
    if v_other is not null then
      return jsonb_build_object('ok', false, 'code', 'device_used', 'nomor', v_other,
        'error', format('HP ini sudah dipakai check-in (nomor %s). Satu HP untuk satu orang. Kalau datanya salah, minta tim pendaftaran menghapus check-in itu dulu.', lpad(v_other::text, 3, '0')));
    end if;
  end if;

  if v_member_id is not null and exists (select 1 from gathering.checkins c where c.member_id = v_member_id) then
    return jsonb_build_object('ok', false, 'code', 'member_used',
      'error', 'Nama ini sudah check-in dengan NIK lain. Hubungi tim pendaftaran.');
  end if;

  -- Nomor tidak pernah dipakai ulang (juga setelah check-in dihapus), kecuali setelah reset data uji coba.
  select greatest(coalesce(max(c.nomor), 0),
                  coalesce((select s.value::integer from gathering.settings s where s.key = 'last_nomor'), 0)) + 1
    into v_nomor from gathering.checkins c;
  insert into gathering.settings (key, value) values ('last_nomor', v_nomor::text)
    on conflict (key) do update set value = excluded.value;
  insert into gathering.checkins (nomor, nik, nama, departemen, member_id, device_id, status, waktu_verifikasi)
  values (v_nomor, v_nik, v_nama, v_dept, v_member_id, v_device,
          case when p_by_admin then 'Terverifikasi' else 'Menunggu' end,
          case when p_by_admin then now() end)
  returning * into v_row;
  return jsonb_build_object('ok', true, 'baru', true, 'nomor', v_row.nomor, 'status', v_row.status,
    'namaCocok', true, 'nama', v_row.nama, 'departemen', v_row.departemen, 'terdaftar', v_member_id is not null);
end $$;

-- ---------- Fungsi yang bisa dipanggil dari browser ----------

-- Cari nama karyawan (min. 2 huruf, maks. 8 hasil). Expat tidak ikut check-in, jadi tidak ditampilkan.
create or replace function public.gathering_member_search(q text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with term as (
    select lower(gathering.norm_text(q)) as t
  ), hits as (
    select m.id, m.name, m.dept
      from public.members m, term
     where length(term.t) >= 2
       and coalesce(m.dept, '') <> 'Expat'
       and strpos(lower(m.name), term.t) > 0
     order by (strpos(lower(m.name), term.t) = 1) desc, m.name
     limit 8
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'nama', h.name, 'departemen', h.dept)), '[]'::jsonb) from hits h
$$;

create or replace function public.gathering_checkin(p_nik text, p_nama text, p_departemen text default '', p_member_id uuid default null, p_device_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select s.value from gathering.settings s where s.key = 'checkin_open'), 'false') <> 'true' then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'Check-in belum dibuka. Tanyakan ke tim pendaftaran.');
  end if;
  if length(btrim(coalesce(p_device_id, ''))) < 8 then
    return jsonb_build_object('ok', false, 'code', 'old_page', 'error', 'Halaman perlu dimuat ulang. Tutup lalu buka lagi halaman check-in.');
  end if;
  return gathering.do_checkin(p_nik, p_nama, p_departemen, p_member_id, false, p_device_id);
end $$;

create or replace function public.gathering_admin(p_pin text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
  v_hash text;
  v_nomor integer;
  v_row gathering.checkins;
  v_sesi text;
  v_hadiah text;
  v_jumlah integer;
  v_n integer;
  v_cfg jsonb;
  v_old jsonb;
  v_ver text;
  v_bad text;
begin
  select s.value into v_hash from gathering.settings s where s.key = 'admin_pin_hash';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'auth', false,
      'error', 'PIN admin belum diatur. Jalankan select gathering.set_admin_pin(''...'') di SQL Editor Supabase.');
  end if;
  if p_pin is null or extensions.crypt(p_pin, v_hash) <> v_hash then
    perform pg_sleep(1);
    return jsonb_build_object('ok', false, 'auth', false, 'error', 'PIN salah.');
  end if;

  if p_action = 'list' then
    return jsonb_build_object(
      'ok', true,
      'checkins', (select coalesce(jsonb_agg(gathering.checkin_row(c) order by c.nomor), '[]'::jsonb) from gathering.checkins c),
      'winners', (select coalesce(jsonb_agg(jsonb_build_object(
                    'waktu', w.waktu, 'sesi', w.sesi, 'hadiah', w.hadiah, 'nomor', w.nomor,
                    'nik', c.nik, 'nama', c.nama, 'departemen', c.departemen) order by w.waktu), '[]'::jsonb)
                  from gathering.winners w join gathering.checkins c on c.nomor = w.nomor),
      'checkinOpen', coalesce((select s.value from gathering.settings s where s.key = 'checkin_open'), 'false') = 'true',
      'prizeConfig', (select s.value::jsonb from gathering.settings s where s.key = 'prize_config'),
      'prizeConfigVer', (select s.value from gathering.settings s where s.key = 'prize_config_ver'),
      'serverTime', now());

  -- Simpan daftar hadiah & sesi. p_args.base = versi yang sedang diedit (tolak bila sudah diubah perangkat lain).
  elsif p_action = 'config_set' then
    v_cfg := a->'config';
    if v_cfg is null or jsonb_typeof(v_cfg->'sessions') <> 'array' or jsonb_array_length(v_cfg->'sessions') = 0 then
      return jsonb_build_object('ok', false, 'error', 'Daftar sesi kosong atau tidak valid.');
    end if;
    if length(v_cfg::text) > 200000 then
      return jsonb_build_object('ok', false, 'error', 'Daftar hadiah terlalu besar.');
    end if;
    perform pg_advisory_xact_lock(hashtext('gathering.win'));
    select s.value into v_ver from gathering.settings s where s.key = 'prize_config_ver';
    if coalesce(v_ver, '') <> coalesce(a->>'base', '') then
      return jsonb_build_object('ok', false, 'code', 'stale',
        'error', 'Daftar hadiah sudah diubah dari perangkat lain. Tekan "Batalkan perubahan" untuk memuat versi terbaru, lalu ulangi.');
    end if;
    select s.value::jsonb into v_old from gathering.settings s where s.key = 'prize_config';
    -- Pemenang yang sudah ada tidak boleh kehilangan hadiahnya (sesi/hadiah dihapus, diganti nama, atau jumlah kurang).
    select string_agg(format('%s (%s pemenang)', x.hadiah, x.n), ', ') into v_bad
    from (select w.sesi, w.hadiah, count(*) n from gathering.winners w group by 1, 2) x
    where (exists (select 1 from jsonb_array_elements(v_cfg->'sessions') e where e->>'id' = x.sesi)
           or exists (select 1 from jsonb_array_elements(coalesce(v_old->'sessions', '[]'::jsonb)) e where e->>'id' = x.sesi))
      and not exists (
        select 1 from jsonb_array_elements(v_cfg->'sessions') e, jsonb_array_elements(e->'prizes') p
        where e->>'id' = x.sesi and p->>'name' = x.hadiah and coalesce((p->>'qty')::integer, 0) >= x.n);
    if v_bad is not null then
      return jsonb_build_object('ok', false, 'error',
        'Hadiah ini sudah ada pemenangnya, jadi tidak bisa dihapus, diganti nama, atau dikurangi di bawah jumlah pemenang: ' || v_bad);
    end if;
    v_ver := to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
    insert into gathering.settings (key, value) values ('prize_config', v_cfg::text)
      on conflict (key) do update set value = excluded.value;
    insert into gathering.settings (key, value) values ('prize_config_ver', v_ver)
      on conflict (key) do update set value = excluded.value;
    -- Foto yang tidak dipakai lagi (dan bukan unggahan baru yang belum disimpan) dibuang.
    delete from gathering.prize_images i
    where i.created_at < now() - interval '1 day'
      and position(('db:' || i.id::text) in v_cfg::text) = 0;
    return jsonb_build_object('ok', true, 'prizeConfig', v_cfg, 'prizeConfigVer', v_ver);

  elsif p_action = 'image_put' then
    if coalesce(a->>'data', '') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then
      return jsonb_build_object('ok', false, 'error', 'Format foto tidak didukung (pakai JPG, PNG, atau WebP).');
    end if;
    if length(a->>'data') > 1500000 then
      return jsonb_build_object('ok', false, 'error', 'Foto terlalu besar.');
    end if;
    insert into gathering.prize_images (data) values (a->>'data') returning id::text into v_ver;
    return jsonb_build_object('ok', true, 'id', v_ver);

  elsif p_action = 'images' then
    return jsonb_build_object('ok', true, 'images', (
      select coalesce(jsonb_object_agg(i.id::text, i.data), '{}'::jsonb)
      from gathering.prize_images i
      where i.id::text in (select jsonb_array_elements_text(coalesce(a->'ids', '[]'::jsonb)) limit 200)));

  elsif p_action = 'verify' then
    v_nomor := (a->>'nomor')::integer;
    if coalesce(a->>'status', '') = 'Menunggu' then
      if exists (select 1 from gathering.winners w where w.nomor = v_nomor) then
        return jsonb_build_object('ok', false, 'error', 'Nomor ini sudah menang. Batalkan kemenangannya dulu di tab Rekap.');
      end if;
      if exists (select 1 from gathering.checkins c where c.nomor = v_nomor and c.voucher_diambil is not null) then
        return jsonb_build_object('ok', false, 'error', 'Nomor ini sudah mengambil voucher. Batalkan dulu di tab Rekap.');
      end if;
      update gathering.checkins c set status = 'Menunggu', waktu_verifikasi = null where c.nomor = v_nomor returning * into v_row;
    else
      update gathering.checkins c set status = 'Terverifikasi', waktu_verifikasi = now() where c.nomor = v_nomor returning * into v_row;
    end if;
    if v_row.nomor is null then
      return jsonb_build_object('ok', false, 'error', format('Nomor %s tidak ditemukan.', v_nomor));
    end if;
    return jsonb_build_object('ok', true, 'nomor', v_row.nomor, 'status', v_row.status);

  elsif p_action = 'checkin' then
    return gathering.do_checkin(a->>'nik', a->>'nama', a->>'departemen', nullif(a->>'member_id', '')::uuid, true);

  elsif p_action = 'win' then
    v_nomor := (a->>'nomor')::integer;
    v_sesi := gathering.norm_text(a->>'sesi');
    v_hadiah := gathering.norm_text(a->>'hadiah');
    v_jumlah := greatest(coalesce((a->>'jumlah')::integer, 1), 1);
    if v_sesi = '' or v_hadiah = '' then
      return jsonb_build_object('ok', false, 'error', 'Sesi dan hadiah wajib diisi.');
    end if;
    perform pg_advisory_xact_lock(hashtext('gathering.win'));
    select * into v_row from gathering.checkins c where c.nomor = v_nomor;
    if not found then
      return jsonb_build_object('ok', false, 'error', format('Nomor %s tidak ditemukan.', v_nomor));
    end if;
    if v_row.status <> 'Terverifikasi' then
      return jsonb_build_object('ok', false, 'code', 'unverified', 'error', format('Nomor %s belum terverifikasi.', v_nomor));
    end if;
    if exists (select 1 from gathering.winners w where w.nomor = v_nomor) then
      return jsonb_build_object('ok', false, 'code', 'already', 'error', format('Nomor %s sudah mendapat hadiah.', v_nomor));
    end if;
    if v_row.voucher_diambil is not null then
      return jsonb_build_object('ok', false, 'code', 'voucher', 'error', format('Nomor %s sudah mengambil voucher.', v_nomor));
    end if;
    select count(*) into v_n from gathering.winners w where w.sesi = v_sesi and w.hadiah = v_hadiah;
    if v_n >= v_jumlah then
      return jsonb_build_object('ok', false, 'code', 'soldout', 'error', format('Hadiah "%s" sudah habis diundi.', v_hadiah));
    end if;
    insert into gathering.winners (nomor, sesi, hadiah) values (v_nomor, v_sesi, v_hadiah);
    return jsonb_build_object('ok', true, 'winner',
      jsonb_build_object('sesi', v_sesi, 'hadiah', v_hadiah, 'nomor', v_nomor, 'nama', v_row.nama));

  -- Tandai voucher sudah/belum diambil. p_args.ambil = false membatalkan (salah klik).
  elsif p_action = 'voucher' then
    v_nomor := (a->>'nomor')::integer;
    perform pg_advisory_xact_lock(hashtext('gathering.win'));
    select * into v_row from gathering.checkins c where c.nomor = v_nomor;
    if not found then
      return jsonb_build_object('ok', false, 'error', format('Nomor %s tidak ditemukan.', v_nomor));
    end if;
    if coalesce((a->>'ambil')::boolean, true) then
      if v_row.voucher_diambil is not null then
        return jsonb_build_object('ok', false, 'code', 'already', 'voucher', v_row.voucher_diambil,
          'error', format('Voucher %s %s SUDAH DIAMBIL pukul %s.', lpad(v_nomor::text, 3, '0'), v_row.nama,
                          to_char(v_row.voucher_diambil at time zone 'Asia/Jakarta', 'HH24.MI')));
      end if;
      if v_row.status <> 'Terverifikasi' then
        return jsonb_build_object('ok', false, 'error', format('Nomor %s belum terverifikasi.', v_nomor));
      end if;
      if exists (select 1 from gathering.winners w where w.nomor = v_nomor) then
        return jsonb_build_object('ok', false, 'error', format('Nomor %s pemenang doorprize, bukan penerima voucher.', v_nomor));
      end if;
      update gathering.checkins c set voucher_diambil = now() where c.nomor = v_nomor returning * into v_row;
    else
      update gathering.checkins c set voucher_diambil = null where c.nomor = v_nomor returning * into v_row;
    end if;
    return jsonb_build_object('ok', true, 'nomor', v_row.nomor, 'voucher', v_row.voucher_diambil);

  elsif p_action = 'cancel' then
    delete from gathering.winners w where w.nomor = (a->>'nomor')::integer returning w.nomor into v_nomor;
    if v_nomor is null then
      return jsonb_build_object('ok', false, 'error', format('Pemenang dengan nomor %s tidak ditemukan.', a->>'nomor'));
    end if;
    return jsonb_build_object('ok', true, 'nomor', v_nomor);

  elsif p_action = 'delete' then
    v_nomor := (a->>'nomor')::integer;
    if exists (select 1 from gathering.winners w where w.nomor = v_nomor) then
      return jsonb_build_object('ok', false, 'error', 'Nomor ini sudah menang. Batalkan kemenangannya dulu di tab Rekap.');
    end if;
    delete from gathering.checkins c where c.nomor = v_nomor returning c.nomor into v_n;
    if v_n is null then
      return jsonb_build_object('ok', false, 'error', format('Nomor %s tidak ditemukan.', v_nomor));
    end if;
    return jsonb_build_object('ok', true, 'nomor', v_nomor);

  -- Hapus pemenang (semua sesi, atau satu sesi bila p_args.sesi diisi). Data check-in tetap.
  elsif p_action = 'reset_winners' then
    if coalesce(a->>'konfirmasi', '') <> 'HAPUS' then
      return jsonb_build_object('ok', false, 'error', 'Ketik HAPUS untuk konfirmasi.');
    end if;
    v_sesi := nullif(gathering.norm_text(a->>'sesi'), '');
    delete from gathering.winners w where v_sesi is null or w.sesi = v_sesi;
    get diagnostics v_n = row_count;
    return jsonb_build_object('ok', true, 'dihapus', v_n, 'sesi', v_sesi);

  elsif p_action = 'set_open' then
    update gathering.settings s set value = case when (a->>'open')::boolean then 'true' else 'false' end
      where s.key = 'checkin_open';
    return jsonb_build_object('ok', true, 'checkinOpen', (a->>'open')::boolean);

  elsif p_action = 'reset' then
    if coalesce(a->>'konfirmasi', '') <> 'HAPUS' then
      return jsonb_build_object('ok', false, 'error', 'Ketik HAPUS untuk konfirmasi.');
    end if;
    select count(*) into v_n from gathering.checkins;
    delete from gathering.winners where true;
    delete from gathering.checkins where true;
    delete from gathering.settings s where s.key = 'last_nomor';
    return jsonb_build_object('ok', true, 'dihapus', v_n);

  end if;
  return jsonb_build_object('ok', false, 'error', 'Aksi admin tidak dikenal.');
end $$;

-- ---------- Hak akses ----------
revoke all on all functions in schema gathering from public, anon, authenticated;
revoke all on function public.gathering_member_search(text) from public;
revoke all on function public.gathering_checkin(text, text, text, uuid, text) from public;
revoke all on function public.gathering_admin(text, text, jsonb) from public;
grant execute on function public.gathering_member_search(text) to anon, authenticated;
grant execute on function public.gathering_checkin(text, text, text, uuid, text) to anon, authenticated;
grant execute on function public.gathering_admin(text, text, jsonb) to anon, authenticated;
