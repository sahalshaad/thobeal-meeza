-- ==========================================================================
-- Thobe Al-Meeza — RLS & Access Control Verification for Employee Records
-- Run manually in Supabase SQL Editor AFTER running migration_employee_records.sql
-- using DUMMY test users/QIDs only (never real QIDs). Everything runs inside
-- a transaction and ROLLS BACK at the end.
-- ==========================================================================

begin;

-- Replace these UUIDs with your disposable test auth.users IDs before running:
--   v_owner_uid   (active owner in staff_profiles)
--   v_manager_uid (active manager in staff_profiles)
--   v_cashier_uid (active cashier in staff_profiles)
--   v_prod_uid    (active production_staff in staff_profiles)

-- 1. Check bucket is private & rejects SVG
select id, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'employee-photos';
-- Expect: public = false, file_size_limit = 2097152, allowed_mime_types = {image/jpeg,image/png,image/webp}

-- 2. Check direct privileges revoked from anon & authenticated on sensitive tables
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('employee_sensitive', 'employee_sensitive_audit_log')
  and grantee in ('anon', 'authenticated', 'PUBLIC');
-- Expect: 0 rows

-- 3. Check anon cannot read employees or call RPCs
set local role anon;
select count(*) from public.employees; -- Expect: permission denied
reset role;

-- 4. Test authenticated roles (uncomment and substitute real test UUIDs)
/*
-- Owner WITHOUT 2FA (aal1) can read employees, MUST fail on sensitive RPCs:
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<OWNER_UID>', 'role', 'authenticated', 'aal', 'aal1')::text, true);
select count(*) from public.employees;                         -- Expect: succeeds
select public.get_employee_sensitive_summaries();              -- Expect: ERROR OWNER_MFA_REQUIRED
select public.get_qid_expiry_alerts();                         -- Expect: ERROR OWNER_MFA_REQUIRED
select public.list_employee_sensitive_audit(10);               -- Expect: ERROR OWNER_MFA_REQUIRED
reset role;

-- Owner WITH 2FA (aal2) succeeds on sensitive RPCs:
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<OWNER_UID>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select public.get_employee_sensitive_summaries();              -- Expect: JSON array (NO qid_number key!)
select public.get_qid_expiry_alerts();                         -- Expect: JSON array
select public.list_employee_sensitive_audit(10);               -- Expect: JSON array (NO full QID!)
reset role;

-- Manager / Cashier / Production staff: 0 rows on employees & employee-photos, ERROR on RPCs:
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<MANAGER_UID>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select count(*) from public.employees;                         -- Expect: 0
select count(*) from storage.objects where bucket_id = 'employee-photos'; -- Expect: 0
select public.get_employee_sensitive_summaries();              -- Expect: ERROR OWNER_MFA_REQUIRED
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<CASHIER_UID>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select count(*) from public.employees;                         -- Expect: 0
select count(*) from storage.objects where bucket_id = 'employee-photos'; -- Expect: 0
select public.save_employee_record(p_full_name_en := 'X');     -- Expect: ERROR OWNER_ONLY
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<PROD_UID>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select count(*) from public.employees;                         -- Expect: 0
select count(*) from storage.objects where bucket_id = 'employee-photos'; -- Expect: 0
reset role;
*/

rollback;
