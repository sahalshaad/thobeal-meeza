-- ==========================================================================
-- Thobe Al-Meeza — Employee Records, Private Photos & 2FA-Protected QID
-- Non-destructive. Run AFTER taking a database backup and AFTER:
--   schema.sql, migration_physical_shop.sql, migration_crm.sql,
--   migration_purchases_production.sql, migration_employees.sql.
--
-- PRIVACY & SECURITY:
--   - NO bank details, IBAN, account numbers, passport, or visa stored.
--   - QID number, QID expiry date & date of birth live ONLY in the separate
--     public.employee_sensitive table, revoked from direct anon/authenticated
--     access and gated by public.is_owner_mfa() (active owner + JWT aal2).
--   - Full QID is NEVER returned in list/summary RPCs, NEVER written to audit
--     logs (last 4 digits only), and NEVER echoed in duplicate/format errors.
--   - Employee photos live in private bucket 'employee-photos' (max 2 MB,
--     jpeg/png/webp only, no SVG) accessible ONLY to active owner via
--     short-lived signed URLs (60s client TTL).
-- Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Active Owner + Two-Factor Authentication (AAL2) helper
create or replace function public.is_owner_mfa()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner()
     and coalesce(auth.jwt()->>'aal', '') = 'aal2';
$$;

revoke execute on function public.is_owner_mfa() from public, anon;
grant execute on function public.is_owner_mfa() to authenticated;

-- 2. Employee Code Sequence (EMP-001, EMP-002, ...)
create sequence if not exists public.employee_code_seq start 1;

create or replace function public.next_employee_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_num bigint;
  v_code text;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  loop
    v_num := nextval('public.employee_code_seq');
    v_code := 'EMP-' || lpad(v_num::text, greatest(3, length(v_num::text)), '0');
    exit when not exists (select 1 from public.employees where employee_code = v_code);
  end loop;

  return v_code;
end;
$$;

revoke execute on function public.next_employee_code() from public, anon;
grant execute on function public.next_employee_code() to authenticated;

-- 3. General Employee Roster (Owner-only; NO QID, DOB, expiry, or bank fields)
-- Nullable user_id links optionally to auth.users / staff_profiles so staff
-- without console logins (e.g. tailors, helpers) can also be recorded.
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique check (employee_code ~ '^[A-Z0-9][A-Z0-9_-]{1,23}$'),
  user_id uuid unique references auth.users(id) on delete set null,
  full_name_en text not null check (length(trim(full_name_en)) > 0 and length(full_name_en) <= 120),
  full_name_ar text not null default '' check (length(full_name_ar) <= 120),
  photo_path text check (
    photo_path is null or (
      length(photo_path) <= 200
      and photo_path ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
    )
  ),
  mobile text not null default '' check (length(mobile) <= 30),
  nationality text not null default '' check (length(nationality) <= 60),
  gender text not null default '' check (gender in ('', 'female', 'male')),
  job_title text not null default '' check (length(job_title) <= 80),
  role text not null default 'none' check (role in ('owner', 'manager', 'cashier', 'production_staff', 'none')),
  joining_date date not null default public.qatar_today(),
  status text not null default 'active' check (status in ('active', 'left')),
  left_date date,
  left_reason text not null default '' check (length(left_reason) <= 300),
  emergency_contact_name text not null default '' check (length(emergency_contact_name) <= 100),
  emergency_contact_phone text not null default '' check (length(emergency_contact_phone) <= 30),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employees_left_date_check check (
    (status = 'active' and left_date is null)
    or (status = 'left' and left_date is not null)
  )
);

create index if not exists idx_employees_status on public.employees(status, full_name_en);
create index if not exists idx_employees_role on public.employees(role);

-- 4. Strictly Isolated Sensitive Identity Table (Owner + AAL2 2FA ONLY)
-- Direct table access is revoked even from authenticated users so EVERY read,
-- reveal, and edit MUST flow through audited SECURITY DEFINER RPCs.
create table if not exists public.employee_sensitive (
  employee_id uuid primary key references public.employees(id) on delete restrict,
  qid_number text unique check (qid_number is null or qid_number ~ '^\d{11}$'),
  qid_last4 text generated always as (
    case when qid_number is null then null else right(qid_number, 4) end
  ) stored,
  qid_expiry_date date,
  date_of_birth date,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint employee_sensitive_dob_check check (
    date_of_birth is null or date_of_birth >= date '1920-01-01'
  )
);

