# LegaLens Super Admin Console — Initial Platform Audit

**Audit Date:** December 28, 2026  
**Repository Baseline:** `c:\Users\hp\Documents\legal_lens`  
**Audit Scope:** Full read-only inspection of architecture, roles/permissions, database schema, security controls, AI/provider integrations, APIs, and existing admin capabilities — completed prior to any Super Admin Console implementation.

---

## 1. Current Application Architecture

LegaLens is a **Supabase-native serverless LegalTech application** with an earlier FastAPI backend retired (`apps/web/lib/api-client.ts` header note).

- **Frontend (`apps/web/`):** Next.js 16.4.6 (App Router, Turbopack), React 19.2.4, TypeScript 5.3, Tailwind CSS 3.3, Lucide icons, Motion, local `@fontsource` fonts (`Space Grotesk`, `Plus Jakarta Sans`, `IBM Plex Mono`).
  - **Public routes:** `/`, `/privacy`, `/terms`, `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/callback`.
  - **Authenticated workspace (`apps/web/app/dashboard/`):** 15 routes including `/dashboard`, `/ask`, `/agents`, `/search`, `/cases`, `/constitution`, `/documents`, `/drafting`, `/intake`, `/matters`, `/rights`, `/compliance`, `/lawyers`, `/notifications`, `/settings`, and legacy `/admin`.
  - **Next.js API Routes (`apps/web/app/api/`):**
    - `GET /api/health` — checks presence of `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
    - `GET|POST /api/edge/[fn]` — same-origin proxy allowing `ask`, `legal`, `ask-user-document`, `analyze-document`, `draft-document`, `run-agent`, and `delete-account` with Bearer/cookie token forwarding, `Origin` check on `POST`, 256 KB body cap, and 55 s timeout.
- **Session & Edge Proxy (`apps/web/proxy.ts`):** Validates Supabase session cookie for `/dashboard` and `/dashboard/*` via `supabase.auth.getUser()`, redirecting unauthenticated requests to `/auth/login`. Uses `secure: NODE_ENV === 'production'`, `sameSite: 'lax'`. **Gap:** Does not yet protect `/admin` routes.
- **Backend Compute (`supabase/functions/`):** 9 Deno/TypeScript Edge Functions:
  1. `ask` (hybrid RAG Q&A, citation verification, PII redaction, multilingual support)
  2. `legal` (search, case law, constitution, amendments, integration status)
  3. `create-user-document-upload`
  4. `process-user-document`
  5. `ask-user-document`
  6. `analyze-document`
  7. `draft-document`
  8. `run-agent` (10 specialized agents)
  9. `delete-account` (Storage purge + `auth.admin.deleteUser`)
- **Shared AI & Security Modules (`supabase/functions/_shared/`):** `cors.mjs` (exact origin + loopback twin matching), `consent.mjs` (policy `2026-11-v1`), `rate-limit.mjs` (atomic DB RPC with isolate fallback), `openrouter.ts` / `openrouter-policy.mjs` (strict `{ zdr: true, data_collection: "deny" }`), `ai/policy.mjs` (data classes A–D, routing, pricing estimates), `ai/pii-redaction.mjs`, `ai/providers.ts`, `integrations/registry.mjs`.
- **Database (`database/`):** 11 SQL files (PostgreSQL + `pgvector` + `pgcrypto`).
- **Storage:** Private bucket `user-documents` (15 MiB limit; PDF, DOCX, TXT, PNG, JPEG; owner folder depth 1).
- **Document OCR (`services/unlimited-ocr-gateway/`):** Standalone Python/PyMuPDF gateway container (requires separate host via `UNLIMITED_OCR_GATEWAY_URL` + `UNLIMITED_OCR_GATEWAY_KEY`).
- **CI/CD (`.github/workflows/ci.yml`):** Automated jobs for web lint/audit/build, Deno type-checks, ingestion build, Node tests + offline eval, OCR gateway tests + Docker build, Gitleaks secret scan, and PostgreSQL 17 `pgvector` schema + RLS test execution.
- **Environment Keys (`apps/web/.env.local` — key names only inspected):** Only public Supabase keys (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_JWKS_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`) are present in `apps/web`. No `SUPABASE_SERVICE_ROLE_KEY` or AI provider keys live in the frontend workspace.

---

## 2. Existing Administrative Capabilities

Only **one** administrative page exists today:
- **`/dashboard/admin` (`apps/web/app/dashboard/admin/page.tsx` + `AdminCorpusReview.tsx`):**
  - Lists unverified, non-rejected `legal_source_versions`.
  - Allows expanding `legal_sections` previews.
  - Allows verifying (`verified = true`, `status = 'current'`) or rejecting (`status = 'rejected'`) versions with `review_notes`.
  - Enforced by RLS policies checking `(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'` and trigger `enforce_legal_source_version_audit()`.
- **Database-only admin surface:** `legal_professionals` has an admin RLS policy checking `app_metadata.role = 'admin'` and trigger `enforce_legal_professional_audit()`, **with no UI screen**.
- **Missing entirely:** Dedicated `/admin` console, user management, RBAC roles/permissions, AI provider/agent controls, document queue oversight, security center, immutable admin audit logs, support tickets, broadcast notifications, platform settings/feature flags, analytics, system health, privacy/DSAR queue, backup logs, approvals, and billing/subscriptions.

---

## 3. Existing Roles & Permissions

- **Role storage:** Single string key `auth.users.raw_app_meta_data ->> 'role'` (`'admin'` vs. unset).
- **Tamper resistance:** `app_metadata` cannot be modified by users via client SDK (unlike `user_metadata`), so ordinary users cannot self-grant `'admin'`.
- **Weaknesses:**
  1. **Binary all-or-nothing access:** Any `'admin'` can verify/publish legal sources **and** manage `legal_professionals`. There is no separation between Support, Legal Content, Finance, AI, Security Auditor, or Read-Only administrators.
  2. **No database role/permission catalogue:** Permissions are hardcoded inline in RLS policies.
  3. **No MFA enforcement gate for admins:** TOTP MFA enrollment/verification exists in `/dashboard/settings`, **but** neither `/dashboard/admin` nor any RLS policy requires `aal2`.
  4. **No last-admin protection or role audit trail:** Removing or corrupting `app_metadata.role` leaves no DB-enforced floor or immutable change history.
  5. **No temporary expiry, revocation tracking, or two-person approval.**

---

## 4. Database Assessment

Existing verified tables across `database/*.sql`:

| Domain | Tables | RLS | Key Notes |
|---|---|---|---|
| Legal Corpus | `legal_sources`, `legal_source_versions`, `legal_sections`, `document_chunks` | Enabled | Verified + current readable by `authenticated`; unverified readable/updatable only by `app_metadata.role = 'admin'`. |
| AI Conversations | `conversations`, `messages`, `citations` | Enabled | Owner-scoped; `citations` has `CHECK (chunk_id is not null)`. |
| User Documents | `user_documents`, `user_document_chunks`, `user_document_questions`, `user_document_answer_sources`, `document_analyses`, `generated_documents` | Enabled | Strict owner isolation; composite FKs hardened in v3; quota trigger fixed (`LL-CRIT-01`). |
| Matters | `legal_matters`, `legal_matter_tasks`, `legal_matter_notes`, `legal_matter_timeline`, `legal_matter_documents` | Enabled | Strict owner isolation. |
| AI Agents | `agent_runs` | Enabled | 10 agent types CHECK-constrained; owner read/delete only. |
| Compliance | `compliance_assessments`, `compliance_checklist_items` | Enabled | Owner-scoped NDPA 2023 tools. |
| Directory | `legal_professionals`, `consultation_requests`, `lawyer_waitlist` | Enabled | `waitlist` write-only from client; `consultation_requests` update trigger prevents tampering. |
| Notifications | `user_notifications`, `notification_preferences` | Enabled | Relative-path `link_href` CHECK enforced in v3. |
| Governance & Telemetry | `user_consent_events`, `rate_limit_events`, `ai_usage_events` | Enabled | `consume_rate_limit_for_user` & `record_ai_usage_for_user` restricted to `service_role` in v3. |

**Missing database tables for Super Admin governance:**
- `admin_roles`, `admin_permissions`, `admin_role_permissions`, `admin_user_roles`
- `admin_audit_events` (immutable append-only log)
- `security_events`
- `support_tickets`, `support_ticket_messages`
- `platform_settings`, `feature_flags`, `admin_setting_history`
- `ai_provider_configs`, `ai_agent_configs` (non-secret metadata only)
- `admin_approval_requests` (two-person approvals)
- `admin_internal_notes`
- `privacy_requests` (NDPA 2023 DSAR & incident workflow)
- `backup_verification_logs`

**Not present in repository (billing/payments):** Zero tables, Edge Functions, webhooks, or env vars exist for `subscriptions`, `payments`, `transactions`, `refunds`, `invoices`, or `Paystack`.

---

## 5. Security Weaknesses & Gaps Relevant to Admin Console

1. **No `/admin` protection in `apps/web/proxy.ts`:** Adding `/admin` requires updating `proxy.ts` so unauthenticated users are redirected at the edge, plus server-layout and Edge Function enforcement.
2. **Client-side `AdminCorpusReview.tsx` passes `reviewed_by` / `verified_by` emails from browser:** Server trigger `enforce_legal_source_version_audit()` overrides them correctly once v3 is applied, but admin mutations should go through a centralized audited server endpoint.
3. **No MFA (`aal2`) enforcement check on privileged operations.**
4. **No immutable centralized audit log table** capturing admin logins, user suspensions, role assignments, config changes, broadcasts, exports, and content access reasons.
5. **No explicit admin-side rate limit action** (`'admin'`) in `rate_limit_events` / `consume_rate_limit_for_user`.
6. **No separation-of-duties / two-person approval** for high-risk actions (removing last Super Admin, changing root permissions, bulk actions, disabling security controls).
7. **Frontend lacks `SUPABASE_SERVICE_ROLE_KEY` (positive security posture):** Privileged admin operations must execute inside a **Supabase Edge Function (`supabase/functions/admin`)**, never by placing a service-role key into browser bundles or client env files.

---

## 6. Missing Capabilities Matrix

| Area | Current State |
|---|---|
| Granular RBAC (8 roles + permissions) | Missing |
| Centralized `/admin` Console shell | Missing (only `/dashboard/admin` corpus review exists) |
| User Management (search, suspend, reactivate, notes, export) | Missing |
| Role & Permission Management UI | Missing |
| AI Provider Management (health, routing, quotas, fallback) | Partial (`registry.mjs` + `policy.mjs` static config only; no DB config/UI) |
| AI Agent Management (enable/disable, caps, runs monitor) | Partial (`agent_runs` table exists; no admin control plane) |
| Legal Knowledge Management | Partial (verify/reject UI exists; no professionals UI or full catalog view) |
| Document Management (metadata oversight, failures) | Missing |
| Subscriptions, Payments & Transactions (Paystack) | **Not implemented in repository** |
| Platform Settings & Feature Flags | Missing |
| Security Centre & Security Events | Missing |
| Immutable Admin Audit Logs | Missing |
| Support Management | Missing |
| Platform Broadcast Notifications | Missing (`user_notifications` exists for per-user alerts only) |
| Analytics & Reporting | Missing (`ai_usage_events` & `agent_runs` exist with no admin aggregation) |
| System Health | Partial (`GET /api/health` only) |
| Privacy & Compliance (NDPA 2023 DSAR queue) | Partial (user consent log + `delete-account` exist; no admin queue) |
| Backup & Recovery Visibility | Missing |
| Two-Person Approvals / Emergency Access / Impersonation | Missing |

---

## 7. Integration Dependencies

- **Supabase Auth Admin API** (inside `supabase/functions/admin` via `SUPABASE_SERVICE_ROLE_KEY`) for listing users, inspecting status/last sign-in, banning/suspending, and initiating deletion.
- **OpenRouter, Groq, Google Gemini** (server-side Edge secrets only — never exposed in plaintext; status reported as boolean `configured`).
- **Unlimited-OCR Gateway** (`UNLIMITED_OCR_GATEWAY_URL` + `UNLIMITED_OCR_GATEWAY_KEY`).
- **Laws.Africa Content API v3** (`LAWS_AFRICA_API_TOKEN`).
- **Paystack** — **not yet integrated**; finance modules will honestly show "Not implemented / Not configured" until keys, webhook verification, and billing tables are built.
- **External APM / Uptime / PITR APIs** — **not connected**; health/backup modules report real DB checks and logged verification entries only.

---

## 8. Recommended Architecture

1. **Database Layer (`database/super_admin_rbac_migration.sql` + rollback + SQL tests):**
   - Additive, idempotent, reversible migration defining the 8 roles, 36 granular permissions, role-permission mappings, `admin_user_roles`, immutable `admin_audit_events`, `security_events`, `support_tickets`, `platform_settings`, `feature_flags`, `admin_setting_history`, `ai_provider_configs`, `ai_agent_configs`, `admin_approval_requests`, `admin_internal_notes`, `privacy_requests`, and `backup_verification_logs`.
   - DB triggers blocking modification/deletion of `admin_audit_events`, blocking self-approval (`approver_id <> requester_id`), blocking deletion/revocation of the **last active `super_admin`**, blocking modification of protected root role definitions, and blocking secret keys in config tables.
   - `SECURITY DEFINER` permission helper RPCs (`has_admin_permission`, `is_any_admin`, `get_my_admin_access`).
2. **Backend Layer (`supabase/functions/admin/`):**
   - Dedicated Deno Edge Function reusing `_shared/cors.mjs` and `_shared/rate-limit.mjs`.
   - Strict deny-by-default authorization: validates JWT → checks MFA (`aal2`) if `ADMIN_REQUIRE_MFA=true` → verifies exact granular permission in Postgres → validates inputs → executes minimal scoped operation → records immutable `admin_audit_events`.
   - Proxied same-origin via existing `apps/web/app/api/edge/[fn]/route.ts` (adding `'admin'` to `ALLOWED_FUNCTIONS`).
3. **Frontend Layer (`apps/web/app/admin/`):**
   - Protected via `apps/web/proxy.ts` (redirect unauthenticated to `/auth/login?next=/admin`) **and** server layout (`apps/web/app/admin/layout.tsx`, `noindex, nofollow`).
   - Reuses LegaLens palette (`#14261E`, `#F8F7F4`/`#F5F1E7`, `#B08D3E`/`#785D16`, `#8C3B2E`) and typography (`Space Grotesk`, `Plus Jakarta Sans`, `IBM Plex Mono`).
   - Zero mock data — all metrics come from `/api/edge/admin`, and unimplemented integrations (Paystack/billing, automated impersonation execution, external PITR restore) display explicit honest status notices.

---

## 9. Implementation Priorities

1. **Priority 1 — Security Foundation:** `super_admin_rbac_migration.sql`, rollback, bootstrap SQL, SQL test suite, `supabase/functions/admin` (+ `logic.mjs` / `logic.test.mjs`), `/api/edge/admin` proxy allowlist, `proxy.ts` `/admin` protection.
2. **Priority 2 — Core Administration:** `/admin` shell & layout, Dashboard, Users, Roles, Permissions, Security Centre, Audit Logs.
3. **Priority 3 — Platform Operations:** AI Management, AI Agents, Legal Knowledge (corpus + professionals), Documents (metadata oversight), Platform Settings & Feature Flags, System Health, Integrations.
4. **Priority 4 — Business Operations:** Support, Notifications (broadcast with confirmation), Analytics & CSV export, Subscriptions & Transactions (honest unconfigured state).
5. **Priority 5 — Advanced Governance:** Two-Person Approvals (`/admin/approvals`), Privacy & NDPA 2023 Compliance, Backup & Recovery logs, documented limitations for impersonation & emergency access.

---

## 10. Potential Breaking Changes & Mitigations

- **Legacy `/dashboard/admin` route:** Preserved unchanged so existing `app_metadata.role === 'admin'` reviewers continue working until migrated into explicit `admin_user_roles`.
- **Existing `rate_limit_events` CHECK constraint:** Expanded additively to include `'admin'` alongside all existing actions (zero data loss).
- **Existing user-facing tables & RLS:** Untouched except additive admin `SELECT`/`UPDATE` policies where strictly scoped — zero weakening of cross-user isolation.
- **No production migrations executed:** All SQL files are delivered for review and explicit staging/production execution by the platform owner.
