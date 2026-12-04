# LegalLens — Remediation Roadmap

**Updated:** 2026-12-04

---

## Completed in Code & Tests (Ready for Staging Deployment)

| Phase | Issue ID(s) | Status | What Was Delivered |
|---|---|---|---|
| **Phase 0** | `PROV-SEC-01`, `SEC-09` | **Code Done / Key Rotation Pending** | Restored `apps/web/.env.example`, removed `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` from `.env.local` (`TRACKED_SECRET_MATCH_FOUND:False`). |
| **P0 Blockers** | `SEC-01`, `SEC-02`, `RAG-01`, `SEC-03`, `SEC-04`, `FUN-01`, `FUN-02`, `RAG-02` | **Fixed in Code & SQL** | Exact storage path CHECK + `service_role` upload registration; bounded `match_document_chunks` with `status='current'`; Postgres atomic rate limits; read-only `messages` for users + `service_role` writes in `/ask`; PKCE reset via `/auth/callback`; fail-closed `finalizeGroundedAnswer`. |
| **P1 Second-Pass Security & AI** | `DB-SEC-01`, `CONS-01`, `AI-BUDGET-01`, `AI-TRIAGE-01`, `AI-PRIV-01`, `RAG-HYB-01`, `ARC-01`, `AI-01`, `TST-01` | **Fixed (Unit/CI)** | Non-admin corpus RLS restricted to `verified = true AND status = 'current'`; `auth.uid()` guard on `search_verified_document_chunks`; stale local consent clearing; budget gate on `process-user-document`; precision-refined high-risk triage (`TP=2, TN=48, FP=0, FN=0`); PII-aware `classifyQuestionDataClass` + `resolveModelRoute`; parallel RRF hybrid retrieval; `66/66` Node tests + `50/50` offline eval + `9/9` Python OCR tests. |
| **P2 Reliability, CORS, Ingestion & Legal UX** | `CORS-01`, `ING-01`, `OCR-01`, `LEG-01`, `DB-01`, `DB-02`, `SEC-06`, `SEC-07`, `SEC-08`, `AI-02`, `AI-03`, `AI-04`, `RAG-03`, `RAG-04`, `FUN-03`, `FUN-04`, `OPS-02` *(CI)* | **Fixed** | Exact-origin `cors.mjs`; ingestion `dist/chunking.mjs` build fix; OCR gateway concurrency semaphore + socket timeout + 2 MiB upstream read cap; `Police-Act-2020.pdf` Rights link + `Nigeria-Lagos` filter + citation headings; `latency_ms` & `estimated_cost_usd` usage telemetry; 10 indexes + HNSW vector migration; 400-char overlap + batched ingestion + `FCCPA-2018.pdf` alias. |
| **P3 Cleanup / Perf** | `UX-01`, `SEC-10`, `FUN-05`, `PERF-01`, `DEP-01`, `ARC-02` *(stale claim)* | **Fixed** | Zero ESLint warnings (`0/0`), `<Suspense>` login wrapper, `router.push` registration redirect; server-derived `verified_by`/`verified_at` DB trigger; stale `processing_started_at` claim recovery; uncookied public route skip in `proxy.ts` + React `cache()` `getServerUser`. |

---

## Remaining Actions Required Before Public Production Launch

| Priority | Action | Owner / Prerequisite |
|---|---|---|
| **P0 (External)** | Rotate `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, and Supabase `service_role` keys; configure OpenRouter key credit cap (`limit`) + fund paid tier; verify Groq Console ZDR opt-in before setting `GROQ_ZDR_CONFIRMED=true`. | Project Owner / Ops |
| **P0 (Database)** | Run [audit_hardening_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/audit_hardening_migration.sql), [ai_provider_hardening_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/ai_provider_hardening_migration.sql), and [audit_hardening_v2_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/audit_hardening_v2_migration.sql) in order in staging & production Supabase. | DevOps / DB Admin |
| **P0 (Edge Deploy)** | Set Supabase Edge secrets (`OPENROUTER_API_KEY`, `GROQ_API_KEY`, `ALLOWED_ORIGINS`, optional `OPENROUTER_FALLBACK_MODEL`) and deploy all 6 Edge Functions + re-ingest `FCCPA-2018.pdf` with overlap & `embedding_model`. | DevOps |
| **P1 (Eval & E2E)** | Execute [NIGERIAN_LEGAL_EVAL_DATASET.json](file:///c:/Users/hp/Documents/legal_lens/docs/ai/NIGERIAN_LEGAL_EVAL_DATASET.json) (50 cases) against live staging models with legal expert review + run `scripts/validation/supabase-e2e-smoke.mjs` & Playwright E2E suite. | QA / Legal Reviewer |
| **P1 (Ops & Sec)** | Enable minimum 10–12 char password policy + breached-password checks in Supabase Auth dashboard; integrate Sentry/APM + alerting (`OPS-01`); front OCR gateway with Uvicorn/Gunicorn + malware scanning (`SEC-05`). | DevOps / Security |
| **P2 (Architecture / Corpus)** | Ingest priority missing Nigerian statutes (NDPA 2023, ACJA 2015, CAMA 2020, Lagos Tenancy Law, Evidence Act 2011) via Admin verification flow (`RAG-03`); move document OCR to async background worker (`ARC-02`). | Legal Ops / Backend |
