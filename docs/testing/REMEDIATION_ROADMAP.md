# LegalLens — Prioritized Remediation Roadmap

**Assessment Date:** 2026-12-21  
**Target State:** Move LegalLens from **`NOT READY`** (`1.95 / 5.00`) to **`READY FOR CONTROLLED BETA`**, then **`READY FOR PRODUCTION`**.  
**Note:** No remediations were applied during this read-only assessment. Explicit authorization is required before making code, schema, dependency, or deployment changes.

---

## Phase 0 — Immediate Critical Blockers & External Actions (Days 1–3)

| Priority | Action | Finding(s) | Dependencies | Verification Criteria |
|---|---|---|---|---|
| **P0** | Rotate all previously exposed keys (`SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`), set hard credit cap on OpenRouter key, verify Groq ZDR opt-in before enabling `GROQ_ZDR_CONFIRMED=true` | `LL-MED-21` | Owner dashboard access | Old keys revoked; OpenRouter `limit` non-null; zero secrets in repo |
| **P0** | Fix `enforce_user_document_quota()` `SECURITY DEFINER` role check (`coalesce(auth.jwt()->>'role', current_setting('role', true)) <> 'service_role'`) | `LL-CRIT-01` | None | `security_hardening_test.sql` & `platform_expansion_test.sql` pass on PG17; staging upload works |
| **P0** | Fix `<source>` PII redaction bypass — separate `<public_statute>` vs `<private_document>`, always redact Class B docs & escape untrusted `<`/`>` in all prompts, fix `SOURCE_BLOCK_RE` backtracking | `LL-CRIT-02` | None | Updated `pii-redaction.test.mjs` asserts NIN/BVN/NUBAN/card/phone/email redacted in private doc chunks |
| **P0** | Fail closed in `cors.mjs` when `ALLOWED_ORIGINS` is unset; set `ALLOWED_ORIGINS` in Supabase Edge secrets; update deployment/staging runbooks & `README.md` to list all 10 migrations & all 8 Edge Functions | `LL-CRIT-03`, `LL-HIGH-10` | Staging project created | Disallowed origin receives no ACAO header; clean runbook deploys all 10 SQL + 8 EFs |

---

## Phase 1 — High-Severity Security, Database, AI & Legal Gaps (Days 4–14)

| Priority | Action | Finding(s) | Dependencies | Verification Criteria |
|---|---|---|---|---|
| **P1** | Revoke `EXECUTE` on `record_ai_usage()` & `consume_rate_limit()` from `authenticated` (`service_role` only); switch `check_ai_token_budget` to `bigint`; fail closed in `checkDailyTokenBudget()`; add `IS NULL` guards to all 7 RPCs | `LL-HIGH-01`, `LL-HIGH-02`, `LL-HIGH-03` | P0 migrations | Ordinary JWT gets `42501` on both RPCs; `null` limits raise `22023`; `>3B` sum no overflow |
| **P1** | Fix `document_analyses` FK (`ON DELETE SET NULL (compared_document_id)`), `consultation_requests` composite FK + status transition RLS, and `legal_professionals` admin grant/RPC + audit trigger | `LL-HIGH-04`, `LL-HIGH-05`, `LL-HIGH-06` | P1 DB migration | Deleting compared doc succeeds; two-user foreign `matter_id` rejected; admin CRUD works |
| **P1** | Drop global `idx_user_document_chunks_embedding_hnsw` (use exact scan on `(document_id, owner_id)`), add `hnsw.iterative_scan` on `document_chunks`, fix `search_verified_document_chunks` slash crash, add missing FK/filter indexes & `search_vector` column | `LL-HIGH-07`, `LL-MED-13`, `LL-MED-15` | P1 DB migration | `EXPLAIN ANALYZE` on 50 docs returns 100% recall <5ms; `"35/36"` query succeeds |
| **P1** | Fix DOCX streaming decompression (`fflate.Unzip`), `pdfParse` running char cap + timeout, 8-byte PNG & pixel-dimension check on Vision OCR, timeout alignment | `LL-HIGH-09` | None | Crafted 10 MB zip bomb with spoofed `1024` header aborts at `3.6 MB` |
| **P1** | Wire real `validateDraftOutput` into `run-agent`, screen `structured_inputs`/`compliance_profile.sector`, escape `original_filename`/`<user_question>`, expand guard window ≥8,000 chars & fail closed, refuse uncited `document_intelligence`/`contract_review`, fix `safe.citedChunkIds` | `LL-HIGH-08` | `LL-CRIT-02` | Injection past char 5,600 caught; fake guard fails on leaked prompt; zero-citation returns refusal |
| **P1** | Meter & cap high-risk titling (use deterministic title), implement atomic token reservation RPC, check `remainingTokens` against doc estimate, pass `effectiveDataClass` at `ask:344`, redact `q` for Laws.Africa, move Gemini key to header | `LL-HIGH-11` | `LL-HIGH-01` | High-risk path makes 0 LLM calls; concurrent requests cannot exceed daily budget |
| **P1** | Implement TOTP MFA enrollment/challenge in Settings/Login and enforce `aal2` on `/dashboard/admin` & admin RLS | `LL-HIGH-12` | None | `aal1` admin JWT blocked from `/dashboard/admin` and `legal_source_versions` update |
| **P1** | Build `delete-account` Edge Function (Storage purge + `auth.admin.deleteUser` + reauth) & DSAR JSON export in Settings | `LL-HIGH-13` | `LL-HIGH-04` | Synthetic user deletion leaves 0 DB rows & 0 Storage objects under `${user.id}/` |
| **P1** | Draft & lawyer-review Privacy Policy (`/privacy`, NDPA 2023) and Terms of Service (`/terms`); link from footer, signup (with acceptance capture), Settings, and `ConsentSettings` | `LL-HIGH-14` | Nigerian legal counsel | `/privacy` & `/terms` return `200`; signup records Terms version & timestamp |
| **P1** | Fix `Permissions-Policy: microphone=(self)` on `/dashboard/ask`; migrate CSP to per-request nonce without `'unsafe-inline' 'unsafe-eval'`; add `Secure` cookie flag & server-side password policy in `config.toml` + hosted Auth | `LL-HIGH-15`, `LL-MED-01`, `LL-MED-02`, `LL-MED-03` | None | Voice dictation prompts mic; nonce CSP active; `Set-Cookie` has `Secure; SameSite=Lax`; password change revokes other sessions |