create index if not exists idx_employee_sensitive_expiry on public.employee_sensitive(qid_expiry_date);

-- 5. Immutable Sensitive Field Audit Log (NEVER stores full 11-digit QID)
create table if not exists public.employee_sensitive_audit_log (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid references public.employees(id) on delete restrict,
  employee_code text not null default '' check (length(employee_code) <= 24),
  employee_name text not null default '' check (length(employee_name) <= 120),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'qid_revealed',
    'sensitive_summary_viewed',
    'sensitive_created',
    'sensitive_updated',
    'sensitive_cleared'
  )),
  changed_fields text[] not null default '{}',
  qid_last4_before text check (qid_last4_before is null or qid_last4_before ~ '^\d{4}$'),
  qid_last4_after text check (qid_last4_after is null or qid_last4_after ~ '^\d{4}$'),
  old_dates jsonb,
  new_dates jsonb,
  reason text not null default '' check (length(reason) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists idx_emp_sens_audit_created on public.employee_sensitive_audit_log(created_at desc);
create index if not exists idx_emp_sens_audit_emp on public.employee_sensitive_audit_log(employee_id, created_at desc);

-- 6. Enable RLS & Lock Down Direct Access
alter table public.employees enable row level security;
alter table public.employee_sensitive enable row level security;
alter table public.employee_sensitive_audit_log enable row level security;

revoke all on public.employees from public, anon, authenticated;
grant select on public.employees to authenticated;

drop policy if exists "owner reads employees" on public.employees;
create policy "owner reads employees" on public.employees
  for select using (public.is_owner());

-- ZERO direct table privileges on sensitive PII & its audit log (RPCs only)
revoke all on public.employee_sensitive from public, anon, authenticated;
revoke all on public.employee_sensitive_audit_log from public, anon, authenticated;

drop policy if exists "owner mfa employee sensitive" on public.employee_sensitive;
create policy "owner mfa employee sensitive" on public.employee_sensitive
  for all using (public.is_owner_mfa()) with check (public.is_owner_mfa());

drop policy if exists "owner mfa reads sensitive audit" on public.employee_sensitive_audit_log;
create policy "owner mfa reads sensitive audit" on public.employee_sensitive_audit_log
  for select using (public.is_owner_mfa());

-- 7. Private Photo Storage Bucket (Owner-only; 2 MB max; NO SVG)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('employee-photos', 'employee-photos', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "owner reads employee photos" on storage.objects;
create policy "owner reads employee photos" on storage.objects
  for select using (bucket_id = 'employee-photos' and public.is_owner());

drop policy if exists "owner uploads employee photos" on storage.objects;
create policy "owner uploads employee photos" on storage.objects
  for insert with check (
    bucket_id = 'employee-photos'
    and public.is_owner()
    and name ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
  );

drop policy if exists "owner updates employee photos" on storage.objects;
create policy "owner updates employee photos" on storage.objects
  for update using (bucket_id = 'employee-photos' and public.is_owner())
  with check (
    bucket_id = 'employee-photos'
    and public.is_owner()
    and name ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
  );

drop policy if exists "owner deletes employee photos" on storage.objects;
create policy "owner deletes employee photos" on storage.objects
  for delete using (bucket_id = 'employee-photos' and public.is_owner());

-- 8. Internal Expiry Tier Helper (computed in Asia/Qatar)
create or replace function public._qid_expiry_tier(p_expiry date, p_status text)
returns text
language sql
stable
as $$
  select case
    when p_status <> 'active' then 'inactive'
    when p_expiry is null then 'missing'
    when p_expiry < public.qatar_today() then 'expired'
    when (p_expiry - public.qatar_today()) <= 30 then 'due_30'
    when (p_expiry - public.qatar_today()) <= 60 then 'due_60'
    else 'ok'
  end;
$$;

revoke execute on function public._qid_expiry_tier(date, text) from public, anon, authenticated;

-- 9. General Employee RPCs (Owner-only; never touch employee_sensitive)
create or replace function public.save_employee_record(
  p_id uuid default null,
  p_employee_code text default '',
  p_user_id uuid default null,
  p_full_name_en text default '',
  p_full_name_ar text default '',
  p_mobile text default '',
  p_nationality text default '',
  p_gender text default '',
  p_job_title text default '',
  p_role text default 'none',
  p_joining_date date default null,
  p_emergency_contact_name text default '',
  p_emergency_contact_phone text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_name_en text;
  v_role text;
  v_gender text;
  v_join date;
  v_row public.employees%rowtype;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  v_name_en := left(trim(coalesce(p_full_name_en, '')), 120);
  if v_name_en = '' then
    raise exception 'NAME_REQUIRED';
  end if;

  v_role := coalesce(nullif(trim(p_role), ''), 'none');
  if v_role not in ('owner', 'manager', 'cashier', 'production_staff', 'none') then
    raise exception 'INVALID_ROLE';
  end if;

  v_gender := lower(trim(coalesce(p_gender, '')));
  if v_gender not in ('', 'female', 'male') then
    raise exception 'INVALID_GENDER';
  end if;

  v_join := coalesce(p_joining_date, public.qatar_today());

  v_code := upper(trim(coalesce(p_employee_code, '')));
  if v_code = '' then
    if p_id is not null then
      select employee_code into v_code from public.employees where id = p_id;
    else
      v_code := public.next_employee_code();
    end if;
  end if;

  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,23}$' then
    raise exception 'INVALID_EMPLOYEE_CODE';
  end if;

  begin
    if p_id is not null then
      update public.employees
      set employee_code = v_code,
          user_id = p_user_id,
          full_name_en = v_name_en,
          full_name_ar = left(trim(coalesce(p_full_name_ar, '')), 120),
          mobile = left(trim(coalesce(p_mobile, '')), 30),
          nationality = left(trim(coalesce(p_nationality, '')), 60),
          gender = v_gender,
          job_title = left(trim(coalesce(p_job_title, '')), 80),
          role = v_role,
          joining_date = v_join,
          emergency_contact_name = left(trim(coalesce(p_emergency_contact_name, '')), 100),
          emergency_contact_phone = left(trim(coalesce(p_emergency_contact_phone, '')), 30),
          updated_at = now()
      where id = p_id
      returning * into v_row;

      if not found then
        raise exception 'EMPLOYEE_NOT_FOUND';
      end if;
    else
      insert into public.employees (
        employee_code, user_id, full_name_en, full_name_ar, mobile, nationality,
        gender, job_title, role, joining_date, status,
        emergency_contact_name, emergency_contact_phone, created_by
      ) values (
        v_code, p_user_id, v_name_en,
        left(trim(coalesce(p_full_name_ar, '')), 120),
        left(trim(coalesce(p_mobile, '')), 30),
        left(trim(coalesce(p_nationality, '')), 60),
        v_gender,
        left(trim(coalesce(p_job_title, '')), 80),
        v_role, v_join, 'active',
        left(trim(coalesce(p_emergency_contact_name, '')), 100),
        left(trim(coalesce(p_emergency_contact_phone, '')), 30),
        auth.uid()
      )
      returning * into v_row;
    end if;
  exception when unique_violation then
    if sqlerrm ilike '%employee_code%' then
      raise exception 'DUPLICATE_EMPLOYEE_CODE';
    elsif sqlerrm ilike '%user_id%' then
      raise exception 'AUTH_USER_ALREADY_LINKED';
    else
      raise exception 'DUPLICATE_VALUE';
    end if;
  end;

  return to_jsonb(v_row);
end;
$$;

revoke execute on function public.save_employee_record(uuid, text, uuid, text, text, text, text, text, text, text, date, text, text) from public, anon;
grant execute on function public.save_employee_record(uuid, text, uuid, text, text, text, text, text, text, text, date, text, text) to authenticated;

create or replace function public.set_employee_photo_path(
  p_employee_id uuid,
  p_photo_path text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_path text;
  v_clean text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_expected_prefix text := 'employees/' || p_employee_id::text || '/';
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if v_clean is not null then
    if left(v_clean, length(v_expected_prefix)) <> v_expected_prefix
       or v_clean !~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$' then
      raise exception 'INVALID_PHOTO_PATH';
    end if;
  end if;

  select photo_path into v_old_path
  from public.employees
  where id = p_employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  update public.employees
  set photo_path = v_clean,
      updated_at = now()
  where id = p_employee_id;

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'photo_path', v_clean,
    'previous_photo_path', v_old_path
  );
end;
$$;

revoke execute on function public.set_employee_photo_path(uuid, text) from public, anon;
grant execute on function public.set_employee_photo_path(uuid, text) to authenticated;

create or replace function public.deactivate_employee(
  p_employee_id uuid,
  p_left_date date default null,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp public.employees%rowtype;
  v_left date := coalesce(p_left_date, public.qatar_today());
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
  v_login_disabled boolean := false;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if v_reason = '' then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id for update;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  if v_emp.user_id is not null and v_emp.user_id = auth.uid() then
    raise exception 'CANNOT_DEACTIVATE_SELF';
  end if;

  update public.employees
  set status = 'left',
      left_date = v_left,
      left_reason = v_reason,
      updated_at = now()
  where id = p_employee_id;

  -- Immediately revoke linked console login (triggers existing hr_audit_log entry)
  if v_emp.user_id is not null then
    update public.staff_profiles
    set active = false,
        terminated_at = v_left,
        termination_reason = v_reason,
        updated_at = now()
    where user_id = v_emp.user_id and active = true;
    v_login_disabled := found;
  end if;

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'status', 'left',
    'left_date', v_left,
    'login_disabled', v_login_disabled
  );
end;
$$;

revoke execute on function public.deactivate_employee(uuid, date, text) from public, anon;
grant execute on function public.deactivate_employee(uuid, date, text) to authenticated;

-- 10. Protected Sensitive Identity RPCs (Owner + AAL2 2FA ONLY)

-- Masked summaries for the directory (NEVER returns full qid_number)
create or replace function public.get_employee_sensitive_summaries()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := public.qatar_today();
  v_res jsonb;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'employee_id', e.id,
    'has_qid', (s.qid_number is not null),
    'qid_last4', s.qid_last4,
    'qid_expiry_date', s.qid_expiry_date,
    'date_of_birth', s.date_of_birth,
    'days_until_expiry', case when s.qid_expiry_date is null then null else (s.qid_expiry_date - v_today) end,
    'expiry_tier', public._qid_expiry_tier(s.qid_expiry_date, e.status),
    'updated_at', s.updated_at
  )), '[]'::jsonb)
  into v_res
  from public.employees e
  left join public.employee_sensitive s on s.employee_id = e.id;

  return v_res;
