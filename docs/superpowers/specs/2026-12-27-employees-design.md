# Thobe Al-Meeza — Employees & HR Design Spec

**Date:** 2026-12-27
**Status:** Approved by user

## Intent
Add an **Employees** module (`#my-attendance`, `#my-leave`, `#employees`, `#attendance`, `#leave`, `#salaries`, `#hr-audit`) to the Thobe Al-Meeza Store Console (`admin.html`) using the existing Supabase Postgres database, with individual logins, account disabling, database-enforced roles (`owner`, `manager`, `cashier`, `production_staff`), server-time attendance & manager-approved corrections, Owner-defined leave types/balances, manual QAR salary records & printable payslips (zero invented labour law rules), Owner-only salary secrecy, immutable HR audit logging, and zero stored ID or bank account numbers.

## Approved Defaults
1. **Salaries & Daily Cash:** Kept separate from shop `expenses` / `daily_closings` to prevent double-counting.
2. **HR Audit Log:** Strictly **Owner-only** (`is_owner()`) so salary and role changes never leak to Managers.

## Hard Rules
- **No ID or bank account numbers:** Zero columns or inputs for QID, national ID, passport, visa, IBAN, or bank account numbers.
- **No invented labour law calculations:** No statutory overtime multipliers, gratuity/end-of-service formulas, tax, or auto-holiday logic. `net_pay = round(basic_pay + allowances + overtime_pay - deductions - advances_deducted, 2)` from Owner-entered QAR values only.
- **Disabled access immediately revokes rights:** `active = false` in `staff_profiles` blocks `is_owner()`, `is_manager()`, `is_cashier()`, `is_production_staff()`, `is_staff()`, `can_manage_production()`, `can_view_costs()`, and `is_active_employee()` immediately. Never delete employee profiles.
- **Role isolation (DB RLS + RPCs):**
  - `production_staff`: `#my-attendance`, `#my-leave`, `#materials` (no costs), `#production` (no costs/cancel). Blocked from POS, CRM, Suppliers, Purchases, Salaries, Audit, and other employees' records.
  - `cashier`: `#my-attendance`, `#my-leave`, `#pos`, `#receipts`. Blocked from Production, Salaries, Audit, and other employees' records.
  - `manager`: `#my-attendance`, `#my-leave`, `#materials`, `#production`, `#attendance`, `#leave` (approvals, no self-approval, no types/balances), plus `#suppliers`/`#purchases`/`#production-costs` only when `can_view_costs = true`. Blocked from `salary_records`, `salary_advances`, `hr_audit_log`, editing roles, and disabling accounts.
  - `owner`: full access to everything including `#employees`, leave types/balances, `#salaries`, payslips, and `#hr-audit`.
- **Immutable Audit Log:** Append-only `hr_audit_log` records before/after JSON for role/status/permission changes, attendance clock-in/out & correction approvals, leave balance/status changes, and salary/advance changes.

## Backup Note
Local snapshot created at `/Users/sahal/Downloads/thobe-al-meeza-backup-2026-12-27-pre-employees` (`4.2M`).
Because `config.js` has empty `url`/`key`, take a live Supabase backup (`Database → Backups` or `pg_dump`) before running `migration_employees.sql`.
