# Security Controls

1. **Deny-by-Default RBAC:** Unknown actions and missing permissions always fail closed with HTTP `403`, write a `denied` audit record, and log a `security_events` alert.
2. **Zero Frontend Service-Role Keys:** `SUPABASE_SERVICE_ROLE_KEY` is never referenced in `apps/web/`. All privileged mutations execute inside `supabase/functions/admin`.
3. **Same-Origin Edge Proxy:** `apps/web/app/api/edge/[fn]/route.ts` enforces allowlisted function names, same-origin `Origin` check on `POST`, 256 KB body limit, 55 s timeout, and `Cache-Control: private, no-store`.
4. **Immutable Audit Trail:** Database trigger `prevent_admin_audit_mutation()` rejects `UPDATE` and `DELETE` on `admin_audit_events`. Metadata passes through `sanitizeAuditMetadata()` which redacts `secret`, `password`, `token`, `api_key`, `private_key`, `service_role`, `webhook_secret`, `authorization`, and `cookie`.
5. **Two-Person Separation of Duties:** `admin_approval_requests` enforces `approver_id <> requester_id` in both `logic.mjs` and a PostgreSQL `CHECK` constraint.
6. **Super Admin Floor & Protection:** `protect_super_admin_role()` blocks deletion/tampering of `super_admin`, and `prevent_last_super_admin_removal()` uses an advisory transaction lock to prevent removing the last active Super Admin.
7. **Self-Escalation Prevention:** Non-Super Admins cannot assign roles to themselves, assign `super_admin`, manage roles with `rank >= actorMaxRank`, or grant permissions they do not personally hold.
8. **Optional Enforced MFA (`aal2`):** Enabling `platform_settings.admin_require_mfa = true` (or `ADMIN_REQUIRE_MFA=true` env secret) blocks sensitive mutations unless the JWT carries `aal = 'aal2'`.
9. **Secret Blocking in Configs:** Both `platform_settings` CHECK constraint and `isSecretSettingKey()` reject secret-like keys.
10. **Privacy Minimization:** Private user document contents and chat transcripts are excluded from list views. Inspecting document chunks (`documents.inspect`) requires `documents.inspect`, a 10+ character justification, and logs both an audit event and a `security_events` entry.
11. **IP Masking & CSV Safety:** Client IPs are masked to `/24` (IPv4) or prefix (IPv6); CSV exports neutralize leading formula characters (`=`, `+`, `-`, `@`, tab, CR).
12. **Indexing Protection:** `/admin` layout sets `robots: { index: false, follow: false }`.
