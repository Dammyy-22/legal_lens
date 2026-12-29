# Super Admin Console — Architecture

## 1. High-Level Design

The LegaLens Super Admin Console uses a **three-tier zero-trust architecture** integrated directly into the existing Next.js + Supabase codebase — **no frontend service-role key** and **no separate microservice or duplicate identity system**.

```
Browser (/admin/*)
   │  Session cookies (proxy.ts redirect) + Bearer JWT
   ▼
Next.js Same-Origin Proxy (/api/edge/admin)
   │  Same-origin Origin check (POST) · 256 KB cap · 55 s timeout · Allowlist
   ▼
Supabase Edge Function (supabase/functions/admin)
   │  1. JWT verification (auth.getUser())
   │  2. Active RBAC load from admin_user_roles → admin_roles → admin_role_permissions
   │  3. Deny-by-default action → exact permission check
   │  4. Optional MFA (aal2) enforcement on sensitive actions
   │  5. Rate limiting (admin: 120 req/min)
   │  6. Service-role execution of minimal scoped operation
   │  7. Append-only admin_audit_events + security_events recording
   ▼
PostgreSQL (RLS + Security Triggers + Immutable Audit Log)
```

## 2. Route Structure (`apps/web/app/admin/`)

- `/admin` → redirects to `/admin/dashboard`
- `/admin/dashboard` — Live operational KPIs across users, AI, corpus, governance queues, and providers
- `/admin/users` — Search, filter, inspect metadata, suspend/reactivate, internal notes, delete, CSV export
- `/admin/roles` — 8 system roles, custom role creation, assignment & revocation
- `/admin/permissions` — Interactive RBAC matrix with protected Super Admin guard
- `/admin/approvals` — Two-person approval workflow (`requester_id <> approver_id`)
- `/admin/ai-management` — Provider priority, model routing, quotas, enable/disable, 30-day usage
- `/admin/ai-agents` — All 10 LegaLens agents, tool allowlists, step/timeout/token caps, run history
- `/admin/legal-knowledge` — Corpus versions, verification/rejection queue, professionals directory
- `/admin/documents` — Metadata-only uploaded document queue & failure tracking
- `/admin/support` — Support ticket queue, priority/status management, ticket creation
- `/admin/notifications` — Audited in-app announcements & broadcast history
- `/admin/subscriptions` — Honest "Not Implemented" module (Paystack not yet integrated)
- `/admin/transactions` — Honest "Not Implemented" module (no payment ledger yet)
- `/admin/analytics` — Real 30-day breakdown by feature, language, agent, and MIME type
- `/admin/security` — Security events monitoring, severity/status investigation, MFA posture
- `/admin/audit-logs` — Immutable append-only administrative ledger
- `/admin/privacy-compliance` — NDPA 2023 DSAR queue, consent summary, incident tracking
- `/admin/backup-recovery` — Backup verification logs & proposed RTO/RPO targets
- `/admin/integrations` — Non-secret provider configuration booleans
- `/admin/system-health` — Live DB/storage round-trip probes & integration status
- `/admin/platform-settings` — Non-secret settings, feature flags, and change history

## 3. Protection Layers

1. **Edge middleware (`apps/web/proxy.ts`):** Redirects unauthenticated visitors away from `/admin` and `/admin/*`.
2. **Server layout (`apps/web/app/admin/layout.tsx`):** Re-checks `getServerUser()`, sets `robots: { index: false, follow: false }`.
3. **Client shell (`AdminShell.tsx`):** Calls `admin` action `me` to load actual roles/permissions; hides unauthorized nav items; displays clear Permission Denied screen to non-admins.
4. **Edge Function (`supabase/functions/admin/index.ts`):** Real enforcement point — checks JWT, exact permission, MFA when enabled, rate limit, and writes immutable audit logs.
5. **PostgreSQL RLS & Triggers:** Protects `admin_audit_events` from modification/deletion, protects `super_admin` role metadata, blocks removal of the last active Super Admin, blocks self-approval, and rejects secret-like keys in `platform_settings`.

## 4. Compatibility with Legacy `/dashboard/admin`

The existing `/dashboard/admin` corpus-review screen (`app_metadata.role === 'admin'`) remains untouched so current workflows continue operating until explicitly migrated into `admin_user_roles` via `database/bootstrap_super_admin.sql`.