---

## Phase 2 — CI/CD, Observability, OCR Hardening, A11y & SEO (Weeks 3–4)

| Priority | Action | Finding(s) | Verification Criteria |
|---|---|---|---|
| **P2** | Consolidate SQL into `supabase/migrations/`, build automated staging→prod CD workflow, pin Action SHAs + `permissions: { contents: read }`, upgrade CI to `pg17`, glob all `*.test.mjs` (incl. `pii-redaction`), add `deno.json`/`deno.lock`, hash-pin Python deps, add CodeQL/Trivy/`pip-audit`, upgrade `semver>=7.8.6` & `cross-spawn>=7.1.1` | `LL-CRIT-03`, `LL-HIGH-18`, `LL-LOW-05`, `LL-LOW-10` | Clean CI green on PG17; CD deploys staging automatically; prod requires manual approval |
| **P2** | Integrate Sentry/OpenTelemetry + `/api/health` + `error.tsx`/`global-error.tsx` + uptime probes + PagerDuty/Slack alerts + tested PITR/DR runbook (target **RTO ≤ 4h, RPO ≤ 15m**) + rollback scripts | `LL-HIGH-17`, `LL-LOW-07` | Synthetic alert fires; staging restore completes within RTO/RPO |
| **P2** | Harden OCR Gateway (`USER 10001:10001`, pinned digest, `HEALTHCHECK`, Gunicorn/Uvicorn, validate `?pages=` before semaphore, deadline ≤270s, disable redirects/proxies) | `LL-HIGH-18`, `LL-MED-21` | Non-root container; 25 concurrent `/health` p95 <50ms; Slowloris mitigated |
| **P2** | Fix WCAG 2.2 AA defects (skip link, `<header>`/`<footer>` outside `<main>`, drawer focus trap + `inert`, visible focus rings, 19+ labels, auth `autoComplete`/`aria-invalid`, darken `brass-600` to `#785D16`, `>=24px` targets, reduced-motion carousel, ARIA tabpanels) | `LL-HIGH-16`, `LL-MED-20` | `axe-core` 0 serious/critical issues + manual keyboard pass |
| **P2** | Add `robots.ts`, `sitemap.ts`, `noindex` on `/auth/*` & `/dashboard/*`, canonical/OG/Twitter/unique titles, `not-found.tsx`, `Cache-Control: private, no-store` on private routes, remove SSR GET mutation | `LL-MED-18`, `LL-MED-19` | Live header & SEO probe confirms 200 on `/robots.txt`/`/sitemap.xml`, `noindex` on private routes |
| **P2** | Fix `legal?mode=case_law` RPC pagination, restrict `mode=integrations` to admin, harden `readBoundedJson` against non-object JSON, move rate limit before DB lookup, sanitize `link_href`, remove `consent.ts` localStorage fallback, tighten statutory citation verification, align UI prefs/notifications/drafting forms | `LL-MED-04` to `LL-MED-10`, `LL-MED-17` | Regression unit + Playwright E2E tests pass for all active journeys |
| **P2** | Add Playwright E2E + two-user Account A/B isolation tests + live 50-case LLM staging eval + 50-user staging load test (k6) + corpus expansion (clean Constitution, `Police-Act-2020-PLAC.pdf`, NDPA 2023, ACJA, CAMA, Evidence Act, case law) | `AD`, `AE`, `AF`, `AI-C`, `LL-MED-16` | All 10 E2E journeys green desktop & mobile; staging p95 meets SLO; legal expert reviews eval |

---

## Phase 3 — Cleanup & Optimization (Post-Beta)

| Priority | Action | Finding(s) | Verification Criteria |
|---|---|---|---|
| **P3** | Remove 13 dead components, 5 unused/duplicate brand images, uninstall `three`, `@react-three/fiber`, `@types/three`, `@heroicons/react`, `motion`; enable AVIF; self-host editorial images & drop Fontshare | `LL-HIGH-19`, `LL-LOW-08` | Smaller JS/asset footprint; zero unused deps |
| **P3** | `git rm` `supabase/.temp/*`, corrupted `scripts/ingestionc*` filename, `.patch`/`.zip`/starter-kit clutter, large OCR PNGs; extend Dependabot to `docker`; fix `LL-LOW-01`..`LL-LOW-04`, `LL-LOW-06` | `LL-MED-21`, `LL-LOW-01`..`04`, `06`, `09` | Clean repo tree; zero Windows path errors |
