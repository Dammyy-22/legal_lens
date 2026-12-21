# LegalLens — Architecture Assessment

**Assessment Date:** 2026-12-21  
**Branch / Commit:** `release/batches-1-2` (`1b48996`)  
**Scope:** Full-stack repository discovery, component boundaries, trust zones, data classification flows, and structural bottlenecks.

---

## 1. Discovered System Architecture

LegalLens is a serverless-first Nigerian legal intelligence web platform. The previously planned FastAPI backend is retired (`legalens-retire-fastapi.patch`); all runtime backend logic lives in **Supabase Edge Functions** and **PostgreSQL RPCs/RLS**, with one optional self-hosted Python OCR microservice.

```mermaid
flowchart LR
  User["Browser (User / Admin)"] --> Web["Next.js 16.4.6 App Router (apps/web)"]
  Web -->|"SSR Cookie / proxy.ts"| SupaAuth["Supabase Auth (GoTrue, PKCE)"]
  Web -->|"Bearer JWT (Direct PostgREST)"| PG["Supabase Postgres 17 + pgvector"]
  Web -->|"Bearer JWT (Signed Upload URL)"| Storage["Supabase Storage (user-documents)"]
  Web -->|"Bearer JWT (HTTPS)"| EF["8 Deno Edge Functions"]
  EF -->|"RPC / RLS / service_role"| PG
  EF -->|"Private Object Download"| Storage
  EF -->|"ZDR Policy (primary)"| OR["OpenRouter API"]
  EF -->|"Class A / Guard (optional)"| Groq["Groq API"]
  EF -->|"Optional Class A Search"| LA["Laws.Africa Content API v3"]
  EF -->|"Bearer Key (optional)"| OCR["Python OCR Gateway (PyMuPDF)"]
  OCR -->|"OpenAI-compatible /v1"| vLLM["vLLM (baidu/Unlimited-OCR)"]
  Ingest["Ingestion CLI (scripts/ingestion)"] -->|"service_role"| PG
  Ingest --> OR
```

### Component Inventory

| Layer | Technology & Version | Location | Key Scale / Responsibility |
|---|---|---|---|
| **Frontend** | Next.js `16.4.6` (Turbopack), React `19.2.4`, TypeScript `5.3`, Tailwind `3.3`, `@supabase/ssr` `0.12.5`, `@supabase/supabase-js` `2.112.4` | `apps/web/` | 26 built routes: `/` landing, 5 auth routes, 16 `/dashboard/*` modules, `/auth/callback`, icons. No `/api/*` routes, no `'use server'` Server Actions. |
| **Edge Gate** | Next.js 16 `proxy.ts` (`PROXY_FILENAME`) | `apps/web/proxy.ts` | Gates `/dashboard` and `/dashboard/*` via `supabase.auth.getUser()`; skips Auth RTT on uncookied public routes. |
| **Backend API** | 8 Supabase Edge Functions (Deno 2, unpinned `npm:@supabase/supabase-js@2`) | `supabase/functions/` | `ask`, `ask-user-document`, `analyze-document`, `create-user-document-upload`, `process-user-document`, `draft-document`, `legal`, `run-agent`. |
| **Database** | Hosted Supabase Postgres `17.11.0.003` (`pgvector`) — CI tests on `pg16` | `database/*.sql` | 31 tables across 10 ad-hoc root SQL files (no `supabase/migrations/`), RLS enabled on all 31 tables. |
| **Object Storage** | Supabase Storage (`user-documents`, private, 15 MiB max) | `database/user_documents_migration.sql` | PDF, DOCX, UTF-8 TXT, PNG, JPEG uploaded via server-signed URLs (`${user.id}/${documentId}.${ext}`). |
| **OCR Gateway** | Python 3.12, `PyMuPDF 1.28.2`, stdlib `ThreadingHTTPServer` | `services/unlimited-ocr-gateway/` | Optional scanned PDF/image rasterizer calling vLLM `baidu/Unlimited-OCR`. |
| **Corpus Pipeline** | Node/TS (`scripts/ingestion/`), `pdf-parse 1.1.4`, `openai 4.104.0` | `scripts/ingestion/` | Ingests 9 PDFs in `legal corpus/` into `legal_sources`, `legal_source_versions`, `legal_sections`, `document_chunks` (1536-dim embeddings). |
| **Infrastructure** | Minimal IaC | `infrastructure/`, `.github/workflows/ci.yml` | `infrastructure/{docker,monitoring,terraform}` are **empty**. Only `services/unlimited-ocr-gateway/Dockerfile` and 7-line `supabase/config.toml` exist. |
| **Payments / Webhooks** | **NOT IMPLEMENTED** | — | Zero Stripe/Paystack/Flutterwave/billing/webhook code in repository. |

---

## 2. Trust Boundaries & Authorization Architecture

