-- ==========================================================================
-- Thobe Al-Meeza — Phase 4: Tailoring Orders, Stitching Stages, Tailor
-- Assignment, Alterations, Private Reference Photos & Public Job Tracker.
-- Additive & non-destructive migration.
-- ==========================================================================

begin;

-- 1. Extend employees with tailor flags (non-destructive)
alter table public.employees
  add column if not exists is_tailor boolean not null default false,
  add column if not exists specialty text not null default '' check (char_length(specialty) <= 100);

-- 2. Sequential counter for tailoring job numbers (TM-JOB-0001)
insert into public.receipt_counters (key, prefix, last_no)
values ('tailoring_job', 'TM-JOB', 0)
on conflict (key) do nothing;

-- 3. Widen material_stock_movements.movement_type for tailoring fabric use/reversal
do $$
declare
  v_con text;
begin
  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.material_stock_movements'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%movement_type%'
  loop
    execute format('alter table public.material_stock_movements drop constraint %I', v_con);
  end loop;
end $$;

alter table public.material_stock_movements
  add constraint material_stock_movements_movement_type_check
  check (movement_type in (
    'opening_stock','purchase_in','purchase_cancel',
    'prod_use','prod_waste','prod_return','adjustment',
    'tailoring_out','tailoring_return'
  ));

-- 4. Private Storage Bucket for reference & alteration photos (staff-only, 4 MB, NO SVG)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tailoring-photos', 'tailoring-photos', false, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 4194304,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "staff reads tailoring photos" on storage.objects;
create policy "staff reads tailoring photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'tailoring-photos' and (select public.is_staff() or public.can_manage_production()));

drop policy if exists "staff uploads tailoring photos" on storage.objects;
create policy "staff uploads tailoring photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tailoring-photos'
    and (select public.is_staff() or public.is_manager())
    and name ~ '^(jobs|alt)/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
  );

drop policy if exists "staff updates tailoring photos" on storage.objects;
create policy "staff updates tailoring photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'tailoring-photos' and (select public.is_staff() or public.is_manager()))
  with check (
    bucket_id = 'tailoring-photos'
    and (select public.is_staff() or public.is_manager())
    and name ~ '^(jobs|alt)/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
  );

drop policy if exists "owner deletes tailoring photos" on storage.objects;
create policy "owner deletes tailoring photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'tailoring-photos' and (select public.is_owner()));

-- Helper: active employee ID for current auth.uid() (used to scope tailor/production_staff rows)
create or replace function public.current_employee_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select e.id
  from public.employees e
  where e.user_id = auth.uid()
    and e.status = 'active'
  limit 1;
$$;

revoke all on function public.current_employee_id() from public, anon;
grant execute on function public.current_employee_id() to authenticated;

