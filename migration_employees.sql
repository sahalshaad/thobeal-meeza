-- ==========================================================================
-- Thobe Al-Meeza — Employees, Attendance, Leave, Salaries & Audit Migration
-- Non-destructive. Run AFTER backup and AFTER:
--   schema.sql, migration_physical_shop.sql, migration_crm.sql,
--   migration_purchases_production.sql.
-- Currency: QAR (numeric(12,2)). NO TAX. NO invented labour law formulas.
-- PRIVACY: Stores NO national ID / QID / passport / IBAN / bank account numbers.
-- Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Extend staff_profiles with 'production_staff' role & safe work-only profile fields
do $$
declare
  v_con text;
begin
  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.staff_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.staff_profiles drop constraint %I', v_con);
  end loop;
end $$;

alter table public.staff_profiles
  add constraint staff_profiles_role_check
  check (role in ('owner', 'manager', 'cashier', 'production_staff'));

alter table public.staff_profiles
  add column if not exists job_title text not null default '' check (length(job_title) <= 80),
  add column if not exists department text not null default '' check (length(department) <= 80),
  add column if not exists work_phone text not null default '' check (length(work_phone) <= 30),
  add column if not exists email_label text not null default '' check (length(email_label) <= 120),
  add column if not exists hire_date date,
  add column if not exists terminated_at date,
  add column if not exists termination_reason text not null default '' check (length(termination_reason) <= 300),
  add column if not exists updated_at timestamptz not null default now();

-- 2. Strict Active-Aware Role Helpers (SECURITY DEFINER, fixed search_path)
-- Disabled staff_profiles row (active = false) revokes access immediately even if in legacy admins.
create or replace function public.is_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(
    (select (role = 'owner' and active = true) from public.staff_profiles where user_id = auth.uid()),
    exists (select 1 from public.admins where user_id = auth.uid())
  );
$$;

create or replace function public.is_manager()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'manager' and active = true
  );
$$;

create or replace function public.is_cashier()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'cashier' and active = true
  );
$$;

create or replace function public.is_production_staff()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'production_staff' and active = true
  );
$$;

create or replace function public.is_active_employee()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and active = true
  );
$$;

-- Operational production access includes owner, manager, and production_staff (costs still guarded by can_view_costs())
create or replace function public.can_manage_production()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or public.is_manager() or public.is_production_staff();
$$;

-- Tighten cancel_production_order so production_staff cannot cancel orders (owner & manager only)
create or replace function public.assert_manager_or_owner()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_owner() or public.is_manager()) then
    raise exception 'MANAGER_OR_OWNER_ONLY';
  end if;
end;
$$;

-- 3. Immutable HR Audit Log (Owner-only SELECT; append-only via SECURITY DEFINER RPCs/triggers)
create table if not exists public.hr_audit_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('role','attendance','leave','salary','advance')),
  entity_id uuid,
  target_user_id uuid references auth.users on delete set null,
  action text not null check (length(trim(action)) > 0 and length(action) <= 60),
  old_data jsonb,
  new_data jsonb,
  reason text not null default '' check (length(reason) <= 300),
  actor_user_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_hr_audit_created on public.hr_audit_log(created_at desc);
create index if not exists idx_hr_audit_entity on public.hr_audit_log(entity_type, created_at desc);