end;
$$;

revoke execute on function public.get_employee_sensitive_summaries() from public, anon;
grant execute on function public.get_employee_sensitive_summaries() to authenticated;

-- Logged detail view when opening a single employee's Protected Identity section
create or replace function public.get_employee_sensitive_detail(
  p_employee_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.qatar_today();
  v_emp public.employees%rowtype;
  v_sens public.employee_sensitive%rowtype;
  v_has_row boolean := false;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  select * into v_sens from public.employee_sensitive where employee_id = p_employee_id;
  v_has_row := found;

  insert into public.employee_sensitive_audit_log (
    employee_id, employee_code, employee_name, actor_user_id, action,
    changed_fields, qid_last4_after
  ) values (
    v_emp.id, v_emp.employee_code, v_emp.full_name_en, auth.uid(), 'sensitive_summary_viewed',
    array['date_of_birth', 'qid_expiry_date', 'qid_last4'],
    case when v_has_row then v_sens.qid_last4 else null end
  );

  return jsonb_build_object(
    'employee_id', v_emp.id,
    'has_qid', (v_has_row and v_sens.qid_number is not null),
    'qid_last4', case when v_has_row then v_sens.qid_last4 else null end,
    'qid_expiry_date', case when v_has_row then v_sens.qid_expiry_date else null end,
    'date_of_birth', case when v_has_row then v_sens.date_of_birth else null end,
    'days_until_expiry', case when v_has_row and v_sens.qid_expiry_date is not null then (v_sens.qid_expiry_date - v_today) else null end,
    'expiry_tier', public._qid_expiry_tier(case when v_has_row then v_sens.qid_expiry_date else null end, v_emp.status),
    'updated_at', case when v_has_row then v_sens.updated_at else null end
  );
end;
$$;

revoke execute on function public.get_employee_sensitive_detail(uuid) from public, anon;
grant execute on function public.get_employee_sensitive_detail(uuid) to authenticated;

-- 60-day, 30-day & expired QID alerts (Owner + AAL2 ONLY so expiry isn't leaked without 2FA)
create or replace function public.get_qid_expiry_alerts()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := public.qatar_today();
  v_res jsonb;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'employee_id', e.id,
    'employee_code', e.employee_code,
    'full_name_en', e.full_name_en,
    'full_name_ar', e.full_name_ar,
    'qid_last4', s.qid_last4,
    'qid_expiry_date', s.qid_expiry_date,
    'days_until_expiry', (s.qid_expiry_date - v_today),
    'expiry_tier', public._qid_expiry_tier(s.qid_expiry_date, e.status)
  ) order by s.qid_expiry_date asc, e.full_name_en asc), '[]'::jsonb)
  into v_res
  from public.employees e
  join public.employee_sensitive s on s.employee_id = e.id
  where e.status = 'active'
    and s.qid_expiry_date is not null
    and (s.qid_expiry_date - v_today) <= 60;

  return v_res;
