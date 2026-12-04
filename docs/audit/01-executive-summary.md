# LegalLens — Executive Summary

**Updated:** 2026-12-04  
**Repository:** `https://github.com/Dammyy-22/legal_lens` (Branch: `release/batches-1-2`)  
**Phase Status:** Full engineering audit, second-pass remediation, full platform feature expansion (10 workspaces/modules, 10 specialized AI legal agents, 16 document templates, image OCR, Laws.Africa v3 & Gemini ZDR adapters, 14 RLS-protected expansion tables), and comprehensive local verification completed. Remote Supabase migration execution, Edge Function deployment, API key rotation, and live staging AI benchmarking remain external operational steps.

---

## 1. Condition Before vs. After Remediation

### Baseline Condition (Initial Audit)
LegalLens had strong core design intent (RLS on application tables, ZDR headers on OpenRouter, human corpus verification) **but was unsafe for external users** due to:
- Live API keys sitting in `apps/web/.env.example` / `.env.local` (`PROV-SEC-01`, `SEC-09`).
- Silent persistence failure on 100% of `/ask` AI citations (`FUN-01`) and user-mutable `messages` RLS (`SEC-04`).
- Broken `@supabase/ssr` PKCE password recovery (`FUN-02`).
- Direct `user_documents` INSERT & `storage_path.startsWith` traversal risk (`SEC-01`).
- Unbounded `match_document_chunks` RPC ignoring `v.status = 'current'` (`SEC-02`, `RAG-01`).
- Volatile/missing rate limits and zero AI token/cost telemetry (`SEC-03`, `AI-04`).
- Full-corpus in-memory downloads hitting PostgREST's 1,000-row cap (`ARC-01`).
- Uncited `/ask` answers (`RAG-02`), single-turn prompts (`AI-01`), single-host Azure OpenRouter SPOF (`AI-02`), unbatched document embeddings (`AI-03`), zero-overlap ingestion chunking (`RAG-03`), and missing CSP/CORS (`SEC-06`).

