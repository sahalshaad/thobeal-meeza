-- ==========================================================================
-- Thobe Al-Meeza — Phase 3: Measurement Appointments & Customer Measurements
-- Additive & non-destructive migration.
-- Adds:
--   - public.appointment_counters         (private daily APT-YYYYMMDD-XXXX)
--   - public.tailoring_appointments         (staff-only RLS; public writes via RPC)
--   - public.book_measurement_appointment() (validated public booking RPC)
--   - public.customer_measurements          (named profiles, cm/in, staff-only RLS)
--   - public.customer_measurement_history   (immutable snapshot log via trigger)
-- ==========================================================================

begin;

-- 1. Private daily counter table for sequential appointment codes
create table if not exists public.appointment_counters (
  appt_date date primary key,
  last_seq integer not null default 0 check (last_seq >= 0)
);

alter table public.appointment_counters enable row level security;
revoke all on public.appointment_counters from public, anon, authenticated;

-- 2. Measurement & consultation appointments (strictly private — NO anon table access)
create table if not exists public.tailoring_appointments (
  id uuid primary key default gen_random_uuid(),
  appointment_code text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 100),
  customer_phone text not null check (char_length(btrim(customer_phone)) between 6 and 24),
  customer_phone_norm text not null,
  appointment_type text not null default 'new_measurement'
    check (appointment_type in ('new_measurement', 'fabric_consultation', 'reuse_measurement', 'fitting')),
  fabric_source text not null default 'undecided'
    check (fabric_source in ('customer_own', 'shop_fabric', 'undecided')),
  product_id uuid references public.products(id) on delete set null,
  preferred_date date not null,
  preferred_slot text not null check (char_length(btrim(preferred_slot)) between 2 and 40),
  notes text not null default '' check (char_length(notes) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'completed', 'cancelled', 'no_show')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tailoring_appointments_date_status
  on public.tailoring_appointments (preferred_date, status);

create index if not exists idx_tailoring_appointments_customer_id
  on public.tailoring_appointments (customer_id)
  where customer_id is not null;

create index if not exists idx_tailoring_appointments_product_id
  on public.tailoring_appointments (product_id)
  where product_id is not null;

create or replace function public.set_tailoring_appointments_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_tailoring_appointments_updated_at on public.tailoring_appointments;
create trigger trg_tailoring_appointments_updated_at
  before update on public.tailoring_appointments
  for each row execute function public.set_tailoring_appointments_updated_at();

alter table public.tailoring_appointments enable row level security;

revoke all on public.tailoring_appointments from public, anon, authenticated;
grant select, insert, update, delete on public.tailoring_appointments to authenticated;

drop policy if exists "staff reads appointments" on public.tailoring_appointments;
create policy "staff reads appointments" on public.tailoring_appointments
  for select to authenticated
  using ((select public.is_staff() or public.can_manage_production()));

drop policy if exists "staff inserts appointments" on public.tailoring_appointments;
create policy "staff inserts appointments" on public.tailoring_appointments
  for insert to authenticated
  with check ((select public.is_staff() or public.can_manage_production()));

drop policy if exists "staff updates appointments" on public.tailoring_appointments;
create policy "staff updates appointments" on public.tailoring_appointments
  for update to authenticated
  using ((select public.is_staff() or public.can_manage_production()))
  with check ((select public.is_staff() or public.can_manage_production()));

drop policy if exists "owner deletes appointments" on public.tailoring_appointments;
create policy "owner deletes appointments" on public.tailoring_appointments
  for delete to authenticated
  using ((select public.is_owner()));

