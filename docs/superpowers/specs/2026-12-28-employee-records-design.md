# Thobe Al-Meeza — Employee Records & Protected QID Design Spec

**Date:** 2026-12-28
**Status:** Approved by user

## Intent
Extend the Store Console (`admin.html`) `#employees` and `#hr-audit` views with complete employee records (including staff without console logins), private employee photos, 60-day and 30-day QID expiry warnings, and strictly isolated Owner + 2FA (`aal2`) protection for QID number, QID expiry date, and date of birth — with audited reveal/edit logging and zero leakage to other roles, signed-out visitors, browser storage, URLs, logs, exports, or the public website.

## Supersedes Note
Supersedes the earlier "no QID / national ID" rule in `2026-12-27-employees-design.md` and `migration_employees.sql` **only** for `qid_number`, `qid_expiry_date`, and `date_of_birth` stored inside the separate 2FA-protected `public.employee_sensitive` table. **Bank details, IBAN, account numbers, passport, and visa remain strictly forbidden.**

## Approved Structure & Defaults
1. **Separate `public.employees` table** with nullable `user_id` FK linking optionally to `auth.users` / `staff_profiles` so workshop staff (tailors, finishers, helpers) without console logins can be tracked alongside login-enabled staff.
2. **Existing `staff_profiles` preserved** for Managers' Attendance/Leave approval queues (minimal `display_name` only; zero mobile, emergency contact, QID, DOB, or photo in `staff_profiles`).
3. **Private employee photos (`employee-photos` bucket)** restricted to `is_owner()` (`public = false`, 2 MB max, `jpeg/png/webp` only, no SVG), accessed solely via short-lived **60-second** signed URLs.
4. **Validation defaults:** `full_name_en` and `joining_date` required; `full_name_ar` and `gender` (`'' | 'female' | 'male'`) optional; `qid_number` optional when not yet issued, strictly 11 digits and unique when provided.

## Security Rules
- **Database-enforced 2FA (`aal2`):** `public.is_owner_mfa()` checks active Owner **and** `auth.jwt()->>'aal' = 'aal2'`.
- **Isolated table with zero direct access:** `public.employee_sensitive` has RLS (`is_owner_mfa()`) **and** `REVOKE ALL` from `public, anon, authenticated`. All reads, masked summaries, reveals, expiry alerts, and writes pass strictly through audited `SECURITY DEFINER` RPCs.
- **Duplicate QID non-leakage:** `save_employee_sensitive` catches `unique_violation` and raises `'DUPLICATE_QID'` without echoing the QID.
- **Masked by default + audited reveal:** List/summary RPCs return `qid_last4` only (never `qid_number`). Only `reveal_employee_qid` returns the full 11 digits via `POST` RPC after writing an immutable `qid_revealed` audit row. UI auto-re-masks after 30 seconds, on dialog close, and when the tab loses visibility.
- **Expiry alerts gated by 2FA:** 60-day, 30-day, and expired QID alerts are returned **only** to `is_owner_mfa()`.
- **No QID in URLs, logs, exports, browser storage, or public pages:** Audit logs record `qid_last4_before`/`after` and changed field names only — never full QID. Local test mode (`!db`) stores **all** new employee and sensitive dummy data strictly **in memory** (wiped on reload), never in `localStorage` / `sessionStorage` / cookies.
- **Deactivation preserves records:** Marking an employee `left` sets `left_date` and mandatory `left_reason`, and atomically disables any linked `staff_profiles.active = false` (blocks self-deactivation).

## Backup Note
- Local snapshot created before changes: `/Users/sahal/Downloads/thobe-al-meeza-backup-2026-12-28-pre-employee-records` (`9.4M`).
- Live Supabase DB backup must be taken via **Supabase Dashboard → Database → Backups** or `pg_dump` before running `migration_employee_records.sql` (because `config.js` currently has empty `url`/`key`).
