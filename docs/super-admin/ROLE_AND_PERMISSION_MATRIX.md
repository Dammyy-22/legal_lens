# Role and Permission Matrix

## 1. Administrative Roles (Seeded in `public.admin_roles`)

| Role Key | Display Name | Rank | Protected | Scope Summary |
|---|---|---:|---|---|
| `super_admin` | Super Admin | 100 | Yes | All 39 permissions; protected from deletion and direct permission stripping. |
| `platform_admin` | Platform Administrator | 80 | No | General operations; **cannot** manage root permissions, delete users, approve refunds, or alter backups. |
| `ai_admin` | AI Administrator | 65 | No | AI providers, routing, quotas, agents, analytics, health, integrations. |
| `legal_content_admin` | Legal Content Administrator | 60 | No | Legal sources, versions, publish/reject, professionals directory, document metadata, analytics. |
| `finance_admin` | Finance Administrator | 60 | No | Future billing, subscriptions, refunds, analytics, read-only user lookup. |
| `security_auditor` | Security Auditor | 55 | No | Read-only security events, audit logs, RBAC, users, health, backups, AI, settings. |
| `support_admin` | User Support Administrator | 50 | No | Users (read/note/suspend), support tickets, privacy requests, document metadata. |
| `read_only_admin` | Read-Only Administrator | 20 | No | Read-only dashboard, analytics, health, corpus, AI, agents, settings, backups. |

## 2. Permission Catalogue (39 Granular Keys)

| Permission | Category | Sensitive | Role Grants |
|---|---|---|---|
| `dashboard.read` | overview | No | All 8 roles |
| `users.read` | users | No | super, platform, support, finance, auditor |
| `users.create` | users | Yes | super |
| `users.update` | users | No | super, platform, support |
| `users.suspend` | users | Yes | super, platform, support |
| `users.delete` | users | Yes | super |
| `users.export` | users | Yes | super |
| `roles.read` | rbac | No | super, platform, auditor |
| `roles.manage` | rbac | Yes | super |
| `permissions.manage` | rbac | Yes | super |
| `ai.read` | ai | No | super, platform, ai, auditor, read_only |
| `ai.configure` | ai | Yes | super, ai |
| `ai.disable` | ai | Yes | super, ai |
| `agents.read` | agents | No | super, platform, ai, auditor, read_only |
| `agents.manage` | agents | Yes | super, ai |
| `legal_content.read` | legal | No | super, platform, legal, read_only |
| `legal_content.create` | legal | No | super, legal |
| `legal_content.update` | legal | No | super, legal |
| `legal_content.publish` | legal | Yes | super, legal |
| `documents.read` | documents | No | super, platform, support, legal |
| `documents.inspect` | documents | Yes | super |
| `billing.read` | billing | No | super, finance |
| `billing.manage` | billing | Yes | super, finance |
| `refunds.approve` | billing | Yes | super, finance |
| `analytics.read` | analytics | No | super, platform, legal, finance, ai, read_only |
| `security.read` | security | No | super, platform, auditor |
| `security.manage` | security | Yes | super |
| `audit_logs.read` | audit | No | super, platform, auditor |
| `support.read` | support | No | super, platform, support |
| `support.manage` | support | No | super, platform, support |
| `notifications.send` | notifications | Yes | super, platform |
| `platform_settings.read` | settings | No | super, platform, auditor, read_only |
| `platform_settings.manage` | settings | Yes | super, platform |
| `integrations.manage` | integrations | Yes | super, ai |
| `system_health.read` | health | No | super, platform, ai, auditor, read_only |
| `privacy_requests.manage` | privacy | Yes | super, platform, support |
| `approvals.manage` | governance | Yes | super |
| `backups.read` | backups | No | super, platform, auditor, read_only |
| `backups.manage` | backups | Yes | super |

## 3. Core Enforcement Rules

- **Deny by default:** Any unknown action or ungranted permission returns HTTP `403` and logs a denied audit event + security event.
- **No self-escalation:** Non-Super Admins cannot assign roles to themselves or manage roles with rank ≥ their own.
- **Protected root role:** `super_admin` cannot be deleted, renamed, or stripped of permissions directly.
- **Last Super Admin floor:** Advisory-locked DB trigger prevents revoking or deleting the last active viable `super_admin`.