| Boundary | Control Mechanism | Verified Gaps |
|---|---|---|
| **Anonymous Internet → Next.js** | `proxy.ts` redirects unauthenticated `/dashboard/*` to `/auth/login`; static assets cached; CSP/HSTS/XFO headers | Weak CSP (`'unsafe-inline' 'unsafe-eval'`), missing `Cache-Control: private, no-store` on `/dashboard/*`, unhandled `proxy.ts` Auth errors (`LL-LOW-02`), missing `/privacy`, `/terms`, `/robots.txt`, `/sitemap.xml`. |
| **Browser → Supabase PostgREST** | Anon key + user Bearer JWT; PostgreSQL RLS enforces `owner_id`/`user_id = auth.uid()` | `record_ai_usage()` & `consume_rate_limit()` exposed to `authenticated` (`LL-HIGH-01`, `LL-HIGH-02`); `NULL` limit bypass in 4 RPCs (`LL-HIGH-03`); `consultation_requests` cross-tenant FK & status forgery (`LL-HIGH-05`); `legal_professionals` grant/policy mismatch (`LL-HIGH-06`). |
| **Browser → Edge Functions** | Default Supabase `verify_jwt = true` + in-function `supabase.auth.getUser()` + `checkConsent()` + `enforceRateLimit()` | Fail-open CORS `*` when `ALLOWED_ORIGINS` unset (`LL-HIGH-10`); `readBoundedJson(null)` crashes 7 POST endpoints (`LL-MED-06`); `legal?mode=integrations` leaks backend topology (`LL-MED-07`). |
| **Edge Functions → External AI / APIs** | OpenRouter ZDR locked (`{ zdr: true, data_collection: 'deny' }`), `pii-redaction.mjs`, `policy.mjs` data classification | `<source>` bypass transmits private document PII unredacted (`LL-CRIT-02`); `ask` drops `effectiveDataClass` on empty retrieval (`LL-HIGH-11`); `legal` sends unredacted `q` to Laws.Africa (`LL-HIGH-11`); Gemini helper uses `?key=` query string (`LL-HIGH-11`). |
| **Edge Functions → OCR Gateway** | Constant-time Bearer token (`OCR_GATEWAY_API_KEY` ≥ 32 chars) | Runs as `root` on `ThreadingHTTPServer`, 1200s vs 300s timeout mismatch, Slowloris/semaphore starvation (`LL-HIGH-18`). |
| **Admin → Corpus Review** | `app_metadata.role = 'admin'` in SSR + RLS + audit trigger | No MFA/`aal2` (`LL-HIGH-12`); unconstrained column `UPDATE` on `legal_source_versions` (`LL-MED-11`); no immutable admin audit log; `admin-review-flow.mjs` uses `service_role` unguarded. |

---

## 3. Data Classification & External Transmission Flows

LegalLens defines three conceptual data classes in `supabase/functions/_shared/ai/policy.mjs`:
- **Class A (`class_a_public`)**: Public legal education queries & public statute corpus text.
- **Class B (`class_b_private_doc`)**: Uploaded user documents (contracts, letters, scanned IDs/PDFs).
- **Class C (`class_c_pii`)**: User inputs containing personal identifiers (NIN, BVN, emails, phones, names/addresses).

**Architectural defects in data classification:**
1. **`<source>` wrapper conflation (`LL-CRIT-02`)**: Both public statutes (`Class A`) and private user documents (`Class B`) share the literal XML tag `<source>...</source>`. Because `redactTextPii()` exempts all `<source>` blocks from redaction, **all Class B private documents bypass PII redaction**.
2. **Narrow regex classifier (`LL-HIGH-11`)**: `classifyQuestionDataClass()` relies on 5 regexes; payment cards, NUBAN accounts, international phones, and free-text names/medical/criminal allegations default to `class_a_public`.
3. **Dead/unwired Gemini adapter**: `createGeminiProvider` exists in `providers.ts` and appears in `registry.mjs`, but is never invoked by any Edge Function.

---

## 4. Key Architectural Bottlenecks & Technical Debt

- **Ad-hoc SQL migrations without versioned history (`LL-CRIT-03`, `LL-HIGH-17`)**: Root-level SQL files must be pasted manually into SQL Editor; 9 of 10 lack rollback scripts; runbooks omit 4–5 migrations and 2 Edge Functions.
- **CI vs. Production parity gap (`LL-HIGH-18`)**: CI tests on `pgvector:pg16` against a hand-written `supabase_stub.sql` rather than Postgres 17 / real Supabase (`supabase start`).
- **Synchronous long-running OCR (`LL-HIGH-09`, `LL-HIGH-18`)**: Document OCR executes synchronously inside an HTTP Edge Function request (300s abort vs 1200s gateway worst-case), risking mid-flight kills and 10-minute stuck states instead of using an async queue/worker.
- **Full-corpus in-memory fallback (`LL-MED-05`)**: `legal?mode=case_law` without a query loads up to 10,000 full-text chunks into Deno isolate memory per request.
- **Monolithic `'use client'` dashboard pages (`LL-HIGH-19`)**: 15 dashboard routes are 700–1,046 line client components doing post-hydration fetch waterfalls; unused `three`, `@react-three/fiber`, `@types/three`, `@heroicons/react`, and 13 dead component files remain in `apps/web`.
- **No observability backbone (`LL-HIGH-17`)**: Zero Sentry/OpenTelemetry/APM, zero `error.tsx` boundaries, zero `/api/health` route, zero `x-request-id` tracing across layers.
