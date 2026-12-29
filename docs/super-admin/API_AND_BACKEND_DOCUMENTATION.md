# API and Backend Documentation

## Endpoint

- **Proxy Route:** `POST /api/edge/admin` (same-origin Next.js proxy)
- **Upstream:** `POST <SUPABASE_URL>/functions/v1/admin`
- **Auth:** `Authorization: Bearer <user_access_token>` (validated via `auth.getUser()`)
- **Rate Limit:** `120` requests / `60` seconds per user (`admin` action)
- **Request Body:** `{ "action": "<action_name>", "params": { ... } }` (max 64 KB)
- **Response Headers:** `Content-Type: application/json`, `Cache-Control: private, no-store, max-age=0`

## Complete Action Catalogue

| Action | Required Permission | MFA-Gated | Purpose |
|---|---|---|---|
| `me` | Any authenticated user | No | Returns active roles, permissions, AAL, MFA requirement, legacy flag |
| `dashboard.overview` | `dashboard.read` | No | Live platform, AI (30d), corpus, governance, and provider summary |
| `users.list` / `users.detail` | `users.read` | No | Paginated search/filter & metadata-only profile view |
| `users.note.add` | `users.update` | No | Append internal staff note on a user |
| `users.suspend` / `users.reactivate` | `users.suspend` | Yes | Ban/unban account via Auth Admin API with audit reason |
| `users.delete` | `users.delete` | Yes | Storage purge + delete user (blocks Super Admin without dual approval) |
| `users.export` | `users.export` | Yes | Formula-safe CSV export of user metadata |
| `roles.list` / `permissions.list` | `roles.read` | No | Role catalogue, counts, and permission definitions |
| `roles.create` | `roles.manage` | Yes | Create custom non-protected role below actor rank |
| `roles.update` | `permissions.manage` | Yes | Update non-protected role permissions (subset check) |
| `roles.assign` / `roles.revoke` | `roles.manage` | Yes | Assign/revoke roles (blocks self-assign & last Super Admin removal) |
| `ai.providers.list` / `ai.usage` | `ai.read` | No | Non-secret provider metadata, secret booleans & 30d usage |
| `ai.providers.update` | `ai.configure` | Yes | Update priority, models, quotas, rate limits |
| `ai.providers.toggle` | `ai.disable` | Yes | Enable/disable provider |
| `ai.agents.list` / `ai.agents.runs` | `agents.read` | No | 10 agents & recent execution telemetry |
| `ai.agents.update` | `agents.manage` | Yes | Enable/disable agent and tune caps |
| `legal.sources.list` / `legal.versions.sections` / `legal.professionals.list` | `legal_content.read` | No | Read corpus versions, sections & directory |
| `legal.versions.verify` | `legal_content.publish` | Yes | Publish verified legal source version |
| `legal.versions.reject` | `legal_content.update` | No | Reject unverified version with notes |
| `legal.professionals.update` | `legal_content.update` | No | Verify/toggle legal directory entry |
| `documents.overview` | `documents.read` | No | Metadata-only queue & storage summary |
| `documents.inspect` | `documents.inspect` | Yes | Audited private chunk read (10+ char reason required) |
| `billing.status` | `billing.read` | No | Returns `{ implemented: false }` honestly |
| `analytics.overview` | `analytics.read` | No | 30-day feature, language, agent, MIME breakdowns |
| `security.events.list` / `security.events.update` | `security.read` / `security.manage` | No | Filter and triage security events |
| `audit.list` | `audit_logs.read` | No | Search immutable administrative audit ledger |
| `support.list` / `support.create` / `support.update` / `support.message` | `support.read` / `support.manage` | No | Manage support ticket queue |
| `notifications.broadcast` / `notifications.recent` | `notifications.send` | Yes | Explicit-confirm in-app announcements |
| `settings.list` / `settings.history` / `flags.list` | `platform_settings.read` | No | View non-secret config, flags & history |
| `settings.update` / `flags.update` | `platform_settings.manage` | Yes | Update validated config & feature flags |
| `integrations.status` / `health.overview` | `system_health.read` | No | Real DB/storage probes & env booleans |
| `privacy.list` / `privacy.create` / `privacy.update` / `privacy.consents.summary` | `privacy_requests.manage` | No | NDPA 2023 DSAR queue & consent counts |
| `approvals.list` / `approvals.create` / `approvals.decide` | `approvals.manage` | Yes (decide) | Dual-control approval workflow |
| `backups.list` / `backups.record` | `backups.read` / `backups.manage` | Yes (record) | Backup verification & drill log |
