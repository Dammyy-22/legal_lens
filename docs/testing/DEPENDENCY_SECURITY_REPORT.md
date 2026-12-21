# LegalLens — Dependency & Supply Chain Security Report

**Category Covered:** **Q** (Dependency Scanning)  
**Assessment Date:** 2026-12-21  
**Policy Note:** No packages were upgraded or modified during this assessment.

---

## 1. Category Summary

| Ecosystem | Package Count | Advisory Scan Status | Findings |
|---|---:|---|---|
| **Web (`apps/web`)** | 487 (58 prod, 392 dev) | **COMPLETED** (`npm audit --json`) | **3 advisories**: 1 CRITICAL (dev-only), 1 MODERATE (runtime transitive), 1 LOW (dev-only) |
| **Ingestion (`scripts/ingestion`)** | 82 (52 prod, 31 dev) | **COMPLETED** (`npm audit --json`) | **0 advisories** *(uses unmaintained `pdf-parse@1.1.4` & older `@supabase/supabase-js`)* |
| **Python OCR (`services/unlimited-ocr-gateway`)** | 1 (`pymupdf 1.28.2`) | **BLOCKED** (`pip-audit` not installed) | Unpinned range `PyMuPDF>=1.28,<2`, no hash lockfile |
| **Deno Edge Functions (`supabase/functions`)** | 3 external `npm:` imports | **NOT TESTED** (no `deno.lock`/scanner) | Floating `npm:@supabase/supabase-js@2` + unmaintained `npm:pdf-parse@1.1.1` + `npm:fflate@0.8.2` |

**Overall Category Q Status:** **PARTIAL** | **Score:** **2.5 / 5** (`LL-HIGH-18` + `LL-HIGH-19`)

---

## 2. Live `npm audit` Findings (`apps/web`)

| Package | Installed Version | Vulnerability / Advisory | Severity | Fixed Version | Dependency Path & Dev/Prod | Exploitability in LegalLens | Recommended Action |
|---|---|---|---|---|---|---|---|
| `cross-spawn` | `7.0.6` | Windows command/argument injection (`GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh`, `GHSA-w3gc-668g-rf8f`; CWE-78/CWE-88) | **CRITICAL** | `>=7.1.1` | `dev: true` only (`eslint@9.39.5` -> `cross-spawn@7.0.6`) | **LOW in runtime prod** (not bundled in Next.js server/client runtime); relevant on Windows developer/CI machines running ESLint | Upgrade `eslint` / lockfile override to `cross-spawn >= 7.1.1`; audit `devDependencies` in CI too (current `npm audit --omit=dev` misses it) |
| `semver` | `7.8.5` | ReDoS in range parsing (`GHSA-rfgr-cjwv-66j6`; CWE-400/CWE-770) | **MODERATE** | `>=7.8.6` | **`dev: false` runtime transitive** (`next@16.4.6` -> `sharp@0.35.5` -> `semver@7.8.5`), plus `6.3.1`/`6.3.2` dev-only | **LOW–POTENTIAL** (unlikely user-controlled semver input at runtime, but resides in production dependency tree) | Update `semver` to `>=7.8.6` (and dev `6.x` to `>=6.3.2`) via lockfile refresh / `next` upgrade |
| `minimatch` | `11.0.9` | Prototype key cache-key weighting bypass (`GHSA-3924-r96c-gp9w`; CWE-1321) | **LOW** | Fix available | `dev: true` only (`@typescript-eslint/typescript-estree@8.73.0`) | **NONE in runtime prod** (build/lint dev tool only) | Upgrade `@typescript-eslint/*` during routine maintenance |

*(Note: `npm audit --omit=dev --audit-level=moderate` in `.github/workflows/ci.yml:24` will **fail** on `semver@7.8.5` in the next CI run if run against the current registry.)*

---

## 3. Supply-Chain & Maintenance Risks (Non-Advisory)

