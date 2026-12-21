# LegalLens — API Security Report

**Categories Covered:** **L** (API Security & Complete Endpoint Inventory), **M** (CORS Configuration), **N** (Rate Limiting)  
**Assessment Date:** 2026-12-21  
**Note:** No `/api/*` Next.js Route Handlers or `'use server'` Server Actions exist. The entire runtime API surface consists of **8 Supabase Edge Functions**, **1 Next.js OAuth callback**, and **1 internal Python OCR Gateway**.

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **L. API Security** | **PARTIAL** | **2.5** | All 8 Edge Functions verify Bearer JWT via `getUser()` and bound JSON streams; flaws include `LL-CRIT-01`, `LL-CRIT-02`, `LL-HIGH-01`, `LL-HIGH-08`, `LL-MED-05`, `LL-MED-06`, `LL-MED-07` |
| **M. CORS Configuration** | **FAIL** | **2.0** | `cors.mjs` echoes allowed origins cleanly when configured, **but fails open to `Access-Control-Allow-Origin: *`** when `ALLOWED_ORIGINS` is unset (`LL-HIGH-10`, confirmed via live PoC) and checklists omit it |
| **N. Rate Limiting** | **PARTIAL** | **2.0** | Postgres `consume_rate_limit` exists across all 8 Edge Functions, **but** RPC is exposed to `authenticated` for flooding (`LL-HIGH-02`), `ask` runs DB lookup before rate limit (`LL-MED-08`), memory fallback lacks LRU cap & hides drift |

---

## 2. Complete API Endpoint Inventory (Category L)

