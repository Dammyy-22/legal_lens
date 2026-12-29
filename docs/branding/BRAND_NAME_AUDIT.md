# LegaLens Global Brand Name Audit

**Date:** 2026-12-29  
**Official Product Name:** **`LegaLens`** (exact capitalization; capital `L`, lowercase `ega`, capital `L`, lowercase `ens`).  
**Prohibited User-Facing Variants:** `LegalLens`, `Legallens`, `LEGALLENS`, `Legal Lens`, `Lega Lens`, `Legalens`.

---

## 1. Audit Scope & Method
A repository-wide case-insensitive scan was executed across `apps/`, `supabase/`, `database/`, `scripts/`, `services/`, `docs/legal/`, `docs/super-admin/`, `docs/company-blueprint/`, `docs/product-brief/`, `README.md`, and `SECURITY.md`, excluding generated artifacts (`node_modules`, `.next`, `.git`, binary images/fonts).

Historical point-in-time audit/testing logs (`docs/audit/`, `docs/testing/`) were intentionally excluded from retroactive rewriting to preserve historical evidentiary accuracy.

---

## 2. Summary of Findings (Pre-Change)

| Surface | Files with Old Brand Variants | Examples Found | Action |
|---|---:|---|---|
| Web metadata & PWA | 2 | `apps/web/app/layout.tsx` (`LegalLens AI`), missing `manifest.ts` | Updated to `LegaLens`; created `apps/web/app/manifest.ts` |
| Public & legal pages | 3 | `app/page.tsx`, `app/privacy/page.tsx`, `app/terms/page.tsx` | Updated to `LegaLens` |
| Shared UI components | 3 | `BrandLogo.tsx` (`LegalLens AI`), `AuthShell.tsx`, `MarginaliaRail.tsx` | Updated to `LegaLens` |
| Dashboard pages | 9 | `DashboardOverview.tsx`, `ask`, `agents`, `cases`, `compliance`, `rights`, `search`, `settings` | Updated user-facing copy & headings to `LegaLens` |
| Super Admin Console | 8 | `admin/layout.tsx`, `AdminShell.tsx`, `dashboard`, `ai-agents`, `legal-knowledge`, `subscriptions`, `transactions` | Updated to `LegaLens` |
| API / Client errors | 3 | `api/edge/[fn]/route.ts`, `lib/api-client.ts`, `lib/legal-triage.ts` | Updated to `LegaLens` |
| Tailwind comment | 1 | `apps/web/tailwind.config.ts` | Updated comment to `LegaLens` |
| Supabase Edge Functions | 12 | `_shared/openrouter.ts`, `_shared/integrations/registry.mjs`, `ask/*`, `draft-document/*`, `analyze-document`, `ask-user-document`, `run-agent/*`, `admin/*` | Updated prompts, headers, & comments; kept dual-brand prompt-leakage regexes |
| Database migration | 3 | `schema.sql`, `platform_expansion_migration.sql`, `super_admin_rbac_migration.sql` (`platform_name` seed) | Updated comments & `platform_name` seed default to `"LegaLens"` |
| Scripts & Services | 3 | `scripts/eval/run-offline-eval.mjs`, `scripts/ingestion/openrouter-embeddings.{ts,js}` | Updated headers/logs to `LegaLens` |
| Active Docs & Legal | 9 | `README.md`, `SECURITY.md`, `docs/legal/*.md`, `docs/super-admin/*.md` | Updated to `LegaLens` |
| PDF Sources (Blueprint & Product Brief) | 6 | `docs/company-blueprint/source/*`, `docs/product-brief/source/*`, `RESEARCH_REFERENCES.md`, `UNRESOLVED_FOUNDER_ITEMS.md` | Updated prose & rebuilt both PDFs |

---

## 3. Protected Technical Identifiers (Intentionally Preserved)

Renaming these identifiers would break existing sessions, integrations, assets, deployment configs, or compatibility checks:

| Identifier / Pattern | Location(s) | Reason Preserved |
|---|---|---|
| `name: "legalens-web"` | `apps/web/package.json`, `apps/web/package-lock.json` | npm package identifier |
| `name: "legalens-ingestion"` | `scripts/ingestion/package.json` | npm package identifier |
| `service: 'legalens-web'` | `apps/web/app/api/health/route.ts` | Health-check service identifier |
| `/brand/legalens-lockup.png` | `apps/web/components/BrandLogo.tsx`, `apps/web/public/brand/` | Static logo asset path |
| `https://legallens.ng`, `https://app.legallens.ng` | `layout.tsx`, `robots.ts`, `sitemap.ts`, `cors.test.mjs` | Canonical production domain URLs |
| `https://legallens.invalid` | `apps/web/lib/safe-redirect.ts` | Internal URL parser origin guard |
| `legalens_consent_${purpose}_${version}` | `apps/web/lib/consent.ts` | Existing user `localStorage` consent keys |
| `legalens:session:last-activity:${id}` | `apps/web/lib/session-idle.ts` | Existing user `localStorage` idle timeout key |
| `legallens:sidebar-collapsed` | `apps/web/components/DashboardShell.tsx` | Existing user `localStorage` UI preference key |
| `legallens:intake_handoff` | `apps/web/lib/legal-triage.ts` | Cross-route handoff `sessionStorage` key |
| `legallens:admin-sidebar-collapsed` | `apps/web/components/admin/AdminShell.tsx` | New admin sidebar collapse preference key |
| `'legallens:super_admin_floor'` | `database/super_admin_rbac_migration.sql` | PostgreSQL advisory transaction lock key |
| `legallens-*.md` / `.json` / `.csv` | Download attributes in `dashboard/*`, `admin/users/page.tsx` | Lowercase safe export filenames |
| `legalens-unlimited-ocr-gateway` | `services/unlimited-ocr-gateway/README.md` | Docker image/container name |
| `/(?:LegaLens\|LegalLens)/i` | `supabase/functions/ask/logic.mjs`, `draft-document/logic.mjs` | Dual-brand prompt-leakage detection safety net |
| CI Postgres DB name `legalens` | `.github/` workflow | CI database service name |
| `docs/audit/*`, `docs/testing/*` | Historical reports | Preserved for audit-trail integrity |
