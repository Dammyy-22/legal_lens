# LegalLens — CI/CD, Deployment & Repository Hygiene Report

**Category Covered:** **AG** (CI/CD Pipeline) + OCR Gateway Container/Runtime + Repo Hygiene  
**Assessment Date:** 2026-12-21  

---

## 1. Category Summary

| Area | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **AG. CI/CD Pipeline** | **FAIL** | **2.0** | Strong baseline CI checks (web lint/audit/build, Deno check, 14 Node suites, Python tests, Gitleaks, PG16 SQL suite), **but** zero automated CD/deployment gate (`LL-CRIT-03`), unpinned Actions/Docker tags, missing `permissions:`, PG16 vs hosted PG17 mismatch, skips `pii-redaction.test.mjs`, zero SAST/DAST/container/Python/ingestion audits (`LL-HIGH-18`) |

---

## 2. Detailed Findings (15-Field Format)

### `LL-CRIT-03` — Zero Automated CD Gate & Severely Outdated Deployment/Staging Runbooks
1. **Finding ID:** `LL-CRIT-03`
2. **Category:** AG (CI/CD) / AH (Staging) / P (Env Vars)
3. **Test name:** Safe deployment pipeline & runbook completeness
4. **Severity:** **CRITICAL**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Deployment automation & operational runbooks
7. **Affected file or endpoint:** `.github/workflows/ci.yml`, `docs/operations/deployment-checklist.md:50-53,119-124`, `docs/operations/staging-setup.md:7-15`, `README.md:80-85`
8. **Description:** There is zero CD workflow for Vercel, Supabase migrations, Edge Functions, or OCR gateway — failing/unreviewed code can deploy manually or via un-gated Vercel Git integration. Furthermore, the runbooks are dangerously incomplete:
   - `deployment-checklist.md:50-53` lists only **5 of 10** SQL migrations (omitting `user_consent_migration.sql`, `audit_hardening_migration.sql`, `ai_provider_hardening_migration.sql`, `audit_hardening_v2_migration.sql`, `platform_expansion_migration.sql`).
   - `staging-setup.md:7-12` lists only **6 of 10** SQL migrations.
   - `deployment-checklist.md:119-124`, `staging-setup.md:15`, and `README.md:80-85` deploy only **6 of 8** Edge Functions (omitting `analyze-document` and `run-agent`).
   - **`ALLOWED_ORIGINS`** is completely omitted from both runbooks (causing fail-open wildcard `*` CORS `LL-HIGH-10`).
9. **Technical evidence:** Direct inspection of `.github/workflows/` (only `ci.yml`) and the three docs above.
10. **Reproduction steps:** Follow `deployment-checklist.md` verbatim on a fresh Supabase project.
11. **Expected behavior:** Automated CI-gated staging → manual-approval production CD deploying all versioned migrations, all 8 Edge Functions, and required secrets (`ALLOWED_ORIGINS`).
12. **Actual behavior:** Manual ad-hoc deployments using stale checklists missing all 3 security hardening migrations, `platform_expansion_migration.sql`, 2 Edge Functions, and CORS restrictions.
13. **Security or business impact:** Deploying via runbooks produces an insecure, broken environment missing RLS hardening, consent gates, AI budgets, CORS restrictions, and 2 active Edge Functions.
14. **Recommended remediation:** Consolidate SQL into timestamped `supabase/migrations/`; create GitHub Actions CD workflows gated on all CI jobs + Environment approvals (staging auto, production manual approval); update all runbooks and `README.md` to match the full 10-migration / 8-function / env-var inventory.
15. **Verification criteria:** Clean staging deploy runs entirely from CD workflow with zero manual SQL pasting, all 8 functions live, and `ALLOWED_ORIGINS` enforced.