| Method | Route / Function | Purpose | Auth Check | Authz / Ownership Check | Input Validation & Size Cap | Rate Limiting | Consent Check | Token Budget | Test Result / Findings |
|---|---|---|---|---|---|---|---|---|---|
| `POST` | `/functions/v1/ask` (`supabase/functions/ask/index.ts`) | Nigerian legal Q&A (hybrid RAG + OpenRouter/Groq Class-A fallback) | Bearer + `getUser()` (L95–115) | `conversations` `.eq('user_id', user.id)` + RLS (L132–137); `service_role` writes `messages`/`citations` | `readBoundedJson(12_000)`, UUID `conversation_id`, `question` 3–2000 chars. **Gap:** `null` crashes 500 | `enforceRateLimit` 20/60s (`ask`) — runs **after** DB lookup (L132 vs L162) | `legal_qa` fail-closed (L117) | `checkDailyTokenBudget` (L207) — fails open, **skipped on high-risk path** | **FAIL** (`LL-HIGH-01`, `LL-HIGH-08`, `LL-HIGH-10`, `LL-HIGH-11`, `LL-MED-04`, `LL-MED-06`, `LL-MED-08`) |
| `POST` | `/functions/v1/ask-user-document` (`ask-user-document/index.ts`) | RAG Q&A over a private user document | Bearer + `getUser()` (L56–69) | `user_documents` `.eq('owner_id', user.id)` + RPC `owner_id = auth.uid()` | `readBoundedJson(12_000)`, UUID `document_id`, `question` 3–2000 chars. **Gap:** `null` crashes | 20/60s (`document_ask`) + memory fallback | `private_document_processing` (L71) | `checkDailyTokenBudget` (L90) — fails open + TOCTOU | **FAIL** (`LL-CRIT-02` PII bypass, `LL-HIGH-01`, `LL-HIGH-10`, `LL-MED-06`) |
| `POST` | `/functions/v1/analyze-document` (`analyze-document/index.ts`) | Structured analysis (6 modes) of 1–2 private docs | Bearer + `getUser()` (L42–56) | `user_documents` & `user_document_chunks` `.eq('owner_id', user.id)` | `readBoundedJson(8_000)`, UUIDs, `Object.hasOwn(ANALYSIS_TYPES)`. **Gap:** `null` crashes | 15/60s (`analyze_document`) — falls to memory if v3 migration missing | `private_document_processing` (L58) | `checkDailyTokenBudget` (L77) — fails open; `recordAiUsage` silently drops errors if v3 missing | **FAIL** (`LL-CRIT-02`, `LL-HIGH-08`, `LL-HIGH-10`, `LL-MED-06`) |
| `POST` | `/functions/v1/create-user-document-upload` (`create-user-document-upload/index.ts`) | Reserves `user_documents` row & returns signed Storage upload URL | Bearer + `getUser()` (L34–43) | Server path `${user.id}/${docId}.${ext}` + `service_role` insert | `readBoundedJson(4_000)`, 5 MIME allowlist, 1–15 MiB. **Gap:** `safeFilename` allows `<>"'`; `null` crashes | 10/60s (`document_upload`) | `private_document_processing` (L45) | N/A | **FAIL — BROKEN (`LL-CRIT-01`)**, `LL-HIGH-08`, `LL-HIGH-10`, `LL-MED-06` |
| `POST` | `/functions/v1/process-user-document` (`process-user-document/index.ts`) | Extracts text (PDF/DOCX/TXT/OCR), chunks, embeds, indexes | Bearer + `getUser()` (L74–84) | `.eq('owner_id', user.id)` + exact `storage_path` check (L184–193) | `readBoundedJson(10_000)`, exact byte size, magic bytes, 200p PDF, 10p OCR, 300 chunks, 900k chars | 10/60s (`document_process`) | `private_document_processing` (L86) | Single call can consume **~225k tokens** (>2.5x daily limit) | **FAIL** (`LL-HIGH-09` DOCX bomb, `LL-HIGH-10`, `LL-HIGH-11`, `LL-MED-06`) |
| `POST` | `/functions/v1/draft-document` (`draft-document/index.ts`) | Generates legal drafts (16 templates) | Bearer + `getUser()` (L46–56) | Saves with `owner_id: user.id` under RLS | `readBoundedJson(20_000)`, `Object.hasOwn(DRAFT_TEMPLATES)`, `recipient` ≤160, `facts` 20–8000 | 8/60s (`draft`) | `drafting_assistance` (L58) | Fails open + TOCTOU | **FAIL** (`LL-HIGH-08` guard cutoff, `LL-HIGH-10`, `LL-MED-06`, `LL-MED-17`) |
| `GET` | `/functions/v1/legal` (`legal/index.ts`) | Corpus search (`search`, `constitution`, `case_law`, `amendments`), `integrations`, Laws.Africa | Bearer + `getUser()` (L43–58) | Verified+current corpus only. **Gap:** `mode=integrations` lacks admin role check | `q` 2–500, allowlisted filters, `limit` 1–50. **Gap:** `offset` uncapped; `case_law` allows empty `q` | 60/60s (`search`) | **NONE** (even with `include_external=true`) | N/A | **FAIL** (`LL-HIGH-10`, `LL-HIGH-11`, `LL-MED-05`, `LL-MED-07`) |
| `POST` | `/functions/v1/run-agent` (`run-agent/index.ts`) | Multi-step AI agent orchestrator (10 agent types) | Bearer + `getUser()` (L70–84) | `.eq('owner_id', user.id)` across docs/matters; `service_role` writes `agent_runs` | `readBoundedJson(20_000)`, `Object.hasOwn(AGENT_REGISTRY)`. **Gaps:** no cap on drafting facts; `sector` unvalidated | 10/60s (`run_agent`) — falls to memory if v3 missing | Dynamic per `agent.consentKey` (L105–107) | Fails open + TOCTOU; up to 6 LLM calls/run | **FAIL** (`LL-CRIT-02`, `LL-HIGH-08` fake guard, `LL-HIGH-10`, `LL-MED-04`, `LL-MED-06`) |
| `GET` | `/auth/callback` (`apps/web/app/auth/callback/route.ts`) | Supabase OAuth PKCE code exchange | Exchanges `code` | `safeLocalRedirectPath(next)` | Validates `next` path | None | N/A | N/A | **PARTIAL** (live open-redirect probe **PASS**; origin derivation `LL-LOW-03`) |
| `GET` | OCR Gateway `/health` (`services/unlimited-ocr-gateway/gateway.py`) | Liveness check | None | N/A | N/A | None | N/A | N/A | **PASS** (live `200`, `194.8 rps` at `c=25`; process-only, does not check vLLM) |
| `POST` | OCR Gateway `/v1/ocr/pdf`, `/v1/ocr/image` (`gateway.py`) | Rasterize PDF/image & call vLLM | `hmac.compare_digest` Bearer (`≥32` chars) | Service-to-service key | 15 MiB, magic bytes, 200p, 10p OCR, 30M px, 2 MiB vLLM cap | 4-slot semaphore (`503`) | N/A | N/A | **PARTIAL** (live auth/415/400/413 probes **PASS**; Slowloris/root/timeout `LL-HIGH-18`) |

