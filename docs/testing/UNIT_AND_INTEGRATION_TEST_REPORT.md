# LegalLens — Unit & Integration Test Report

**Categories Covered:** **AC** (Unit Testing), **AD** (Integration Testing)  
**Assessment Date:** 2026-12-21  

---

## 1. Category Summary

| Category | Status | Score (0–5) | Evidence |
|---|---|---:|---|
| **AC. Unit Testing** | **PARTIAL** | **3.0** | **84 / 84** Node tests (`15` suites), **50 / 50** offline deterministic eval, **10 / 10** Python OCR tests PASS locally. **Gaps:** `0` unit tests for `apps/web`, `ci.yml` omits `pii-redaction.test.mjs`, `consent.test.mjs` omits `analyze-document`/`run-agent`, existing tests miss critical bugs (`LL-CRIT-02`, `LL-HIGH-08`, `LL-HIGH-09`, `LL-MED-04`) |
| **AD. Integration Testing** | **BLOCKED** | **1.0** | Live DB/Edge/AI integration **BLOCKED** (`psql`, `deno`, Docker daemon, and staging creds unavailable). Static verification uncovered **deterministic integration failures**: `LL-CRIT-01` (upload trigger `42501`), `LL-HIGH-04` (`document_analyses` delete `23502`), `LL-HIGH-06` (`legal_professionals` `42501`), `LL-MED-12` (missing stub grants) |

---

## 2. Executed Local Automated Test Results

| Suite | Command / Runner | Result | Duration | Notes |
|---|---|---|---:|---|
| **Node Unit & Security Tests** | `node --test` (15 `.test.mjs` files under `supabase/functions` + `scripts/ingestion`) | **84 / 84 PASS** | `1.50s` | Includes `pii-redaction.test.mjs` (which `ci.yml` silently omits!) |
| **Offline Deterministic Eval** | `node scripts/eval/run-offline-eval.mjs` | **50 / 50 PASS** | `<1s` | 12 topics, normalization `50/50`, triage `TP=2 TN=48 FP=0 FN=0`; **JS-only** — tests zero DB/vector/LLM grounding |
| **Python OCR Gateway Tests** | `.venv\Scripts\python.exe -m unittest discover -s services/unlimited-ocr-gateway -p "test_*.py" -v` (with `NO_PROXY=127.0.0.1,localhost`) | **10 / 10 PASS** | `1.83s` | System Python lacks `pymupdf`; default sandbox proxy caused `400` instead of `503` on loopback test until `NO_PROXY` set |
| **Web TypeScript Check** | `npx --prefix apps\web tsc --noEmit -p apps\web\tsconfig.json` | **PASS (`0` errors)** | — | `apps/web` |
| **Web ESLint** | `npm --prefix apps\web run lint` | **PASS (`0` errors, `0` warnings)** | — | Note `eslint.config.mjs:13-14` downgrades two React hook rules to `warn` |
| **Ingestion Build** | `npm --prefix scripts\ingestion run build` | **PASS** | — | Produces `dist/*.js` + copies `chunking.mjs` & `constitution-structure.mjs` |
| **Next.js Production Build** | `npm --prefix apps\web run build` | **PASS (`26/26` routes)** | `94s` | Warns about `turbopack.root` (`LL-LOW-10`) |

---

## 3. Critical Untested Areas & Test Blind Spots

1. **Zero frontend unit/component tests (`apps/web`)**: `tests/{unit,integration,e2e,security,evaluation}/` contain zero active test files (only a stale `.pyc` in `tests/unit/__pycache__/`). No Jest, Vitest, or React Testing Library setup exists.
2. **Existing tests encode buggy behavior or skip critical paths**:
   - `pii-redaction.test.mjs:53-61` explicitly asserts that `<source>` blocks are NOT redacted — locking in `LL-CRIT-02`!
   - `.github/workflows/ci.yml:61-77` hardcodes 14 test paths, **omitting `pii-redaction.test.mjs`**.
   - `consent.test.mjs:55-62` checks only 5 of 7 AI Edge Functions, omitting `analyze-document` and `run-agent` (`LL-LOW-05`).
   - `validateDocxArchiveSize` tests only honest ZIP headers, missing spoofed `uncompressedSize` bombs (`LL-HIGH-09`).
   - `run-agent` tests never catch the fake `draft_leakage_guard` step (`LL-HIGH-08`).
3. **Database & Integration Tests (Cannot Pass Unmodified)**:
   - `database/tests/security_hardening_test.sql:51` and `platform_expansion_test.sql:32` run `INSERT INTO user_documents` as `service_role`, which deterministically fails with `42501` due to `LL-CRIT-01`.
   - `security_hardening_test.sql:91-94,108` assume Supabase default `authenticated` grants absent from `database/ci/supabase_stub.sql` (`LL-MED-12`).
   - `scripts/validation/supabase-e2e-smoke.mjs:8-11` exits `0` when env vars are unset (false-green risk, `LL-LOW-10`).
   - `scripts/validation/admin-review-flow.mjs` mutates live pending corpus rows via `service_role` with zero environment guard (`LL-MED-11`).

### `LL-LOW-05` — Consent Test Suite Gap & Append-Only Event Bloat
- **Finding ID:** `LL-LOW-05` | **Category:** AC (Unit Testing) / R (Database) | **Severity:** LOW | **Confidence:** CONFIRMED
- **Files:** `supabase/functions/_shared/consent.test.mjs:55-62`, `database/user_consent_migration.sql:42-77`.
- **Evidence:** Test asserts `checkConsent()` on only 5 functions (missing `analyze-document` and `run-agent`); `grant_consent()` / `withdraw_consent()` insert duplicate events on repeated identical calls.
- **Remediation:** Add `analyze-document` & `run-agent` (and every `AGENT_REGISTRY` entry) to `consent.test.mjs`; skip DB insert when latest `seq` already matches `(action, policy_version)`.

### `LL-LOW-10` — False-Green Smoke Script Exit & `turbopack.root` Build Warning
- **Finding ID:** `LL-LOW-10` | **Category:** AD (Integration) / AG (CI) | **Severity:** LOW | **Confidence:** CONFIRMED
- **Files:** `scripts/validation/supabase-e2e-smoke.mjs:8-11`, `apps/web/next.config.js`.
- **Evidence:** Smoke script calls `process.exit(0)` when env vars are missing; `next build` emits warning about ignored `package-lock.json` outside repo root.
- **Remediation:** Exit non-zero on missing smoke-test env vars; set `turbopack.root` explicitly in `next.config.js`.