create or replace function public.write_hr_audit(
  p_entity_type text,
  p_entity_id uuid,
  p_target_user_id uuid,
  p_action text,
  p_old jsonb default null,
  p_new jsonb default null,
  p_reason text default ''
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.hr_audit_log (
    entity_type, entity_id, target_user_id, action, old_data, new_data, reason, actor_user_id
  ) values (
    p_entity_type, p_entity_id, p_target_user_id, p_action, p_old, p_new,
    left(coalesce(trim(p_reason), ''), 300), auth.uid()
  );
$$;

-- Trigger to audit even direct Owner table edits to staff_profiles (role, active, costs, discount caps)
create or replace function public.trg_audit_staff_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_hr_audit('role', null, new.user_id, 'profile_created', null,
      jsonb_build_object('display_name', new.display_name, 'role', new.role, 'can_view_costs', new.can_view_costs, 'active', new.active), '');
  elsif (new.role is distinct from old.role)
     or (new.active is distinct from old.active)
     or (new.can_view_costs is distinct from old.can_view_costs)
     or (new.max_discount_pct is distinct from old.max_discount_pct)
     or (new.max_discount_qar is distinct from old.max_discount_qar) then
    perform public.write_hr_audit('role', null, new.user_id,
      case when old.active and not new.active then 'access_disabled' else 'role_updated' end,
      jsonb_build_object('role', old.role, 'can_view_costs', old.can_view_costs, 'active', old.active, 'max_discount_pct', old.max_discount_pct, 'max_discount_qar', old.max_discount_qar),
      jsonb_build_object('role', new.role, 'can_view_costs', new.can_view_costs, 'active', new.active, 'max_discount_pct', new.max_discount_pct, 'max_discount_qar', new.max_discount_qar),
      coalesce(new.termination_reason, ''));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_staff_profiles on public.staff_profiles;
create trigger trg_audit_staff_profiles
after insert or update on public.staff_profiles
for each row execute function public.trg_audit_staff_profile();

-- 4. Attendance & Manager-Approved Corrections (allows split shifts; server-time clock in/out)
create table if not exists public.attendance_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  work_date date not null default public.qatar_today(),
  check_in_at timestamptz not null,
  check_out_at timestamptz,
  total_minutes integer check (total_minutes is null or total_minutes >= 0),
  status text not null default 'open' check (status in ('open','completed','corrected')),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out_at is null or check_out_at >= check_in_at)
);

create index if not exists idx_att_logs_user_date on public.attendance_logs(user_id, work_date desc);

create table if not exists public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid references public.attendance_logs(id) on delete set null,
  requested_by uuid not null references auth.users on delete restrict,
  work_date date not null,
  requested_check_in_at timestamptz not null,
  requested_check_out_at timestamptz,
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 300),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (length(review_note) <= 300),
  created_at timestamptz not null default now(),
  check (requested_check_out_at is null or requested_check_out_at >= requested_check_in_at)
);

create index if not exists idx_att_corr_status on public.attendance_corrections(status, created_at desc);

-- 5. Leave Types, Owner-Set Balances & Leave Requests (NO invented labour law defaults)
create table if not exists public.leave_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0 and length(name) <= 60),
  paid boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.leave_balances (
  user_id uuid not null references auth.users on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  year integer not null check (year >= 2020 and year <= 2100),
  entitled_days numeric(6,2) not null default 0 check (entitled_days >= 0),
  used_days numeric(6,2) not null default 0 check (used_days >= 0),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  primary key (user_id, leave_type_id, year)
);

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  days_requested numeric(6,2) not null check (days_requested > 0),
  reason text not null default '' check (length(reason) <= 400),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (length(review_note) <= 300),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists idx_leave_req_user on public.leave_requests(user_id, created_at desc);

-- 6. Salaries & Advances (STRICTLY Owner-only; NO ID / bank numbers; NO invented formulas)
create table if not exists public.salary_advances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  advance_date date not null default public.qatar_today(),
  amount numeric(12,2) not null check (amount > 0),
  recovered_amount numeric(12,2) not null default 0 check (recovered_amount >= 0 and recovered_amount <= amount),
  payment_method text not null check (payment_method in ('cash','card','bank_transfer')),
  note text not null default '' check (length(note) <= 300),
  status text not null default 'open' check (status in ('open','recovered')),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.salary_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  pay_period text not null check (pay_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  basic_pay numeric(12,2) not null default 0 check (basic_pay >= 0),
  allowances numeric(12,2) not null default 0 check (allowances >= 0),
  overtime_pay numeric(12,2) not null default 0 check (overtime_pay >= 0),
  overtime_note text not null default '' check (length(overtime_note) <= 160),
  deductions numeric(12,2) not null default 0 check (deductions >= 0),
  advances_deducted numeric(12,2) not null default 0 check (advances_deducted >= 0),
  advance_id uuid references public.salary_advances(id) on delete set null,
  net_pay numeric(12,2) not null default 0,
  payment_status text not null default 'draft' check (payment_status in ('draft','approved','paid')),
  payment_method text not null default 'cash' check (payment_method in ('cash','card','bank_transfer')),
  payment_date date,
  notes text not null default '' check (length(notes) <= 400),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, pay_period)
);