-- 5. Core Tailoring Orders / Job Tickets
create table if not exists public.tailoring_orders (
  id uuid primary key default gen_random_uuid(),
  job_number text not null unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  appointment_id uuid references public.tailoring_appointments(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  design_title text not null check (char_length(btrim(design_title)) between 2 and 160),
  fabric_source text not null default 'customer_own'
    check (fabric_source in ('customer_own', 'shop_fabric', 'mixed')),
  fabric_material_id uuid references public.materials(id) on delete set null,
  fabric_meters numeric(10,3) check (fabric_meters is null or fabric_meters > 0),
  fabric_deducted boolean not null default false,
  fabric_notes text not null default '' check (char_length(fabric_notes) <= 400),
  measurement_id uuid references public.customer_measurements(id) on delete set null,
  measurement_snapshot jsonb not null default '{}'::jsonb,
  stitching_notes text not null default '' check (char_length(stitching_notes) <= 1000),
  reference_photo_paths text[] not null default array[]::text[],
  assigned_tailor_id uuid references public.employees(id) on delete set null,
  stage text not null default 'received'
    check (stage in ('received','cutting','stitching','finishing','trial','alteration','ready','delivered','cancelled')),
  priority text not null default 'normal'
    check (priority in ('normal', 'urgent')),
  trial_date date,
  delivery_date date not null,
  total_price_qar numeric(12,2) not null default 0 check (total_price_qar >= 0),
  advance_paid_qar numeric(12,2) not null default 0 check (advance_paid_qar >= 0),
  balance_due_qar numeric(12,2) generated always as (greatest(total_price_qar - advance_paid_qar, 0)) stored,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tailoring_orders_stage_delivery
  on public.tailoring_orders (stage, delivery_date);

create index if not exists idx_tailoring_orders_customer
  on public.tailoring_orders (customer_id, created_at desc);

create index if not exists idx_tailoring_orders_tailor
  on public.tailoring_orders (assigned_tailor_id, stage)
  where assigned_tailor_id is not null;

create index if not exists idx_tailoring_orders_appointment
  on public.tailoring_orders (appointment_id)
  where appointment_id is not null;

-- 6. Stage change audit log
create table if not exists public.tailoring_stage_logs (
  id uuid primary key default gen_random_uuid(),
  tailoring_order_id uuid not null references public.tailoring_orders(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  note text not null default '' check (char_length(note) <= 300),
  changed_by uuid references auth.users,
  changed_at timestamptz not null default now()
);

create index if not exists idx_tailoring_stage_logs_order
  on public.tailoring_stage_logs (tailoring_order_id, changed_at desc);

-- Guard trigger: tailor role cannot change prices/payments/assignment/cancel, and auto-logs stage transitions
create or replace function public.trg_tailoring_orders_guard_and_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();

    if (not public.is_staff() and not public.is_manager() and public.is_production_staff()) then
      if new.total_price_qar is distinct from old.total_price_qar
         or new.advance_paid_qar is distinct from old.advance_paid_qar
         or new.assigned_tailor_id is distinct from old.assigned_tailor_id
         or new.customer_id is distinct from old.customer_id
         or (new.stage = 'cancelled' and old.stage <> 'cancelled') then
        raise exception 'TAILOR_FIELD_RESTRICTED';
      end if;
    end if;

    if new.stage = 'delivered' and old.stage <> 'delivered' and new.delivered_at is null then
      new.delivered_at := now();
    end if;
    if new.stage = 'cancelled' and old.stage <> 'cancelled' and new.cancelled_at is null then
      new.cancelled_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_tailoring_orders_before on public.tailoring_orders;
create trigger trg_tailoring_orders_before
  before update on public.tailoring_orders
  for each row execute function public.trg_tailoring_orders_guard_and_log();

create or replace function public.trg_tailoring_orders_stage_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.stage is distinct from old.stage) then
    insert into public.tailoring_stage_logs (tailoring_order_id, from_stage, to_stage, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.stage else null end, new.stage, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_tailoring_orders_after on public.tailoring_orders;
create trigger trg_tailoring_orders_after
  after insert or update on public.tailoring_orders
  for each row execute function public.trg_tailoring_orders_stage_audit();

revoke all on function public.trg_tailoring_orders_guard_and_log() from public, anon, authenticated;
revoke all on function public.trg_tailoring_orders_stage_audit() from public, anon, authenticated;

-- RLS on tailoring_orders
alter table public.tailoring_orders enable row level security;
revoke all on public.tailoring_orders from public, anon, authenticated;
grant select, insert, update, delete on public.tailoring_orders to authenticated;

drop policy if exists "staff and assigned tailors read orders" on public.tailoring_orders;
create policy "staff and assigned tailors read orders" on public.tailoring_orders
  for select to authenticated
  using (
    (select public.is_staff() or public.is_manager())
    or (
      (select public.is_production_staff())
      and assigned_tailor_id = (select public.current_employee_id())
    )
  );

drop policy if exists "staff inserts tailoring orders" on public.tailoring_orders;
create policy "staff inserts tailoring orders" on public.tailoring_orders
  for insert to authenticated
  with check ((select public.is_staff() or public.is_manager()));

drop policy if exists "staff and assigned tailors update orders" on public.tailoring_orders;
create policy "staff and assigned tailors update orders" on public.tailoring_orders
  for update to authenticated
  using (
    (select public.is_staff() or public.is_manager())
    or (
      (select public.is_production_staff())
      and assigned_tailor_id = (select public.current_employee_id())
    )
  )
  with check (
    (select public.is_staff() or public.is_manager())
    or (
      (select public.is_production_staff())
      and assigned_tailor_id = (select public.current_employee_id())
    )
  );

drop policy if exists "owner deletes tailoring orders" on public.tailoring_orders;
create policy "owner deletes tailoring orders" on public.tailoring_orders
  for delete to authenticated
  using ((select public.is_owner()));

-- RLS on tailoring_stage_logs
alter table public.tailoring_stage_logs enable row level security;
revoke all on public.tailoring_stage_logs from public, anon, authenticated;
grant select on public.tailoring_stage_logs to authenticated;

drop policy if exists "staff reads tailoring stage logs" on public.tailoring_stage_logs;
create policy "staff reads tailoring stage logs" on public.tailoring_stage_logs
  for select to authenticated
  using (
    (select public.is_staff() or public.is_manager())
    or exists (
      select 1 from public.tailoring_orders o
      where o.id = tailoring_order_id
        and o.assigned_tailor_id = (select public.current_employee_id())
    )
  );

-- 7. Alterations (linked to a tailoring job OR standalone walk-in)
create table if not exists public.tailoring_alterations (
  id uuid primary key default gen_random_uuid(),
  tailoring_order_id uuid references public.tailoring_orders(id) on delete set null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  description text not null check (char_length(btrim(description)) between 3 and 400),
  reason text not null default 'post_trial_fit'
    check (reason in ('post_trial_fit', 'customer_request', 'repair', 'walk_in')),
  is_chargeable boolean not null default false,
  fee_qar numeric(12,2) not null default 0 check (fee_qar >= 0),
  paid_qar numeric(12,2) not null default 0 check (paid_qar >= 0),
  assigned_tailor_id uuid references public.employees(id) on delete set null,
  due_date date,
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'ready', 'delivered', 'cancelled')),
  notes text not null default '' check (char_length(notes) <= 500),
  photo_paths text[] not null default array[]::text[],
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tailoring_alterations_order
  on public.tailoring_alterations (tailoring_order_id)
  where tailoring_order_id is not null;

create index if not exists idx_tailoring_alterations_customer
  on public.tailoring_alterations (customer_id, created_at desc);

create index if not exists idx_tailoring_alterations_status_due
  on public.tailoring_alterations (status, due_date);

create or replace function public.set_tailoring_alterations_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_tailoring_alterations_updated_at on public.tailoring_alterations;
create trigger trg_tailoring_alterations_updated_at
  before update on public.tailoring_alterations
  for each row execute function public.set_tailoring_alterations_updated_at();

revoke all on function public.set_tailoring_alterations_updated_at() from public, anon, authenticated;

alter table public.tailoring_alterations enable row level security;
revoke all on public.tailoring_alterations from public, anon, authenticated;
grant select, insert, update, delete on public.tailoring_alterations to authenticated;

drop policy if exists "staff and assigned tailors read alterations" on public.tailoring_alterations;
create policy "staff and assigned tailors read alterations" on public.tailoring_alterations
  for select to authenticated
  using (
    (select public.is_staff() or public.is_manager())
    or (
      (select public.is_production_staff())
      and assigned_tailor_id = (select public.current_employee_id())
    )
  );

drop policy if exists "staff inserts alterations" on public.tailoring_alterations;
create policy "staff inserts alterations" on public.tailoring_alterations
  for insert to authenticated
  with check ((select public.is_staff() or public.is_manager()));

drop policy if exists "staff and assigned tailors update alterations" on public.tailoring_alterations;
create policy "staff and assigned tailors update alterations" on public.tailoring_alterations
  for update to authenticated
  using (
    (select public.is_staff() or public.is_manager())
    or (
      (select public.is_production_staff())
      and assigned_tailor_id = (select public.current_employee_id())
    )
  )
  with check (
    (select public.is_staff() or public.is_manager())
    or (
      (select public.is_production_staff())
      and assigned_tailor_id = (select public.current_employee_id())
    )
  );

drop policy if exists "owner deletes alterations" on public.tailoring_alterations;
create policy "owner deletes alterations" on public.tailoring_alterations
  for delete to authenticated
  using ((select public.is_owner()));

-- 8. Atomic Create Job RPC (gapless TM-JOB-0001 + frozen measurement_snapshot)
create or replace function public.create_tailoring_job(p_payload jsonb)
returns public.tailoring_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq bigint;
  v_job_no text;
  v_meas_id uuid := nullif(btrim(coalesce(p_payload->>'measurement_id', '')), '')::uuid;
  v_appt_id uuid := nullif(btrim(coalesce(p_payload->>'appointment_id', '')), '')::uuid;
  v_snap jsonb := '{}'::jsonb;
  v_m public.customer_measurements%rowtype;
  v_row public.tailoring_orders%rowtype;
begin
  if not (public.is_staff() or public.is_manager()) then
    raise exception 'UNAUTHORIZED';
  end if;

  if v_meas_id is not null then
    select * into v_m from public.customer_measurements where id = v_meas_id;
    if found then
      v_snap := jsonb_build_object(
        'profile_name', v_m.profile_name,
        'unit', v_m.unit,
        'neck', v_m.neck,
        'shoulder', v_m.shoulder,
        'bust', v_m.bust,
        'underbust', v_m.underbust,
        'waist', v_m.waist,
        'hip', v_m.hip,
        'armhole', v_m.armhole,
        'sleeve_length', v_m.sleeve_length,
        'bicep', v_m.bicep,
        'wrist', v_m.wrist,
        'front_length', v_m.front_length,
        'back_length', v_m.back_length,
        'full_length', v_m.full_length,
        'skirt_length', v_m.skirt_length,
        'notes', v_m.notes,
        'frozen_at', now()
      );
    end if;
  end if;

  update public.receipt_counters
  set last_no = last_no + 1
  where key = 'tailoring_job'
  returning last_no into v_seq;

  v_job_no := 'TM-JOB-' || lpad(v_seq::text, 4, '0');

  insert into public.tailoring_orders (
    job_number, customer_id, appointment_id, product_id, design_title,
    fabric_source, fabric_material_id, fabric_meters, fabric_notes,
    measurement_id, measurement_snapshot, stitching_notes, assigned_tailor_id,
    priority, trial_date, delivery_date, total_price_qar, created_by
  ) values (
    v_job_no,
    (p_payload->>'customer_id')::uuid,
    v_appt_id,
    nullif(btrim(coalesce(p_payload->>'product_id', '')), '')::uuid,
    btrim(coalesce(p_payload->>'design_title', '')),
    coalesce(nullif(btrim(p_payload->>'fabric_source'), ''), 'customer_own'),
    nullif(btrim(coalesce(p_payload->>'fabric_material_id', '')), '')::uuid,
    nullif(btrim(coalesce(p_payload->>'fabric_meters', '')), '')::numeric,
    left(btrim(coalesce(p_payload->>'fabric_notes', '')), 400),
    v_meas_id,
    v_snap,
    left(btrim(coalesce(p_payload->>'stitching_notes', '')), 1000),
    nullif(btrim(coalesce(p_payload->>'assigned_tailor_id', '')), '')::uuid,
    coalesce(nullif(btrim(p_payload->>'priority'), ''), 'normal'),
    nullif(btrim(coalesce(p_payload->>'trial_date', '')), '')::date,
    (p_payload->>'delivery_date')::date,
    coalesce(nullif(btrim(p_payload->>'total_price_qar'), '')::numeric, 0),
    auth.uid()
  )
  returning * into v_row;

  if v_appt_id is not null then
    update public.tailoring_appointments
    set status = 'completed'
    where id = v_appt_id;
  end if;

  return v_row;
end;
$$;

revoke all on function public.create_tailoring_job(jsonb) from public, anon;
grant execute on function public.create_tailoring_job(jsonb) to authenticated;

-- 9. Idempotent Shop-Fabric Stock Deduction & Reversal RPCs
create or replace function public.deduct_tailoring_fabric(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.tailoring_orders%rowtype;
  v_mat public.materials%rowtype;
  v_after numeric(12,3);
begin
  if not (public.is_staff() or public.is_manager()) then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_job from public.tailoring_orders where id = p_job_id for update;
  if not found then raise exception 'JOB_NOT_FOUND'; end if;
  if v_job.fabric_deducted then
    return jsonb_build_object('deducted', false, 'already_deducted', true);
  end if;
  if v_job.fabric_source not in ('shop_fabric', 'mixed') then
    raise exception 'NOT_SHOP_FABRIC';
  end if;
  if v_job.fabric_material_id is null or coalesce(v_job.fabric_meters, 0) <= 0 then
    raise exception 'MATERIAL_AND_METERS_REQUIRED';
  end if;

  select * into v_mat from public.materials where id = v_job.fabric_material_id for update;
  if not found then raise exception 'MATERIAL_NOT_FOUND'; end if;
  if v_mat.stock_qty < v_job.fabric_meters then
    raise exception 'INSUFFICIENT_FABRIC_STOCK';
  end if;

  v_after := v_mat.stock_qty - v_job.fabric_meters;
  update public.materials set stock_qty = v_after, updated_at = now() where id = v_mat.id;

  insert into public.material_stock_movements (
    material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
  ) values (
    v_mat.id, 'tailoring_out', -v_job.fabric_meters, v_after, 'tailoring_order', v_job.id,
    'Fabric allocated for ' || v_job.job_number, auth.uid()
  );

  update public.tailoring_orders set fabric_deducted = true where id = v_job.id;
  return jsonb_build_object('deducted', true, 'stock_after', v_after);
end;
$$;

create or replace function public.restore_tailoring_fabric(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.tailoring_orders%rowtype;
  v_mat public.materials%rowtype;
  v_after numeric(12,3);
begin
  if not (public.is_staff() or public.is_manager()) then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_job from public.tailoring_orders where id = p_job_id for update;
  if not found then raise exception 'JOB_NOT_FOUND'; end if;
  if not v_job.fabric_deducted then
    return jsonb_build_object('restored', false, 'not_deducted', true);
  end if;
  if v_job.stage not in ('received', 'cancelled') then
    raise exception 'CANNOT_RESTORE_AFTER_CUT';
  end if;

  select * into v_mat from public.materials where id = v_job.fabric_material_id for update;
  if not found then raise exception 'MATERIAL_NOT_FOUND'; end if;

  v_after := v_mat.stock_qty + v_job.fabric_meters;
  update public.materials set stock_qty = v_after, updated_at = now() where id = v_mat.id;

  insert into public.material_stock_movements (
    material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
  ) values (
    v_mat.id, 'tailoring_return', v_job.fabric_meters, v_after, 'tailoring_order', v_job.id,
    'Fabric returned from ' || v_job.job_number, auth.uid()
  );

  update public.tailoring_orders set fabric_deducted = false where id = v_job.id;
  return jsonb_build_object('restored', true, 'stock_after', v_after);
end;
$$;

revoke all on function public.deduct_tailoring_fabric(uuid) from public, anon;
grant execute on function public.deduct_tailoring_fabric(uuid) to authenticated;

revoke all on function public.restore_tailoring_fabric(uuid) from public, anon;
grant execute on function public.restore_tailoring_fabric(uuid) to authenticated;

-- 10. Privacy-safe public tailoring job tracker RPC
-- Strictly returns ONLY non-sensitive stage & payment summary when job # + last 8 phone digits match!
create or replace function public.track_tailoring_order(p_job_number text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job_no text := upper(btrim(coalesce(p_job_number, '')));
  v_phone_last8 text := right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 8);
  v_row record;
  v_has_alt boolean := false;
begin
  if char_length(v_job_no) < 4 or char_length(v_phone_last8) < 8 then
    return null;
  end if;

  select
    o.id, o.job_number, o.design_title, o.stage,
    o.trial_date, o.delivery_date, o.updated_at,
    o.total_price_qar, o.advance_paid_qar, o.balance_due_qar
  into v_row
  from public.tailoring_orders o
  join public.customers c on c.id = o.customer_id
  where upper(o.job_number) = v_job_no
    and right(regexp_replace(coalesce(c.phone_key, c.phone_display, ''), '[^0-9]', '', 'g'), 8) = v_phone_last8
  limit 1;

  if not found then
    return null;
  end if;

  select exists(
    select 1 from public.tailoring_alterations a
    where a.tailoring_order_id = v_row.id and a.status <> 'cancelled'
  ) into v_has_alt;

  return jsonb_build_object(
    'job_number', v_row.job_number,
    'design_title', v_row.design_title,
    'stage', v_row.stage,
    'trial_date', v_row.trial_date,
    'delivery_date', v_row.delivery_date,
    'updated_at', v_row.updated_at,
    'total_price_qar', v_row.total_price_qar,
    'advance_paid_qar', v_row.advance_paid_qar,
    'balance_due_qar', v_row.balance_due_qar,
    'has_alterations', v_has_alt
  );
end;
$$;

revoke all on function public.track_tailoring_order(text, text) from public;
grant execute on function public.track_tailoring_order(text, text) to anon, authenticated;

commit;
