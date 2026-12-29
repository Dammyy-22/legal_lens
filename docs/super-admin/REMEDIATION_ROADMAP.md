# Super Admin Remediation & Enhancement Roadmap

## Immediate (Pre-Production Gate)
1. Apply `database/super_admin_rbac_migration.sql` on **staging** and run `database/tests/super_admin_rbac_test.sql`.
2. Add `super_admin_rbac_migration.sql`, rollback, and test SQL steps into `.github/workflows/ci.yml` (`schema` job).
3. Add `deno check supabase/functions/admin/index.ts` to CI (`edge-functions` job).
4. Bootstrap at least **two** `super_admin` accounts with verified TOTP MFA and enable `ADMIN_REQUIRE_MFA=true`.
5. Deploy `supabase functions deploy admin` and verify two-account RBAC isolation tests live.

## Short-Term (Runtime Wiring & Scale)
6. Wire `ask`, `run-agent`, `draft-document`, and `process-user-document` to honor `feature_flags`, `platform_settings`, `ai_provider_configs`, and `ai_agent_configs` with a short TTL cache and safe fail-closed defaults.
7. Replace `listUsers({ perPage: 1000 })` with paginated Postgres RPC / view once user growth approaches 1,000 accounts.
8. Add automated Playwright E2E checks verifying non-admins cannot access `/admin` and `read_only_admin` cannot trigger mutations.
9. Integrate Sentry / external uptime monitoring and surface live status inside `/admin/system-health`.

## Medium-Term (Commercial & Governance)
10. Implement Paystack checkout, signed HMAC-SHA512 webhook handler, subscription/transaction/refund tables, and connect `/admin/subscriptions` and `/admin/transactions`.
11. Integrate transactional email provider (e.g., Resend/Postmark) for support replies, security alerts, and platform announcements.
12. Add scheduled automated backup verification reporting into `backup_verification_logs` and run quarterly restore drills.
13. Design formal short-lived, read-only, dual-approved impersonation only if future support volume justifies the risk.
