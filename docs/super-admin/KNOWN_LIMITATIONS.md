# Known Limitations

1. **Migration & Edge Function Not Yet Deployed:** `database/super_admin_rbac_migration.sql` and `supabase/functions/admin` have been created locally and must be applied/deployed to staging before live testing against real data.
2. **Billing / Payments Not Implemented:** No Paystack credentials, subscription tables, invoice tables, or HMAC webhook handlers exist in this repository. `/admin/subscriptions` and `/admin/transactions` show honest "Not Implemented" notices.
3. **Auth User Listing Cap (`1,000`):** `service.auth.admin.listUsers({ page: 1, perPage: 1000 })` caps in-memory filtering/broadcasts at 1,000 users; add cursor-based server paging or SQL views once user counts approach 1,000.
4. **Runtime Enforcement of Dynamic Configs:** `ai_provider_configs`, `ai_agent_configs`, `feature_flags`, and `platform_settings` are persisted, audited, and editable in `/admin`. Wiring every existing Edge Function (`ask`, `run-agent`, `process-user-document`) to read those dynamic overrides at runtime (with safe defaults and short cache) is the next recommended step.
5. **Email Broadcast & External APM:** Notifications deliver **in-app only** (`user_notifications`). External email (Resend/Postmark), Sentry/APM, and multi-region uptime monitoring are not yet connected.
6. **Administrator Impersonation:** Intentionally not implemented to avoid introducing session-hijacking risks prior to formal design review and short-lived scoped token approval.
7. **Live Document Upload Queue Controls:** Metadata-only queue monitoring is implemented; automated retry/re-ingestion buttons for `legal_source_versions` require wiring to the ingestion worker / OCR host.
8. **PostgreSQL SQL Tests Pending Execution:** `database/tests/super_admin_rbac_test.sql` must be executed against PostgreSQL 17 (`pgvector`) in CI/staging.
