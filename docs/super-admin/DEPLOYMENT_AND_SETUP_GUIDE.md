# Deployment and Setup Guide

> **Safety Rule:** Execute all steps on **staging** first. Never run unreviewed migrations on production.

## Step 1 — Apply Database Migration (SQL Editor)

1. Confirm prior migrations through `database/security_remediation_v3_migration.sql` are applied.
2. Run `database/super_admin_rbac_migration.sql` in Supabase Dashboard → SQL Editor.
3. Verify zero errors. (Re-running is safe / idempotent.)

## Step 2 — Run SQL Invariant Tests (Staging / CI Only)

Run `database/tests/super_admin_rbac_test.sql` on a non-production database and verify notice: `ALL super_admin_rbac_test CHECKS PASSED`.

## Step 3 — Bootstrap First Super Admin

1. Sign up normally in the LegaLens app with the owner account.
2. Open `database/bootstrap_super_admin.sql` in Supabase SQL Editor.
3. Replace `'owner@your-domain.example'` with the exact verified owner email.
4. Execute once. This assigns `super_admin` and records `rbac.bootstrap_super_admin` in `admin_audit_events`.
5. Enroll TOTP MFA in `/dashboard/settings` → **Security**.

## Step 4 — Deploy `admin` Edge Function & Optional MFA Lock

```bash
supabase functions deploy admin
```

Optional Edge Function secret (strongly recommended in production after enrolling MFA):

```bash
supabase secrets set ADMIN_REQUIRE_MFA=true
```

## Step 5 — Deploy Web App

Deploy `apps/web` (which now includes `/admin/*`, `proxy.ts` protection, and `'admin'` allowlisted inside `/api/edge/[fn]/route.ts`).

## Step 6 — Smoke Verification

1. Sign in as an **ordinary user** → visit `/admin` → confirm **Administrative access required** (and verify `audit_logs` records no leaked data).
2. Sign in as **Super Admin** → visit `/admin/dashboard` → confirm live counts load and zero errors appear.
3. Create a secondary `read_only_admin` test user → confirm they cannot see mutation buttons and receive HTTP `403` on direct mutating calls.

## Rollback

Export `public.admin_audit_events` first, then run `database/rollbacks/super_admin_rbac_rollback.sql` if reverting on staging.