### `LL-HIGH-18` — Supply-Chain, CI Security Gaps & Insecure OCR Gateway Container/Server
1. **Finding ID:** `LL-HIGH-18`
2. **Category:** O (Infra) / Q (Dependencies) / AG (CI/CD)
3. **Test name:** CI hardening, dependency lockfiles, container security & OCR server resilience
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `.github/workflows/ci.yml`, `supabase/functions/`, `services/unlimited-ocr-gateway/`, `apps/web/package-lock.json`
7. **Affected file or endpoint:** `.github/workflows/ci.yml:12-108`, `services/unlimited-ocr-gateway/Dockerfile:1-12`, `gateway.py:24-28,257-362`, `requirements.txt:1`
8. **Description:** Multiple CI/supply-chain/runtime weaknesses compound:
   - **CI Action/Image Pinning:** All GitHub Actions (`@v4`, `@v2`, `@v5`) and `pgvector/pgvector:pg16` use mutable tags; workflow lacks `permissions: { contents: read }`, `concurrency:`, and `timeout-minutes`.
   - **Postgres Version Mismatch:** CI uses **`pg16`**, while linked hosted Supabase runs **`pg17.11.0.003`** (`supabase/.temp/postgres-version`).
   - **Missing Scanners & Audits:** Zero SAST (CodeQL/Semgrep), zero DAST, zero `pip-audit`, zero `docker build`/Trivy scan, zero `scripts/ingestion` build/audit in CI; `npm audit --omit=dev` misses dev-only `cross-spawn@7.0.6` (Critical Windows command injection) while runtime transitive `semver@7.8.5` (Moderate ReDoS via `sharp`) is currently flagged.
   - **Unpinned Lockfiles:** Deno Edge Functions have no `deno.json`/`deno.lock` (`npm:@supabase/supabase-js@2`, legacy `pdf-parse@1.1.1`); Python `requirements.txt` uses mutable `PyMuPDF>=1.28,<2` without hashes.
   - **OCR Container & Server:** `Dockerfile` runs as **root (UID 0)**, mutable `python:3.12-slim`, no `HEALTHCHECK`, no `.dockerignore`. `gateway.py` uses stdlib **`ThreadingHTTPServer`** (unbounded threads -> Slowloris DoS; holds 1 of 4 semaphore slots during body read & before `?pages=` validation; **1200s** worst-case runtime vs caller **300s** abort; **p95 spiked to 528ms at 25 concurrent `/health` requests** in our live probe).
9. **Technical evidence:** Direct inspection of files listed above + live `npm audit --json` + live OCR `/health` benchmark.
10. **Reproduction steps:** Inspect `ci.yml`, `Dockerfile`, `gateway.py`, and run `npm --prefix apps\web audit --json`.
11. **Expected behavior:** SHA-pinned CI Actions, least-privilege `permissions:`, PG17 matching prod, CodeQL/Trivy/`pip-audit`/full `npm audit`, `deno.lock`, hash-pinned Python deps, non-root hardened container on Gunicorn/Uvicorn.
12. **Actual behavior:** Mutable CI tags, PG16/PG17 drift, missing security scans, unpinned Deno/Python deps, root container running stdlib `ThreadingHTTPServer`.
13. **Security or business impact:** Supply-chain compromise risk, root container escape via malicious PDFs in `libmupdf`, trivial Slowloris/semaphore DoS, and undetected CI/prod divergences.
14. **Recommended remediation:** Pin Actions/Docker digests, add `permissions: { contents: read }`, upgrade CI Postgres to `pg17`, add `deno.json`/`deno.lock`, hash-pin Python deps, add CodeQL/Trivy/`pip-audit`, switch `Dockerfile` to non-root `USER 10001:10001` + `HEALTHCHECK`, and replace `ThreadingHTTPServer` with Gunicorn/Uvicorn + total request deadline `<= 270s`.
15. **Verification criteria:** CI runs green on PG17 with CodeQL/Trivy/`pip-audit` & `deno --frozen`; `docker run` executes as non-root UID `10001`; `npm audit` reports 0 Critical/High runtime vulnerabilities.

### `LL-LOW-09` — Repository Clutter, Committed OCR Artifacts & Dependabot Coverage Gaps
- **Finding ID:** `LL-LOW-09` | **Category:** AG / Hygiene | **Severity:** LOW | **Confidence:** CONFIRMED
- **Evidence:** Root `legalens-admin-and-ingestion-fix.patch` (25 KB), `legalens-retire-fastapi.patch` (639 KB), `stage-1-docs/` (16 files, 520 KB incl. 3 `.zip` + `.patch`), `LegalLens_Claude_Code_Starter_Kit/` (8 files), `scripts/ingestion/normalized-corpus/` (**297 tracked files, 34.34 MB**), empty skeleton dirs (`infrastructure/*`, `packages/*`, `services/*`, `tests/*`, `database/migrations/`), stale `.pyc` in `tests/unit/__pycache__/`, `.github/dependabot.yml` missing `docker` & Deno ecosystems.
- **Remediation:** Remove stray `.patch`/`.zip`/starter-kit/empty-dir clutter; move large OCR PNGs out of git; extend Dependabot to `docker` and track Deno deps via `deno.json`.
