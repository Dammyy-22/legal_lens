# LegaLens — Staging & Production Deployment Guide

**Important:** Do **not** deploy directly to production until staging passes all checks in `PRE_PRODUCTION_READINESS_REPORT.md` and explicit release approval is granted.

---

## 1. Pre-Deployment Checklist
1. Fix the moderate `semver` advisory (`npm --prefix apps/web audit fix`) and verify `npm --prefix apps/web run lint`, `typecheck`, and `build` pass.
2. Push to a feature branch and confirm **all GitHub Actions CI jobs pass** (`web`, `edge-functions`, `ingestion-build`, `document-pipeline-tests`, `ocr-gateway-tests`, `secret-scan`, `schema`).
3. Confirm database backups / point-in-time recovery (PITR) are enabled in Supabase before running migrations.

---

## 2. Database Migrations (Staging First)
Run in Supabase Dashboard → SQL Editor in exact order:
1. `database/super_admin_rbac_migration.sql` (creates 17 RBAC/governance tables, seeds roles, permissions, settings, flags, providers, and 10 agents; safe to re-run).
2. `database/billing_paystack_migration.sql` (creates 5 Paystack billing tables with strict RLS and proposed starter plans; safe to re-run).
3. `database/bootstrap_super_admin.sql` (replace placeholder with primary owner email **only in SQL Editor — never commit**).
4. Have the second administrator sign up normally and enroll TOTP MFA, then run `database/provision_second_super_admin.sql`.

*Rollback scripts (export audit & financial records first):*
- `database/rollbacks/billing_paystack_rollback.sql`
- `database/rollbacks/super_admin_rbac_rollback.sql`

---

## 3. Supabase Edge Function Secrets
Configure via `supabase secrets set --project-ref <PROJECT_REF>` (never commit real values):
- `ALLOWED_ORIGINS=https://your-staging-or-prod-domain`
- `OPENROUTER_API_KEY=<key>`
- `PAYSTACK_SECRET_KEY=sk_test_...` (staging sandbox) or `sk_live_...` (production after approval)
- `PAYSTACK_HIGH_VALUE_REFUND_KOBO=5000000` (₦50,000 two-person approval threshold)
- `ADMIN_REQUIRE_MFA=true` *(set after both Super Admins enroll TOTP MFA)*
- `SENTRY_DSN=<optional_dsn>` & `SENTRY_ENVIRONMENT=staging|production`
- `UPTIME_WEBHOOK_URL=<optional_webhook>`

---

## 4. Deploy Supabase Edge Functions
```bash
supabase functions deploy platform-config --no-verify-jwt --project-ref <PROJECT_REF>
supabase functions deploy paystack-webhook --no-verify-jwt --project-ref <PROJECT_REF>
supabase functions deploy admin --project-ref <PROJECT_REF>
supabase functions deploy billing --project-ref <PROJECT_REF>
supabase functions deploy ask --project-ref <PROJECT_REF>
supabase functions deploy run-agent --project-ref <PROJECT_REF>
supabase functions deploy draft-document --project-ref <PROJECT_REF>
supabase functions deploy analyze-document --project-ref <PROJECT_REF>
supabase functions deploy ask-user-document --project-ref <PROJECT_REF>
supabase functions deploy create-user-document-upload --project-ref <PROJECT_REF>
supabase functions deploy process-user-document --project-ref <PROJECT_REF>
supabase functions deploy legal --project-ref <PROJECT_REF>
```

Configure Paystack Webhook URL in the Paystack Dashboard:
`https://<PROJECT_REF>.supabase.co/functions/v1/paystack-webhook`

---

## 5. Web App Deployment Environment Variables
Set in hosting provider (Vercel / etc.):
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_APP_ENV=staging|production`
- `NEXT_PUBLIC_SENTRY_DSN` *(optional)*

---

## 6. Post-Deployment Smoke Verification
1. `GET /api/health` returns `200`.
2. `GET /api/platform-config` returns `200` with `platform_name: "LegaLens"`.
3. Enable `maintenance_mode` in `/admin/platform-settings` → confirm ordinary user redirects to `/maintenance` and direct `POST /api/edge/ask` returns `503 maintenance_mode`, while `/admin/dashboard` stays accessible → disable `maintenance_mode`.
4. Disable `document_generator` flag → confirm `/dashboard/drafting` shows disabled in nav and direct `POST /api/edge/draft-document` returns `503 feature_disabled` → re-enable.
5. With `payments_billing` enabled and `sk_test_*` set, complete a Paystack sandbox checkout and verify `payment_webhook_events`, `payment_transactions`, and `user_subscriptions` update cleanly (duplicate delivery returns `duplicate: true`).
6. Verify `/admin/security` and `/admin/audit-logs` record privileged actions with zero plaintext secrets or raw card data.