### Second-Pass Findings Discovered & Remediated (2026-12-04)
Deep-dive verification surfaced and resolved 11 additional real defects:
- **`DB-SEC-01` (P1):** Non-admin `SELECT` RLS on `legal_source_versions`, `legal_sections`, and `document_chunks` checked only `verified = true` without `status = 'current'`, and `search_verified_document_chunks` lacked an `auth.uid() is null` check. Fixed in [audit_hardening_v2_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/audit_hardening_v2_migration.sql) and asserted in [security_hardening_test.sql](file:///c:/Users/hp/Documents/legal_lens/database/tests/security_hardening_test.sql).
- **`CONS-01` (P1):** `hasCurrentConsent('legal_qa')` fell back to `localStorage` even when the server explicitly returned `false` (after withdrawal), keeping the Ask checkbox pre-checked. Fixed in [consent.ts](file:///c:/Users/hp/Documents/legal_lens/apps/web/lib/consent.ts) and added missing mount-time consent hydration to [drafting/page.tsx](file:///c:/Users/hp/Documents/legal_lens/apps/web/app/dashboard/drafting/page.tsx).
- **`AI-BUDGET-01` (P1):** `process-user-document` did not check `checkDailyTokenBudget` before embedding up to 300 chunks, and omitted `embedding_model` on chunk inserts. Fixed in [process-user-document/index.ts](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/process-user-document/index.ts) alongside stale-processing recovery (`processing_started_at`).
- **`AI-TRIAGE-01` (P1):** `detectHighRiskSituation` triggered false positives on general educational queries containing `"under arrest"`, `"in detention"`, or `"domestic violence"`, while missing `"threatening to hurt me"` (`NG-EVAL-046`). Refined in [ask/logic.mjs](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/ask/logic.mjs); verified `TP=2, TN=48, FP=0, FN=0` across all 50 eval cases.
- **`AI-PRIV-01` (P1):** `/ask` tagged all requests as `DATA_CLASSES.A_PUBLIC` even when users pasted emails, phone numbers, or NIN/BVN IDs, and `draft-document` lacked prompt-guard screening and output prompt-leakage validation. Added `classifyQuestionDataClass`, `resolveModelRoute`, `estimateAiCostUsd`, and `validateDraftOutput` across [policy.mjs](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/_shared/ai/policy.mjs), [providers.ts](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/_shared/ai/providers.ts), [ask/index.ts](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/ask/index.ts), and [draft-document/index.ts](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/draft-document/index.ts).
- **`RAG-HYB-01` (P1):** `/ask` ran lexical search only when vector search returned 0 rows. Upgraded to parallel vector + lexical retrieval fused with Reciprocal Rank Fusion (`mergeHybridChunks`) + explicit section/chapter boost, plus persisted `conversations.title` / `updated_at`.
- **`LEG-01` (P2):** Rights Explorer (`arrest`) linked to repealed `P19.pdf` instead of `Police-Act-2020.pdf`, and rendered `local-corpus://` as clickable anchors; Search lacked the `Nigeria-Lagos` filter option; Ask omitted `section_heading` on citations. All fixed.
- **`CORS-01` (P2):** `cors.mjs` echoed `allowedOrigins[0]` for disallowed origins instead of omitting `Access-Control-Allow-Origin`. Fixed and unit-tested in [cors.test.mjs](file:///c:/Users/hp/Documents/legal_lens/supabase/functions/_shared/cors.test.mjs).
- **`ING-01` (P2):** `scripts/ingestion/package.json` `"build"` omitted `chunking.mjs` when copying into `dist/`, breaking `npm run ingest:corpus` at runtime. Fixed and verified.
- **`OCR-01` (P2):** `services/unlimited-ocr-gateway/gateway.py` lacked bounded concurrency, socket timeouts, and upstream vLLM payload size caps. Fixed (`MAX_CONCURRENT_REQUESTS = 4`, `30s` socket timeout, `2 MiB` vLLM cap) and verified (`9/9` tests).
- **`UX-01` (P3):** Cleared all 7 ESLint warnings in `apps/web` (`0` errors, `0` warnings) and wrapped `login/page.tsx` `useSearchParams()` in `<Suspense>`.

---

## 2. Production Readiness Verdict

**Verdict: STAGING-READY FOR INTERNAL/BETA VALIDATION — PENDING EXTERNAL OPERATIONS BEFORE PUBLIC LAUNCH.**

Remaining external prerequisites before general availability:
1. Rotate `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, and Supabase `service_role` keys in their dashboards, fund OpenRouter with a hard spend cap, and confirm Groq Console ZDR opt-in before setting `GROQ_ZDR_CONFIRMED=true`.
2. Apply [audit_hardening_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/audit_hardening_migration.sql), [ai_provider_hardening_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/ai_provider_hardening_migration.sql), and [audit_hardening_v2_migration.sql](file:///c:/Users/hp/Documents/legal_lens/database/audit_hardening_v2_migration.sql) to Supabase and deploy all 6 updated Edge Functions with `ALLOWED_ORIGINS`.
3. Run the 50-case eval benchmark (`NIGERIAN_LEGAL_EVAL_DATASET.json`) against live staging models + Playwright E2E suite, wire external APM/Sentry alerting (`OPS-01`), and complete legal review + corpus expansion (NDPA 2023, ACJA 2015, CAMA 2020, Tenancy, Evidence).

---

## 3. Verification Summary (Latest Run — 2026-12-04)

| Check | Result | Scope |
|---|---|---|
| Tracked Secret Scan (`git grep`) | **PASS (`0` matches)** | Verified `0` API keys (`sk-or-v1-`, `gsk_`, `AIzaSy`) in tracked source files |
| Node Unit & Security Tests (`node --test`) | **76 / 76 PASS (`15` suites)** | Covers consent parity (`consent.test.mjs`), ZDR policy + Gemini gating (`policy.test.mjs`), CORS (`cors.test.mjs`), rate limits, prompt-injection/leakage (`security.test.mjs`), integration registry (`registry.test.mjs`), ingestion chunking/splitting, `ask`, `ask-user-document`, `process-user-document`, `draft-document` (16 templates), `analyze-document` (6 modes), and `run-agent` (10 agents + citation matrix + compliance scoring) |
| Offline Deterministic Eval (`node scripts/eval/run-offline-eval.mjs`) | **50 / 50 PASS** | 12 topics, normalization `50/50`, high-risk triage `TP=2 TN=48 FP=0 FN=0`, RRF + statutory citation guards |
| Python OCR Gateway Tests (`test_gateway`) | **10 / 10 PASS** | Ran in `0.987s`, including PDF concurrency 503 cap, 2 MiB response cap, and `/v1/ocr/image` PNG magic-byte/MIME validation |
| Ingestion Build (`npm --prefix scripts/ingestion run build`) | **PASS** | `tsc` + `dist/chunking.mjs` and `dist/constitution-structure.mjs` verified |
| TypeScript (`tsc --noEmit`) | **PASS (`0` errors)** | `apps/web` |
| ESLint (`npm --prefix apps/web run lint`) | **PASS (`0` errors, `0` warnings)** | All routes and components under `apps/web` |
| Next.js Production Build (`npx next build --webpack`) | **PASS (`25/25` routes)** | Verified full production compilation including `/dashboard/agents`, `/dashboard/compliance`, and `/dashboard/notifications` |
| Deno Type-Check / Remote Postgres / Live Paid LLM Eval | **NOT TESTED locally** | `deno` and `psql` not installed locally (guarded in `.github/workflows/ci.yml`); live LLM & remote DB checks require staging credentials |
