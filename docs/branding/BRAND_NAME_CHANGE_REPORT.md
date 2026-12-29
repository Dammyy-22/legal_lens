# LegaLens Global Brand Name Change Report

**Date:** 2026-12-29  
**Official Brand Name Applied:** **`LegaLens`**

---

## 1. Changes Executed

### Web Application (`apps/web/`)
- **Metadata & Manifest:**
  - `apps/web/app/layout.tsx`: Updated `title.default`, `title.template`, `openGraph.siteName`, `openGraph.title`, and `twitter.title` to `LegaLens`.
  - `apps/web/app/manifest.ts`: Created Next.js Web App Manifest with `name: 'LegaLens'`, `short_name: 'LegaLens'`, `background_color: '#F8F7F4'`, `theme_color: '#14261E'`, and existing `/icon.png` + `/apple-icon.png` icons.
- **Public & Legal Pages:**
  - `apps/web/app/page.tsx`: Standardized landing copy (3 replacements).
  - `apps/web/app/privacy/page.tsx`: Standardized metadata, header `aria-label`, and body copy (4 replacements).
  - `apps/web/app/terms/page.tsx`: Standardized metadata, header `aria-label`, and all 6 body occurrences to `LegaLens` (including lines 43, 70, 83 caught by post-edit automated scan).
- **Shared Components:**
  - `apps/web/components/BrandLogo.tsx`: Updated `aria-label="LegaLens home"` and `alt="LegaLens"` while preserving `/brand/legalens-lockup.png`.
  - `apps/web/components/AuthShell.tsx`: Updated disclaimer copy to `LegaLens`.
  - `apps/web/components/MarginaliaRail.tsx`: Updated comment to `LegaLens`.
- **Dashboard Routes (`apps/web/app/dashboard/`):**
  - Updated `DashboardOverview.tsx`, `agents/page.tsx`, `ask/page.tsx` (3), `cases/page.tsx` (3), `compliance/page.tsx`, `rights/page.tsx`, `search/page.tsx` (2), `settings/page.tsx` (3).
- **Super Admin Console (`apps/web/app/admin/` & `components/admin/`):**
  - Updated `admin/layout.tsx`, `AdminShell.tsx` (top bar & access-denied card), `dashboard/page.tsx`, `ai-agents/page.tsx`, `legal-knowledge/page.tsx`, `subscriptions/page.tsx`, `transactions/page.tsx`.
- **API Proxy, Helpers & Config:**
  - `apps/web/app/api/edge/[fn]/route.ts` (timeout & unreachable error strings).
  - `apps/web/lib/api-client.ts`, `apps/web/lib/legal-triage.ts` (prose only; storage key preserved), `apps/web/tailwind.config.ts` (comment).

### Supabase Edge Functions (`supabase/functions/`)
- `_shared/openrouter.ts`: `'X-OpenRouter-Title': 'LegaLens'` (3 occurrences).
- `_shared/integrations/registry.mjs`: `'LegaLens Unlimited-OCR Gateway'`.
- `ask/index.ts` (3), `ask/logic.mjs` (regex widened to `(?:LegaLens|LegalLens)`), `ask/logic.test.mjs`.
- `draft-document/index.ts`, `draft-document/logic.mjs` (regex widened to `(?:LegaLens|LegalLens)`), `draft-document/logic.test.mjs`.
- `analyze-document/index.ts`, `ask-user-document/index.ts`.
- `run-agent/index.ts` (6 including NDPA fallback line 627 caught by post-edit scan), `run-agent/logic.mjs`.
- `admin/logic.mjs`, `admin/logic.test.mjs`.

### Database Migrations (`database/`)
- `database/super_admin_rbac_migration.sql`: Updated header comment and `platform_name` default seed (`'"LegaLens"'::jsonb`). Preserved advisory lock key `'legallens:super_admin_floor'`.
- `database/platform_expansion_migration.sql` & `database/schema.sql`: Updated header comments.

### Scripts (`scripts/`)
- `scripts/eval/run-offline-eval.mjs`: Updated console banner.
- `scripts/ingestion/openrouter-embeddings.ts` & `dist/openrouter-embeddings.js`: Updated `'X-OpenRouter-Title': 'LegaLens'`.

### Documentation & PDF Publications
- `README.md` (3), `SECURITY.md` (1), `docs/legal/privacy-policy.md` (5), `docs/legal/terms-of-service.md` (6).
- `docs/super-admin/`: `DATABASE_CHANGES.md` (1), `DEPLOYMENT_AND_SETUP_GUIDE.md` (1), `INITIAL_PLATFORM_AUDIT.md` (3), `SUPER_ADMIN_ARCHITECTURE.md` (2).
- **Company Blueprint PDF:** Updated `source/blueprint.html` (73), `source/LegalLens_Company_Blueprint.md` (6), `RESEARCH_REFERENCES.md` (3), `UNRESOLVED_FOUNDER_ITEMS.md` (3); rebuilt `docs/company-blueprint/LegalLens_Company_Blueprint_Investor_and_Partnership_Profile.pdf` (exit `0`, **24 pages**, `1,275.3 KB`).
- **Product Brief PDF:** Updated `source/product-brief.html` (74), `source/Legalens_Product_Brief.md` (17); rebuilt `docs/product-brief/Legalens_Product_Brief.pdf` (exit `0`, **14 pages**, `2,430.9 KB`).

*(PDF output filenames and HTML/image asset paths were preserved so existing links remain valid.)*

---

## 2. Post-Change Automated Scan Results
An automated regex scan across `apps/web/` and `supabase/functions/` confirmed **zero unintended user-facing occurrences** of `LegalLens`, `Legallens`, `LEGALLENS`, `Legalens`, `Legal Lens`, or `Lega Lens` after fixing the 4 remaining lines (`terms/page.tsx:43,70,83` and `run-agent/index.ts:627`). Every remaining match belongs to the protected technical identifiers documented in `BRAND_NAME_AUDIT.md`.

---

## 3. Known Remaining Limitations
- `services/unlimited-ocr-gateway/gateway.py` line 282 retains `server_version = "LegalLensOCR/1.0"` (HTTP Server header token; non-user-facing).
- Existing raster lockup image `/brand/legalens-lockup.png` and pre-captured product screenshots embedded inside `Legalens_Product_Brief.pdf` display the artwork/UI captured prior to this rebrand. Refreshing authenticated screenshots requires a live signed-in staging session.
- Existing deployed Supabase database rows (if `super_admin_rbac_migration.sql` was previously applied) must be updated manually via `UPDATE public.platform_settings SET value = '"LegaLens"'::jsonb WHERE key = 'platform_name';` or through `/admin/platform-settings`.