### Key Installed Versions (Verified From Lockfiles & `.venv`)
- `apps/web/package-lock.json`: `next@16.4.6`, `react@19.2.4`, `react-dom@19.2.4`, `@supabase/supabase-js@2.112.4`, `@supabase/ssr@0.12.5`, `three@0.187.0` (**dead**), `motion@14.14.0` (**nearly unused**), `@heroicons/react` (**dead duplicate**), `@types/three` (**misplaced in `dependencies`**).
- `scripts/ingestion/package-lock.json`: `pdf-parse@1.1.4` (**unmaintained legacy pdf.js**), `openai@4.104.0`, `@supabase/supabase-js@2.115.0`, `node-fetch@2.7.0`, `esbuild@0.28.2`.
- `supabase/functions/`: **Zero `deno.json` / `deno.lock`!** Imports floating `npm:@supabase/supabase-js@2` (all 8 functions), `npm:pdf-parse@1.1.1` (2018-era `pdf.js v1.10.100`), and `npm:fflate@0.8.2`.
- `services/unlimited-ocr-gateway/`: `requirements.txt` contains `PyMuPDF>=1.28,<2` (no exact pin, no SHA-256 hashes); `.venv` currently has `pymupdf 1.28.2`. `scripts/ingestion/ocr-police-act-plac.py` uses `fitz` + Windows `tesseract.exe` with zero `requirements.txt`.
- **Dependabot (`.github/dependabot.yml`):** Covers `npm` (`/apps/web`, `/scripts/ingestion`), `pip` (`/services/unlimited-ocr-gateway`), and `github-actions` (`/`), **missing `docker` and Deno Edge Functions**.

### `LL-HIGH-19` — Heavy Dead Dependencies & 13 Unused Component Files
1. **Finding ID:** `LL-HIGH-19`
2. **Category:** AR (Code Optimization) / Q (Dependencies)
3. **Test name:** Unused runtime dependency & dead asset audit
4. **Severity:** **HIGH** (maintenance, attack surface, and bundle/build overhead)
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `apps/web/package.json`, `apps/web/components/`, `apps/web/public/brand/`
7. **Affected file or endpoint:** `apps/web/package.json:15-25`, 13 unused component files, 5 unused/duplicate brand images
8. **Description:** `three`, `@react-three/fiber`, misplaced `@types/three` (in `dependencies`), and `@heroicons/react` are completely unused in any active route. `motion` is used in only 1 trivial auth transition (`app/auth/template.tsx:3`). Five files in `public/brand/` (~494 KB, including byte-duplicate `legalens-ai.png`/`legalens-original.png`) are unused.
9. **Technical evidence:** Zero imports of `KnowledgeGraph`, `Input`, `Toast`, `Button`, `Navbar`, `QuickNavigation`, `MarginaliaRail`, `LoadingSpinner`, `CountUp`, `Reveal`, `LegalFactIllustration`, `components/index.ts`.
10. **Reproduction steps:** Search `apps/web/app/` for imports of `three`, `@heroicons/react`, and each component listed above.
11. **Expected behavior:** Only actively used runtime dependencies and assets shipped; `@types/*` strictly in `devDependencies`.
12. **Actual behavior:** Heavy unused 3D/animation/icon libraries bloat install size, attack surface, and audit burden.
13. **Security or business impact:** Larger supply-chain attack surface and slower installs/builds.
14. **Recommended remediation:** Remove the 13 dead components, 5 unused brand assets, and uninstall `three`, `@react-three/fiber`, `@types/three`, `@heroicons/react`, and `motion` (replace `auth/template.tsx` with CSS animation).
15. **Verification criteria:** `npm run build`, `tsc --noEmit`, and `eslint` pass cleanly with reduced `package-lock.json` count and smaller assets.

*(Full supply-chain & CI findings `LL-HIGH-18` documented in [CI_CD_AND_DEPLOYMENT_REPORT.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/CI_CD_AND_DEPLOYMENT_REPORT.md).)*