end;
$$;

revoke execute on function public.get_qid_expiry_alerts() from public, anon;
grant execute on function public.get_qid_expiry_alerts() to authenticated;

-- Logged Reveal of Full 11-Digit QID (writes immutable audit row BEFORE returning)
create or replace function public.reveal_employee_qid(
  p_employee_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp public.employees%rowtype;
  v_sens public.employee_sensitive%rowtype;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  select * into v_sens from public.employee_sensitive where employee_id = p_employee_id;
  if not found or v_sens.qid_number is null then
    raise exception 'QID_NOT_SET';
  end if;

  insert into public.employee_sensitive_audit_log (
    employee_id, employee_code, employee_name, actor_user_id, action,
    changed_fields, qid_last4_after, reason
  ) values (
    v_emp.id, v_emp.employee_code, v_emp.full_name_en, auth.uid(), 'qid_revealed',
    array['qid_number'], v_sens.qid_last4, left(trim(coalesce(p_reason, '')), 300)
  );

  return jsonb_build_object(
    'employee_id', v_emp.id,
    'qid_number', v_sens.qid_number,
    'qid_last4', v_sens.qid_last4,
    'revealed_at', now()
  );
end;
$$;

revoke execute on function public.reveal_employee_qid(uuid, text) from public, anon;
grant execute on function public.reveal_employee_qid(uuid, text) to authenticated;

-- Save / Update Sensitive Fields (catches unique_violation so QID is NEVER echoed in errors)
create or replace function public.save_employee_sensitive(
  p_employee_id uuid,
  p_qid_number text default null,
  p_update_qid boolean default false,
  p_qid_expiry_date date default null,
  p_date_of_birth date default null,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.qatar_today();
  v_emp public.employees%rowtype;
  v_old public.employee_sensitive%rowtype;
  v_had_old boolean := false;
  v_new_qid text;
  v_old_last4 text := null;
  v_new_last4 text := null;
  v_changed text[] := '{}';
  v_action text;
  v_saved public.employee_sensitive%rowtype;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  if p_date_of_birth is not null and (p_date_of_birth > v_today or p_date_of_birth < date '1920-01-01') then
    raise exception 'INVALID_DATE_OF_BIRTH';
  end if;

  select * into v_old from public.employee_sensitive where employee_id = p_employee_id for update;
  v_had_old := found;
  if v_had_old then
    v_old_last4 := v_old.qid_last4;
  end if;

  if coalesce(p_update_qid, false) then
    v_new_qid := trim(coalesce(p_qid_number, ''));
    if v_new_qid = '' then
      v_new_qid := null;
    elsif v_new_qid !~ '^\d{11}$' then
      -- Never echo the invalid input value
      raise exception 'INVALID_QID_FORMAT';
    end if;
  else
    v_new_qid := case when v_had_old then v_old.qid_number else null end;
  end if;

  v_new_last4 := case when v_new_qid is null then null else right(v_new_qid, 4) end;

  if (not v_had_old and v_new_qid is not null)
     or (v_had_old and v_new_qid is distinct from v_old.qid_number) then
    v_changed := array_append(v_changed, 'qid_number');
  end if;
  if (not v_had_old and p_qid_expiry_date is not null)
     or (v_had_old and p_qid_expiry_date is distinct from v_old.qid_expiry_date) then
    v_changed := array_append(v_changed, 'qid_expiry_date');
  end if;
  if (not v_had_old and p_date_of_birth is not null)
     or (v_had_old and p_date_of_birth is distinct from v_old.date_of_birth) then
    v_changed := array_append(v_changed, 'date_of_birth');
  end if;

  begin
    insert into public.employee_sensitive (
      employee_id, qid_number, qid_expiry_date, date_of_birth, updated_by, updated_at
    ) values (
      p_employee_id, v_new_qid, p_qid_expiry_date, p_date_of_birth, auth.uid(), now()
    )
    on conflict (employee_id) do update set
      qid_number = excluded.qid_number,
      qid_expiry_date = excluded.qid_expiry_date,
      date_of_birth = excluded.date_of_birth,
      updated_by = auth.uid(),
      updated_at = now()
    returning * into v_saved;
  exception when unique_violation then
    -- Suppress Postgres detail containing the duplicate QID value
    raise exception 'DUPLICATE_QID';
  end;

  if array_length(v_changed, 1) is not null then
    v_action := case
      when not v_had_old then 'sensitive_created'
      when v_new_qid is null and p_qid_expiry_date is null and p_date_of_birth is null then 'sensitive_cleared'
      else 'sensitive_updated'
    end;

    insert into public.employee_sensitive_audit_log (
      employee_id, employee_code, employee_name, actor_user_id, action,
      changed_fields, qid_last4_before, qid_last4_after, old_dates, new_dates, reason
    ) values (
      v_emp.id, v_emp.employee_code, v_emp.full_name_en, auth.uid(), v_action,
      v_changed, v_old_last4, v_new_last4,
      case when v_had_old then jsonb_build_object(
        'date_of_birth', v_old.date_of_birth,
        'qid_expiry_date', v_old.qid_expiry_date
      ) else null end,
      jsonb_build_object(
        'date_of_birth', v_saved.date_of_birth,
        'qid_expiry_date', v_saved.qid_expiry_date
      ),
      left(trim(coalesce(p_reason, '')), 300)
    );
  end if;

  return jsonb_build_object(
    'employee_id', v_saved.employee_id,
    'has_qid', (v_saved.qid_number is not null),
    'qid_last4', v_saved.qid_last4,
    'qid_expiry_date', v_saved.qid_expiry_date,
    'date_of_birth', v_saved.date_of_birth,
    'days_until_expiry', case when v_saved.qid_expiry_date is null then null else (v_saved.qid_expiry_date - v_today) end,
    'expiry_tier', public._qid_expiry_tier(v_saved.qid_expiry_date, v_emp.status),
    'updated_at', v_saved.updated_at
  );
end;
$$;

revoke execute on function public.save_employee_sensitive(uuid, text, boolean, date, date, text) from public, anon;
grant execute on function public.save_employee_sensitive(uuid, text, boolean, date, date, text) to authenticated;

-- Sensitive Audit Log Reader (Owner + AAL2 ONLY; masked QID last 4 digits only)
create or replace function public.list_employee_sensitive_audit(
  p_limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_lim integer := greatest(1, least(500, coalesce(p_limit, 200)));
  v_res jsonb;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_res
  from (
    select
      l.id,
      l.employee_id,
      l.employee_code,
      l.employee_name,
      l.actor_user_id,
      coalesce(sp.display_name, 'Owner') as actor_name,
      l.action,
      l.changed_fields,
      l.qid_last4_before,
      l.qid_last4_after,
      l.old_dates,
      l.new_dates,
      l.reason,
      l.created_at
    from public.employee_sensitive_audit_log l
    left join public.staff_profiles sp on sp.user_id = l.actor_user_id
    order by l.created_at desc
    limit v_lim
  ) t;

  return v_res;
end;
$$;

revoke execute on function public.list_employee_sensitive_audit(integer) from public, anon;
grant execute on function public.list_employee_sensitive_audit(integer) to authenticated;

commit;