*(Note: `supabase/config.toml` has no `[functions.*]` blocks, relying on Supabase's default `verify_jwt = true` gateway setting plus in-function `getUser()`.)*

---

## 3. Detailed Findings (15-Field Format)

### `LL-HIGH-10` — Fail-Open Wildcard CORS (`Access-Control-Allow-Origin: *`)
1. **Finding ID:** `LL-HIGH-10`
2. **Category:** M (CORS Configuration)
3. **Test name:** Edge Function cross-origin policy when `ALLOWED_ORIGINS` is unset
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Shared CORS helper across all 8 Edge Functions
7. **Affected file or endpoint:** `supabase/functions/_shared/cors.mjs:1-30`
8. **Description:** If `ALLOWED_ORIGINS` is unset or empty, `buildCorsHeaders()` returns `Access-Control-Allow-Origin: *`. Worse, `ALLOWED_ORIGINS` is omitted from `docs/operations/deployment-checklist.md` §1/§3 and `docs/operations/staging-setup.md`, making wildcard CORS the likely production state.
9. **Technical evidence:** Live Node PoC calling `buildCorsHeaders` with `Origin: https://evil.example` and unset `ALLOWED_ORIGINS` returned:
   `{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"}`
10. **Reproduction steps:** Run `buildCorsHeaders(new Request('https://evil.example', { headers: { origin: 'https://evil.example' } }), 'POST, OPTIONS')` with `ALLOWED_ORIGINS` unset.
11. **Expected behavior:** Unknown origins receive no `Access-Control-Allow-Origin` header (fail closed in production).
12. **Actual behavior:** Returns wildcard `*` allowing any website to read responses when paired with a bearer token.
13. **Security or business impact:** Enables cross-origin data reads and API probing from arbitrary malicious origins if a token leaks.
14. **Recommended remediation:** Fail closed (omit `Access-Control-Allow-Origin`) when `ALLOWED_ORIGINS` is unset unless an explicit local dev flag is enabled; add `ALLOWED_ORIGINS` to all deployment checklists and CI/deploy verification.
15. **Verification criteria:** Unset `ALLOWED_ORIGINS` omits ACAO header on disallowed origins; deployed staging returns exact configured origin only.

### `LL-MED-05` — Full-Corpus Memory-Dump Amplification in `legal?mode=case_law` & Unbounded `offset`
1. **Finding ID:** `LL-MED-05`
2. **Category:** L (API Security / Availability)
3. **Test name:** Query amplification & pagination offset bounds on `/functions/v1/legal`
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `legal` Edge Function
7. **Affected file or endpoint:** `supabase/functions/legal/index.ts:129-161,211-212,296-341`, `apps/web/lib/api-client.ts:247-261`
8. **Description:** Calling `GET /functions/v1/legal?mode=case_law` with empty `q` (the default frontend request) skips SQL RPC filtering and calls `loadVerifiedCorpus()`, downloading up to **1,000 versions + 1,000 sources + 5,000 sections + 10,000 full-text `document_chunks`** into Deno RAM per request. Also `mode=search` parses `offset` with no upper cap (integer overflow -> 502 or huge sort).
9. **Technical evidence:** Direct inspection of `legal/index.ts:133-148,211-212`.
10. **Reproduction steps:** Request `GET /functions/v1/legal?mode=case_law&limit=20` or `GET /functions/v1/legal?mode=search&q=police&offset=99999999999`.
11. **Expected behavior:** Paginated SQL RPC filtered by `document_type = 'case_law'`; `offset` bounded (`<= 1000`).
12. **Actual behavior:** Up to 600,000 rows/minute transferred at 60 req/min per user; unbounded `offset`.
13. **Security or business impact:** Authenticated denial-of-service exhausting Edge Function memory and Postgres read IOPS.
14. **Recommended remediation:** Replace `loadVerifiedCorpus` with a paginated SQL RPC supporting `p_query IS NULL`; cap `0 <= offset <= 1000` in both Edge Function and SQL.
15. **Verification criteria:** `mode=case_law` executes a single bounded SQL query; `offset=5000` returns `400`.

### `LL-MED-07` — Unprivileged Backend Topology Enumeration via `GET /functions/v1/legal?mode=integrations`
1. **Finding ID:** `LL-MED-07`
2. **Category:** L (API Security) / F (RBAC)
3. **Test name:** Role restriction on integration status endpoint
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `legal` Edge Function & integration registry
7. **Affected file or endpoint:** `supabase/functions/legal/index.ts:80-84`, `supabase/functions/_shared/integrations/registry.mjs:4-97`, `apps/web/app/dashboard/search/page.tsx:171-175`
8. **Description:** Any authenticated user can query `mode=integrations` to learn whether `openrouter`, `groq`, `gemini`, `unlimited_ocr`, and `laws_africa` are configured and their ZDR policies. The frontend only reads `statuses.laws_africa`.
9. **Technical evidence:** Direct inspection of `legal/index.ts:80-84` (zero `app_metadata.role` check).
10. **Reproduction steps:** Call `GET /functions/v1/legal?mode=integrations` with an ordinary user JWT.
11. **Expected behavior:** Ordinary users receive only `{ laws_africa: { configured } }`; full status restricted to admins.
12. **Actual behavior:** Full provider topology exposed (no secret values leaked).
13. **Security or business impact:** Reconnaissance aid helping attackers target fallback providers (e.g., Vision OCR if `unlimited_ocr` is absent).
14. **Recommended remediation:** Restrict full integration metadata to `app_metadata.role === 'admin'`; return only `laws_africa.configured` boolean to regular users.
15. **Verification criteria:** Ordinary user receives only `laws_africa.configured`; admin receives full status.

### `LL-MED-08` — Pre-Rate-Limit DB Probing, Silent Memory Fallback & Unbounded Map
1. **Finding ID:** `LL-MED-08`
2. **Category:** N (Rate Limiting)
3. **Test name:** Rate-limit ordering and fallback resilience
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `ask` Edge Function & shared rate limiter
7. **Affected file or endpoint:** `supabase/functions/ask/index.ts:128-180`, `supabase/functions/_shared/rate-limit.mjs:5-80`, `supabase/functions/ask/logic.mjs:308-361`
8. **Description:** `ask/index.ts` executes `readBoundedJson` and the `conversations` DB lookup (L132) **before** `enforceRateLimit` (L162). On RPC errors (including missing v3 migration for `analyze_document`/`run_agent`), `enforceRateLimit` silently degrades to per-isolate memory `Map` (`fallbackBuckets`) which only prunes *expired* entries (no hard/LRU cap). Dead legacy rate-limit helpers remain in `ask/logic.mjs:308-361`.
9. **Technical evidence:** Direct inspection of lines above.
10. **Reproduction steps:** Send rapid `ask` requests with random UUIDs, or trigger RPC failure while exceeding 1,000 keys per window.
11. **Expected behavior:** Rate limit executes immediately after auth; fallback map has hard LRU cap and alerts on degradation.
12. **Actual behavior:** Unthrottled DB UUID probing on `ask`; per-isolate limits trivially bypassed across cold-started isolates during DB hiccups.
13. **Security or business impact:** Rate-limit bypass, DB probing load, and isolate memory growth during outages.
14. **Recommended remediation:** Move `enforceRateLimit` immediately after auth in `ask`/`run-agent`; add hard FIFO/LRU cap on `fallbackBuckets`; emit structured alerts on fallback; delete dead code in `ask/logic.mjs`.
15. **Verification criteria:** Rapid invalid-UUID requests to `ask` return `429` before querying `conversations`.