-- 7. Enable RLS & Strict Policies
alter table public.hr_audit_log enable row level security;
alter table public.attendance_logs enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.leave_types enable row level security;
alter table public.leave_balances enable row level security;
alter table public.leave_requests enable row level security;
alter table public.salary_advances enable row level security;
alter table public.salary_records enable row level security;

-- staff_profiles: Owner full; Manager reads roster (needed for attendance/leave approvals); others read self only
drop policy if exists "staff reads self" on public.staff_profiles;
drop policy if exists "manager reads roster" on public.staff_profiles;
create policy "staff reads self" on public.staff_profiles
  for select using (user_id = auth.uid() or public.is_owner() or public.is_manager());
drop policy if exists "owner manages staff" on public.staff_profiles;
create policy "owner manages staff" on public.staff_profiles
  for all using (public.is_owner()) with check (public.is_owner());

-- hr_audit_log: Owner READ only (append-only via RPC/trigger; zero UPDATE/DELETE)
drop policy if exists "owner reads hr audit" on public.hr_audit_log;
create policy "owner reads hr audit" on public.hr_audit_log
  for select using (public.is_owner());

-- attendance_logs & corrections: own rows OR owner/manager; writes via RPC only
drop policy if exists "read attendance" on public.attendance_logs;
create policy "read attendance" on public.attendance_logs
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and user_id = auth.uid()));
drop policy if exists "read att corrections" on public.attendance_corrections;
create policy "read att corrections" on public.attendance_corrections
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and requested_by = auth.uid()));

-- leave_types: active employees read; Owner writes
drop policy if exists "employees read leave types" on public.leave_types;
create policy "employees read leave types" on public.leave_types
  for select using (public.is_active_employee());
drop policy if exists "owner manages leave types" on public.leave_types;
create policy "owner manages leave types" on public.leave_types
  for all using (public.is_owner()) with check (public.is_owner());

-- leave_balances & leave_requests: own rows OR owner/manager; balances written by Owner only
drop policy if exists "read leave balances" on public.leave_balances;
create policy "read leave balances" on public.leave_balances
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and user_id = auth.uid()));
drop policy if exists "read leave requests" on public.leave_requests;
create policy "read leave requests" on public.leave_requests
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and user_id = auth.uid()));

-- salaries & advances: STRICTLY Owner ONLY (Manager, Cashier & Production Staff DENIED)
drop policy if exists "owner manages salary advances" on public.salary_advances;
create policy "owner manages salary advances" on public.salary_advances
  for all using (public.is_owner()) with check (public.is_owner());
drop policy if exists "owner manages salary records" on public.salary_records;
create policy "owner manages salary records" on public.salary_records
  for all using (public.is_owner()) with check (public.is_owner());

-- 8. Atomic RPCs (SECURITY DEFINER, fixed search_path)

