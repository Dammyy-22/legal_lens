# Database Changes

## 1. Migration Files Added

- **Forward Migration:** `database/super_admin_rbac_migration.sql` (idempotent, additive, NOT executed on production)
- **Rollback Script:** `database/rollbacks/super_admin_rbac_rollback.sql`
- **Owner Bootstrap Template:** `database/bootstrap_super_admin.sql` (placeholder email only)
- **Automated SQL Test Suite:** `database/tests/super_admin_rbac_test.sql`

## 2. New Tables (17)

1. `public.admin_roles` — 8 seeded system roles with `rank`, `is_system`, `is_protected`.
2. `public.admin_permissions` — 39 granular capability definitions with `is_sensitive`.
3. `public.admin_role_permissions` — role → permission mapping.
4. `public.admin_user_roles` — user → role assignment with expiry, revocation, reason, partial unique index on active rows.
5. `public.admin_audit_events` — immutable append-only audit log (`actor_id`, `actor_email`, `actor_roles`, `action`, `target_type`, `target_id`, `outcome`, `reason`, `request_id`, `metadata`, `created_at`).
6. `public.security_events` — threat/event log with severity, masked IP, outcome, investigation workflow.
7. `public.admin_internal_notes` — staff notes on user accounts (isolated from end users).
8. `public.support_tickets` — user support & account recovery queue.
9. `public.support_ticket_messages` — internal notes / responses linked to tickets.
10. `public.platform_settings` — non-secret operational settings (`CHECK` rejects secret-like keys).
11. `public.feature_flags` — feature toggles seeded with 8 real platform flags (`payments_billing` defaults `false`).
12. `public.admin_setting_history` — immutable history of settings, flags, AI configs, and role-permission changes.
13. `public.ai_provider_configs` — non-secret metadata for OpenRouter, Groq, Gemini, Unlimited-OCR, Laws.Africa.
14. `public.ai_agent_configs` — seeded configs for all 10 LegaLens agents with tool allowlists and caps.
15. `public.admin_approval_requests` — two-person approval queue (`CHECK (approver_id is null or approver_id <> requester_id)`).
16. `public.privacy_requests` — NDPA 2023 DSAR & incident tracking table.
17. `public.backup_verification_logs` — backup & restore drill verification log (no secrets/dumps).

## 3. Existing Table Changes

- `public.rate_limit_events` CHECK constraint expanded additively to include `'admin'`.
- `public.consume_rate_limit_for_user(...)` updated to allow `'admin'` action.
- Zero existing user data or user-facing RLS policies weakened or deleted.

## 4. Database Functions & Triggers

- `prevent_admin_audit_mutation()` trigger on `admin_audit_events` — raises `42501` on `UPDATE` or `DELETE`.
- `protect_super_admin_role()` trigger on `admin_roles` — blocks deletion or flag tampering of `super_admin`.
- `prevent_last_super_admin_removal()` trigger on `admin_user_roles` — uses `pg_advisory_xact_lock` to prevent concurrent removal of the last active Super Admin.
- `has_admin_permission(text)`, `is_any_admin()`, `get_my_admin_access()` — `SECURITY DEFINER` helpers checking active, non-revoked, non-expired assignments.