-- Validated public booking RPC (creates CRM customer link & returns ONLY confirmation code)
create or replace function public.book_measurement_appointment(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Qatar')::date;
  v_name text := btrim(coalesce(p_payload->>'customer_name', ''));
  v_phone text := btrim(coalesce(p_payload->>'customer_phone', ''));
  v_phone_key text := public.normalize_phone_qa(v_phone);
  v_phone_norm text := right(regexp_replace(v_phone, '[^0-9]', '', 'g'), 8);
  v_type text := coalesce(nullif(btrim(p_payload->>'appointment_type'), ''), 'new_measurement');
  v_fabric text := coalesce(nullif(btrim(p_payload->>'fabric_source'), ''), 'undecided');
  v_slot text := btrim(coalesce(p_payload->>'preferred_slot', ''));
  v_notes text := left(btrim(coalesce(p_payload->>'notes', '')), 500);
  v_date_raw text := btrim(coalesce(p_payload->>'preferred_date', ''));
  v_date date;
  v_prod_raw text := nullif(btrim(coalesce(p_payload->>'product_id', '')), '');
  v_prod_id uuid := null;
  v_customer_id uuid := null;
  v_seq integer;
  v_code text;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'INVALID_NAME';
  end if;

  if char_length(v_phone_norm) < 8 then
    raise exception 'INVALID_PHONE';
  end if;

  if v_type not in ('new_measurement', 'fabric_consultation', 'reuse_measurement', 'fitting') then
    v_type := 'new_measurement';
  end if;

  if v_fabric not in ('customer_own', 'shop_fabric', 'undecided') then
    v_fabric := 'undecided';
  end if;

  if char_length(v_slot) < 2 or char_length(v_slot) > 40 then
    raise exception 'INVALID_SLOT';
  end if;

  begin
    v_date := v_date_raw::date;
  exception when others then
    raise exception 'INVALID_DATE';
  end;

  if v_date < v_today or v_date > v_today + 120 then
    raise exception 'DATE_OUT_OF_RANGE';
  end if;

  if v_prod_raw is not null then
    begin
      v_prod_id := v_prod_raw::uuid;
    exception when others then
      raise exception 'INVALID_PRODUCT';
    end;
    if not exists (select 1 from public.products where id = v_prod_id and active = true) then
      v_prod_id := null;
    end if;
  end if;

  -- Prevent duplicate accidental spam for same phone + date + slot
  if exists (
    select 1 from public.tailoring_appointments
    where customer_phone_norm = v_phone_norm
      and preferred_date = v_date
      and preferred_slot = v_slot
      and status = 'pending'
      and created_at > now() - interval '15 minutes'
  ) then
    raise exception 'DUPLICATE_APPOINTMENT';
  end if;

  -- Upsert CRM customer record cleanly
  perform public.upsert_customer_from_tx(v_name, v_phone);
  select id into v_customer_id
  from public.customers
  where phone_key = v_phone_key
  limit 1;

  -- Gapless daily appointment code APT-YYYYMMDD-XXXX
  insert into public.appointment_counters (appt_date, last_seq)
  values (v_today, 1)
  on conflict (appt_date) do update
    set last_seq = public.appointment_counters.last_seq + 1
  returning last_seq into v_seq;

  v_code := 'APT-' || to_char(v_today, 'YYYYMMDD') || '-' || lpad(v_seq::text, 4, '0');

  insert into public.tailoring_appointments (
    appointment_code, customer_id, customer_name, customer_phone, customer_phone_norm,
    appointment_type, fabric_source, product_id, preferred_date, preferred_slot, notes, status
  ) values (
    v_code, v_customer_id, v_name, v_phone, v_phone_norm,
    v_type, v_fabric, v_prod_id, v_date, v_slot, v_notes, 'pending'
  );

  return jsonb_build_object(
    'appointment_code', v_code,
    'preferred_date', v_date,
    'preferred_slot', v_slot,
    'status', 'pending'
  );
end;
$$;

revoke all on function public.book_measurement_appointment(jsonb) from public;
grant execute on function public.book_measurement_appointment(jsonb) to anon, authenticated;

-- 3. Saved customer measurements (multiple named profiles per customer, cm/in, staff-only RLS)
create table if not exists public.customer_measurements (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  profile_name text not null default 'Default' check (char_length(btrim(profile_name)) between 1 and 80),
  unit text not null default 'cm' check (unit in ('cm', 'in')),
  neck numeric(6,2) check (neck is null or neck > 0),
  shoulder numeric(6,2) check (shoulder is null or shoulder > 0),
  bust numeric(6,2) check (bust is null or bust > 0),
  underbust numeric(6,2) check (underbust is null or underbust > 0),
  waist numeric(6,2) check (waist is null or waist > 0),
  hip numeric(6,2) check (hip is null or hip > 0),
  armhole numeric(6,2) check (armhole is null or armhole > 0),
  sleeve_length numeric(6,2) check (sleeve_length is null or sleeve_length > 0),
  bicep numeric(6,2) check (bicep is null or bicep > 0),
  wrist numeric(6,2) check (wrist is null or wrist > 0),
  front_length numeric(6,2) check (front_length is null or front_length > 0),
  back_length numeric(6,2) check (back_length is null or back_length > 0),
  full_length numeric(6,2) check (full_length is null or full_length > 0),
  skirt_length numeric(6,2) check (skirt_length is null or skirt_length > 0),
  notes text not null default '' check (char_length(notes) <= 600),
  measured_by uuid references auth.users,
  measured_at timestamptz not null default now(),
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_customer_measurements_customer
  on public.customer_measurements (customer_id, is_current desc, updated_at desc);

-- Immutable measurement history log
create table if not exists public.customer_measurement_history (
  id uuid primary key default gen_random_uuid(),
  measurement_id uuid not null references public.customer_measurements(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  profile_name text not null,
  unit text not null,
  snapshot jsonb not null,
  changed_by uuid references auth.users,
  changed_at timestamptz not null default now()
);

create index if not exists idx_measurement_history_measurement
  on public.customer_measurement_history (measurement_id, changed_at desc);

create index if not exists idx_measurement_history_customer
  on public.customer_measurement_history (customer_id, changed_at desc);

create or replace function public.log_customer_measurement_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  insert into public.customer_measurement_history (
    measurement_id, customer_id, profile_name, unit, snapshot, changed_by
  ) values (
    new.id,
    new.customer_id,
    new.profile_name,
    new.unit,
    jsonb_build_object(
      'neck', new.neck,
      'shoulder', new.shoulder,
      'bust', new.bust,
      'underbust', new.underbust,
      'waist', new.waist,
      'hip', new.hip,
      'armhole', new.armhole,
      'sleeve_length', new.sleeve_length,
      'bicep', new.bicep,
      'wrist', new.wrist,
      'front_length', new.front_length,
      'back_length', new.back_length,
      'full_length', new.full_length,
      'skirt_length', new.skirt_length,
      'notes', new.notes,
      'measured_at', new.measured_at
    ),
    auth.uid()
  );
  return new;
end;
$$;

drop trigger if exists trg_log_customer_measurement on public.customer_measurements;
create trigger trg_log_customer_measurement
  after insert or update on public.customer_measurements
  for each row execute function public.log_customer_measurement_version();

revoke all on function public.log_customer_measurement_version() from public, anon, authenticated;

alter table public.customer_measurements enable row level security;
revoke all on public.customer_measurements from public, anon, authenticated;
grant select, insert, update, delete on public.customer_measurements to authenticated;

drop policy if exists "staff reads measurements" on public.customer_measurements;
create policy "staff reads measurements" on public.customer_measurements
  for select to authenticated
  using ((select public.is_staff() or public.is_manager()));

drop policy if exists "staff inserts measurements" on public.customer_measurements;
create policy "staff inserts measurements" on public.customer_measurements
  for insert to authenticated
  with check ((select public.is_staff() or public.is_manager()));

drop policy if exists "staff updates measurements" on public.customer_measurements;
create policy "staff updates measurements" on public.customer_measurements
  for update to authenticated
  using ((select public.is_staff() or public.is_manager()))
  with check ((select public.is_staff() or public.is_manager()));

drop policy if exists "owner deletes measurements" on public.customer_measurements;
create policy "owner deletes measurements" on public.customer_measurements
  for delete to authenticated
  using ((select public.is_owner()));

alter table public.customer_measurement_history enable row level security;
revoke all on public.customer_measurement_history from public, anon, authenticated;
grant select on public.customer_measurement_history to authenticated;

drop policy if exists "staff reads measurement history" on public.customer_measurement_history;
create policy "staff reads measurement history" on public.customer_measurement_history
  for select to authenticated
  using ((select public.is_staff() or public.is_manager()));

commit;