-- A. Owner-only Save / Update Employee Profile (logs changes via trigger)
create or replace function public.save_employee_profile(
  p_user_id uuid,
  p_display_name text,
  p_role text,
  p_job_title text default '',
  p_department text default '',
  p_work_phone text default '',
  p_email_label text default '',
  p_hire_date date default null,
  p_can_view_costs boolean default false,
  p_max_discount_pct numeric default 0,
  p_max_discount_qar numeric default 0,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_role not in ('owner','manager','cashier','production_staff') then raise exception 'INVALID_ROLE'; end if;
  if length(trim(coalesce(p_display_name, ''))) = 0 then raise exception 'NAME_REQUIRED'; end if;

  v_role := p_role;
  insert into public.staff_profiles (
    user_id, display_name, role, job_title, department, work_phone, email_label,
    hire_date, can_view_costs, max_discount_pct, max_discount_qar, active, updated_at
  ) values (
    p_user_id, left(trim(p_display_name), 100), v_role,
    left(coalesce(trim(p_job_title), ''), 80),
    left(coalesce(trim(p_department), ''), 80),
    left(coalesce(trim(p_work_phone), ''), 30),
    left(coalesce(trim(p_email_label), ''), 120),
    p_hire_date,
    case when v_role = 'owner' then true when v_role = 'manager' then coalesce(p_can_view_costs, false) else false end,
    greatest(0, least(100, round(coalesce(p_max_discount_pct, 0), 2))),
    greatest(0, round(coalesce(p_max_discount_qar, 0), 2)),
    coalesce(p_active, true),
    now()
  )
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    role = excluded.role,
    job_title = excluded.job_title,
    department = excluded.department,
    work_phone = excluded.work_phone,
    email_label = excluded.email_label,
    hire_date = excluded.hire_date,
    can_view_costs = excluded.can_view_costs,
    max_discount_pct = excluded.max_discount_pct,
    max_discount_qar = excluded.max_discount_qar,
    active = excluded.active,
    terminated_at = case when excluded.active then null else staff_profiles.terminated_at end,
    termination_reason = case when excluded.active then '' else staff_profiles.termination_reason end,
    updated_at = now();

  return jsonb_build_object('user_id', p_user_id, 'role', v_role, 'active', coalesce(p_active, true));
end;
$$;

-- B. Owner-only Disable Employee Access (never deletes records)
create or replace function public.disable_employee(
  p_user_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_user_id = auth.uid() then raise exception 'CANNOT_DISABLE_SELF'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;

  update public.staff_profiles
  set active = false,
      terminated_at = public.qatar_today(),
      termination_reason = left(trim(p_reason), 300),
      updated_at = now()
  where user_id = p_user_id;

  if not found then raise exception 'EMPLOYEE_NOT_FOUND'; end if;
  return jsonb_build_object('user_id', p_user_id, 'active', false);
end;
$$;

-- C. Clock In / Clock Out (server timestamp in Asia/Qatar; prevents double open shift)
create or replace function public.clock_in(p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_now timestamptz := now();
  v_date date := public.qatar_today();
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;

  if exists (select 1 from public.attendance_logs where user_id = auth.uid() and check_out_at is null) then
    raise exception 'ALREADY_CLOCKED_IN';
  end if;

  insert into public.attendance_logs (user_id, work_date, check_in_at, status, note)
  values (auth.uid(), v_date, v_now, 'open', left(coalesce(trim(p_note), ''), 300))
  returning id into v_id;

  perform public.write_hr_audit('attendance', v_id, auth.uid(), 'clock_in', null,
    jsonb_build_object('work_date', v_date, 'check_in_at', v_now), p_note);

  return jsonb_build_object('id', v_id, 'work_date', v_date, 'check_in_at', v_now);
end;
$$;

create or replace function public.clock_out(p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_log public.attendance_logs%rowtype;
  v_now timestamptz := now();
  v_mins integer;
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;

  select * into v_log from public.attendance_logs
  where user_id = auth.uid() and check_out_at is null
  order by check_in_at desc limit 1 for update;
  if not found then raise exception 'NOT_CLOCKED_IN'; end if;

  v_mins := greatest(0, round(extract(epoch from (v_now - v_log.check_in_at)) / 60)::integer);
  update public.attendance_logs
  set check_out_at = v_now,
      total_minutes = v_mins,
      status = 'completed',
      note = case when length(trim(coalesce(p_note, ''))) > 0 then left(trim(p_note), 300) else note end,
      updated_at = v_now
  where id = v_log.id;

  perform public.write_hr_audit('attendance', v_log.id, auth.uid(), 'clock_out',
    jsonb_build_object('check_in_at', v_log.check_in_at, 'check_out_at', null),
    jsonb_build_object('check_in_at', v_log.check_in_at, 'check_out_at', v_now, 'total_minutes', v_mins), p_note);

  return jsonb_build_object('id', v_log.id, 'check_out_at', v_now, 'total_minutes', v_mins);
end;
$$;

-- D. Attendance Correction Request & Manager/Owner Approval (no Manager self-approval)
create or replace function public.request_attendance_correction(
  p_attendance_id uuid,
  p_work_date date,
  p_requested_check_in_at timestamptz,
  p_requested_check_out_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_att public.attendance_logs%rowtype;
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;
  if p_requested_check_out_at is not null and p_requested_check_out_at < p_requested_check_in_at then
    raise exception 'INVALID_TIME_RANGE';
  end if;

  if p_attendance_id is not null then
    select * into v_att from public.attendance_logs where id = p_attendance_id;
    if not found or v_att.user_id <> auth.uid() then
      raise exception 'ATTENDANCE_NOT_OWNED';
    end if;
  end if;

  insert into public.attendance_corrections (
    attendance_id, requested_by, work_date, requested_check_in_at, requested_check_out_at, reason
  ) values (
    p_attendance_id, auth.uid(), p_work_date, p_requested_check_in_at, p_requested_check_out_at, left(trim(p_reason), 300)
  ) returning id into v_id;

  perform public.write_hr_audit('attendance', v_id, auth.uid(), 'correction_requested', null,
    jsonb_build_object('work_date', p_work_date, 'check_in', p_requested_check_in_at, 'check_out', p_requested_check_out_at), p_reason);

  return jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

create or replace function public.review_attendance_correction(
  p_correction_id uuid,
  p_decision text,   -- 'approved' | 'rejected'
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_corr public.attendance_corrections%rowtype;
  v_att public.attendance_logs%rowtype;
  v_old jsonb := null;
  v_mins integer := null;
  v_att_id uuid;
begin
  perform public.assert_manager_or_owner();
  if p_decision not in ('approved','rejected') then raise exception 'INVALID_DECISION'; end if;

  select * into v_corr from public.attendance_corrections where id = p_correction_id for update;
  if not found then raise exception 'CORRECTION_NOT_FOUND'; end if;
  if v_corr.status <> 'pending' then raise exception 'ALREADY_REVIEWED'; end if;
  if not public.is_owner() and v_corr.requested_by = auth.uid() then
    raise exception 'CANNOT_SELF_APPROVE';
  end if;

  if p_decision = 'approved' then
    if v_corr.requested_check_out_at is not null then
      v_mins := greatest(0, round(extract(epoch from (v_corr.requested_check_out_at - v_corr.requested_check_in_at)) / 60)::integer);
    end if;

    if v_corr.attendance_id is not null then
      select * into v_att from public.attendance_logs where id = v_corr.attendance_id for update;
      v_old := jsonb_build_object('check_in_at', v_att.check_in_at, 'check_out_at', v_att.check_out_at, 'status', v_att.status);
      update public.attendance_logs set
        work_date = v_corr.work_date,
        check_in_at = v_corr.requested_check_in_at,
        check_out_at = v_corr.requested_check_out_at,
        total_minutes = v_mins,
        status = 'corrected',
        updated_at = now()
      where id = v_att.id;
      v_att_id := v_att.id;
    else
      insert into public.attendance_logs (
        user_id, work_date, check_in_at, check_out_at, total_minutes, status, note
      ) values (
        v_corr.requested_by, v_corr.work_date, v_corr.requested_check_in_at, v_corr.requested_check_out_at,
        v_mins, 'corrected', 'Approved correction: ' || left(v_corr.reason, 220)
      ) returning id into v_att_id;
    end if;
  end if;

  update public.attendance_corrections set
    status = p_decision,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    review_note = left(coalesce(trim(p_note), ''), 300)
  where id = p_correction_id;

  perform public.write_hr_audit('attendance', coalesce(v_att_id, p_correction_id), v_corr.requested_by,
    'correction_' || p_decision, v_old,
    jsonb_build_object('work_date', v_corr.work_date, 'check_in_at', v_corr.requested_check_in_at, 'check_out_at', v_corr.requested_check_out_at, 'total_minutes', v_mins),
    coalesce(nullif(trim(p_note), ''), v_corr.reason));

  return jsonb_build_object('id', p_correction_id, 'status', p_decision);
end;
$$;

-- E. Leave Balances (Owner-only) & Requests (Manager/Owner approve; no Manager self-approval)
create or replace function public.set_leave_balance(
  p_user_id uuid,
  p_leave_type_id uuid,
  p_year integer,
  p_entitled_days numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old numeric(6,2);
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_entitled_days < 0 then raise exception 'INVALID_DAYS'; end if;

  select entitled_days into v_old from public.leave_balances
  where user_id = p_user_id and leave_type_id = p_leave_type_id and year = p_year;

  insert into public.leave_balances (user_id, leave_type_id, year, entitled_days, updated_by, updated_at)
  values (p_user_id, p_leave_type_id, p_year, round(p_entitled_days, 2), auth.uid(), now())
  on conflict (user_id, leave_type_id, year) do update set
    entitled_days = excluded.entitled_days,
    updated_by = auth.uid(),
    updated_at = now();

  perform public.write_hr_audit('leave', p_leave_type_id, p_user_id, 'balance_set',
    case when v_old is not null then jsonb_build_object('year', p_year, 'entitled_days', v_old) else null end,
    jsonb_build_object('year', p_year, 'entitled_days', round(p_entitled_days, 2)), '');

  return jsonb_build_object('user_id', p_user_id, 'year', p_year, 'entitled_days', round(p_entitled_days, 2));
end;
$$;

create or replace function public.submit_leave_request(
  p_leave_type_id uuid,
  p_start_date date,
  p_end_date date,
  p_days_requested numeric,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;
  if p_end_date < p_start_date then raise exception 'INVALID_DATE_RANGE'; end if;
  if p_days_requested <= 0 then raise exception 'INVALID_DAYS'; end if;

  insert into public.leave_requests (user_id, leave_type_id, start_date, end_date, days_requested, reason)
  values (auth.uid(), p_leave_type_id, p_start_date, p_end_date, round(p_days_requested, 2), left(coalesce(trim(p_reason), ''), 400))
  returning id into v_id;

  perform public.write_hr_audit('leave', v_id, auth.uid(), 'leave_requested', null,
    jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date, 'days', round(p_days_requested, 2)), p_reason);

  return jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

create or replace function public.review_leave_request(
  p_request_id uuid,
  p_decision text,   -- 'approved' | 'rejected'
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.leave_requests%rowtype;
  v_bal public.leave_balances%rowtype;
  v_year integer;
begin
  perform public.assert_manager_or_owner();
  if p_decision not in ('approved','rejected') then raise exception 'INVALID_DECISION'; end if;

  select * into v_req from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
  if v_req.status <> 'pending' then raise exception 'ALREADY_REVIEWED'; end if;
  if not public.is_owner() and v_req.user_id = auth.uid() then
    raise exception 'CANNOT_SELF_APPROVE';
  end if;

  if p_decision = 'approved' then
    v_year := extract(year from v_req.start_date)::integer;
    select * into v_bal from public.leave_balances
    where user_id = v_req.user_id and leave_type_id = v_req.leave_type_id and year = v_year
    for update;

    if not found then
      raise exception 'LEAVE_BALANCE_NOT_SET';
    end if;
    if v_bal.used_days + v_req.days_requested > v_bal.entitled_days then
      raise exception 'INSUFFICIENT_LEAVE_BALANCE:Remaining % days', (v_bal.entitled_days - v_bal.used_days);
    end if;

    update public.leave_balances
    set used_days = round(used_days + v_req.days_requested, 2), updated_at = now()
    where user_id = v_req.user_id and leave_type_id = v_req.leave_type_id and year = v_year;
  end if;

  update public.leave_requests set
    status = p_decision,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    review_note = left(coalesce(trim(p_note), ''), 300)
  where id = p_request_id;

  perform public.write_hr_audit('leave', p_request_id, v_req.user_id, 'leave_' || p_decision,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', p_decision, 'days', v_req.days_requested),
    p_note);

  return jsonb_build_object('id', p_request_id, 'status', p_decision);
end;
$$;

-- F. Salaries & Advances (STRICTLY Owner-only; NO labour law formulas; NO ID/bank fields)
create or replace function public.record_salary_advance(
  p_user_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_advance_date date default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_amt numeric(12,2);
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  v_amt := round(coalesce(p_amount, 0), 2);
  if v_amt <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if p_payment_method not in ('cash','card','bank_transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;

  insert into public.salary_advances (user_id, advance_date, amount, payment_method, note, created_by)
  values (p_user_id, coalesce(p_advance_date, public.qatar_today()), v_amt, p_payment_method, left(coalesce(trim(p_note), ''), 300), auth.uid())
  returning id into v_id;

  perform public.write_hr_audit('advance', v_id, p_user_id, 'advance_created', null,
    jsonb_build_object('amount', v_amt, 'payment_method', p_payment_method), p_note);

  return jsonb_build_object('id', v_id, 'amount', v_amt);
end;
$$;

create or replace function public.save_salary_record(
  p_id uuid,
  p_user_id uuid,
  p_pay_period text,
  p_basic_pay numeric,
  p_allowances numeric,
  p_overtime_pay numeric,
  p_overtime_note text,
  p_deductions numeric,
  p_advances_deducted numeric,
  p_advance_id uuid default null,
  p_payment_status text default 'draft',
  p_payment_method text default 'cash',
  p_payment_date date default null,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.salary_records%rowtype;
  v_adv public.salary_advances%rowtype;
  v_net numeric(12,2);
  v_id uuid;
  v_adv_ded numeric(12,2);
  v_delta_adv numeric(12,2) := 0;
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_pay_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'INVALID_PAY_PERIOD'; end if;
  if p_payment_status not in ('draft','approved','paid') then raise exception 'INVALID_STATUS'; end if;
  if p_payment_method not in ('cash','card','bank_transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;

  v_adv_ded := greatest(0, round(coalesce(p_advances_deducted, 0), 2));
  -- Simple arithmetic sum of Owner-entered amounts only (no tax / statutory formulas)
  v_net := round(
    greatest(0, coalesce(p_basic_pay, 0))
    + greatest(0, coalesce(p_allowances, 0))
    + greatest(0, coalesce(p_overtime_pay, 0))
    - greatest(0, coalesce(p_deductions, 0))
    - v_adv_ded,
    2
  );

  if p_id is not null then
    select * into v_old from public.salary_records where id = p_id for update;
    if not found then raise exception 'SALARY_NOT_FOUND'; end if;
    v_delta_adv := v_adv_ded - coalesce(v_old.advances_deducted, 0);
  else
    v_delta_adv := v_adv_ded;
  end if;

  if p_advance_id is not null and v_delta_adv <> 0 then
    select * into v_adv from public.salary_advances where id = p_advance_id for update;
    if not found or v_adv.user_id <> p_user_id then raise exception 'ADVANCE_NOT_FOUND'; end if;
    if v_adv.recovered_amount + v_delta_adv < 0 or v_adv.recovered_amount + v_delta_adv > v_adv.amount then
      raise exception 'ADVANCE_DEDUCTION_OUT_OF_RANGE';
    end if;
    update public.salary_advances set
      recovered_amount = round(recovered_amount + v_delta_adv, 2),
      status = case when round(recovered_amount + v_delta_adv, 2) >= amount then 'recovered' else 'open' end
    where id = p_advance_id;
  end if;

  if p_id is not null then
    update public.salary_records set
      basic_pay = greatest(0, round(coalesce(p_basic_pay, 0), 2)),
      allowances = greatest(0, round(coalesce(p_allowances, 0), 2)),
      overtime_pay = greatest(0, round(coalesce(p_overtime_pay, 0), 2)),
      overtime_note = left(coalesce(trim(p_overtime_note), ''), 160),
      deductions = greatest(0, round(coalesce(p_deductions, 0), 2)),
      advances_deducted = v_adv_ded,
      advance_id = p_advance_id,
      net_pay = v_net,
      payment_status = p_payment_status,
      payment_method = p_payment_method,
      payment_date = case when p_payment_status = 'paid' then coalesce(p_payment_date, public.qatar_today()) else p_payment_date end,
      notes = left(coalesce(trim(p_notes), ''), 400),
      updated_at = now()
    where id = p_id
    returning id into v_id;

    perform public.write_hr_audit('salary', v_id, p_user_id, 'salary_updated',
      jsonb_build_object('basic_pay', v_old.basic_pay, 'allowances', v_old.allowances, 'overtime_pay', v_old.overtime_pay, 'deductions', v_old.deductions, 'advances_deducted', v_old.advances_deducted, 'net_pay', v_old.net_pay, 'status', v_old.payment_status),
      jsonb_build_object('basic_pay', p_basic_pay, 'allowances', p_allowances, 'overtime_pay', p_overtime_pay, 'deductions', p_deductions, 'advances_deducted', v_adv_ded, 'net_pay', v_net, 'status', p_payment_status),
      p_notes);
  else
    insert into public.salary_records (
      user_id, pay_period, basic_pay, allowances, overtime_pay, overtime_note,
      deductions, advances_deducted, advance_id, net_pay, payment_status, payment_method, payment_date, notes, created_by
    ) values (
      p_user_id, p_pay_period,
      greatest(0, round(coalesce(p_basic_pay, 0), 2)),
      greatest(0, round(coalesce(p_allowances, 0), 2)),
      greatest(0, round(coalesce(p_overtime_pay, 0), 2)),
      left(coalesce(trim(p_overtime_note), ''), 160),
      greatest(0, round(coalesce(p_deductions, 0), 2)),
      v_adv_ded, p_advance_id, v_net, p_payment_status, p_payment_method,
      case when p_payment_status = 'paid' then coalesce(p_payment_date, public.qatar_today()) else p_payment_date end,
      left(coalesce(trim(p_notes), ''), 400), auth.uid()
    ) returning id into v_id;

    perform public.write_hr_audit('salary', v_id, p_user_id, 'salary_created', null,
      jsonb_build_object('pay_period', p_pay_period, 'net_pay', v_net, 'status', p_payment_status), p_notes);
  end if;

  return jsonb_build_object('id', v_id, 'net_pay', v_net, 'payment_status', p_payment_status);
end;
$$;

-- Tighten cancel_production_order: production_staff may NOT cancel production orders (owner & manager only)
create or replace function public.cancel_production_order(
  p_order_id uuid,
  p_reason text,
  p_return_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.production_orders%rowtype;
  v_ret record;
  v_mat public.materials%rowtype;
  v_used_net numeric(12,3);
  v_orig_avg numeric(12,4);
  v_new_qty numeric(12,3);
  v_log_id uuid;
  v_cancelled_qty integer := 0;
begin
  perform public.assert_manager_or_owner();
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;

  select * into v_ord from public.production_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status in ('completed','cancelled') then raise exception 'ORDER_FINALIZED'; end if;

  update public.production_order_lines
  set cancelled_qty = planned_qty - completed_qty
  where order_id = p_order_id;

  select coalesce(sum(cancelled_qty), 0) into v_cancelled_qty
  from public.production_order_lines where order_id = p_order_id;

  if jsonb_typeof(p_return_items) = 'array' then
    for v_ret in
      select (x->>'material_id')::uuid as material_id, round((x->>'qty')::numeric, 3) as qty
      from jsonb_array_elements(p_return_items) x
      where round((x->>'qty')::numeric, 3) > 0
      order by (x->>'material_id')::uuid
    loop
      select coalesce(sum(case when log_type = 'use' then qty when log_type = 'return' then -qty else 0 end), 0)
      into v_used_net
      from public.production_material_logs
      where order_id = p_order_id and material_id = v_ret.material_id;

      if v_ret.qty > v_used_net then
        raise exception 'RETURN_EXCEEDS_UNUSED_MATERIAL:Max returnable is %', v_used_net;
      end if;

      select case when sum(ml.qty) > 0 then round(sum(mc.total_cost_snapshot) / sum(ml.qty), 4) else 0 end
      into v_orig_avg
      from public.production_material_logs ml
      join public.production_material_log_costs mc on mc.log_id = ml.id
      where ml.order_id = p_order_id and ml.material_id = v_ret.material_id and ml.log_type = 'use';

      select * into v_mat from public.materials where id = v_ret.material_id for update;
      v_new_qty := round(v_mat.stock_qty + v_ret.qty, 3);
      update public.materials set stock_qty = v_new_qty, updated_at = now() where id = v_ret.material_id;

      insert into public.production_material_logs (
        idempotency_key, order_id, material_id, log_type, qty, note, created_by
      ) values (
        gen_random_uuid(), p_order_id, v_ret.material_id, 'return', v_ret.qty,
        'Returned on cancel: ' || left(trim(p_reason), 240), auth.uid()
      ) returning id into v_log_id;

      insert into public.production_material_log_costs (log_id, unit_cost_snapshot, total_cost_snapshot)
      values (v_log_id, coalesce(v_orig_avg, 0), -round(v_ret.qty * coalesce(v_orig_avg, 0), 2));

      insert into public.material_stock_movements (
        material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_ret.material_id, 'prod_return', v_ret.qty, v_new_qty, 'production_order', p_order_id,
        'Returned from cancelled ' || v_ord.order_no, auth.uid()
      );
    end loop;
  end if;

  update public.production_orders
  set status = 'cancelled',
      cancel_reason = left(trim(p_reason), 300),
      cancelled_by = auth.uid(),
      cancelled_at = now(),
      updated_at = now()
  where id = p_order_id;

  return jsonb_build_object('order_id', p_order_id, 'order_no', v_ord.order_no, 'status', 'cancelled', 'cancelled_qty', v_cancelled_qty);
end;
$$;

commit;
