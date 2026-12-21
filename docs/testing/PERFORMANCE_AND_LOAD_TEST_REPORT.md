# LegalLens — Performance, Caching, Pagination & Load Test Report

**Categories Covered:** **AF** (Load Testing), **AN** (Caching), **AO** (Pagination), **AP** (Lazy Loading), **AR** (Code Optimization)  
**Assessment Date:** 2026-12-21  

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **AF. Load Testing** | **BLOCKED** *(local static/health only)* | **1.5** | Local `next start` & OCR `/health` benchmarked (`1`–`25` users). Live staging Edge/DB/pgvector/AI load testing (`1`–`50` users) **BLOCKED** (no staging environment/creds) |
| **AN. Caching** | **PARTIAL** | **2.5** | Public static routes return `s-maxage=31536000`; `api-client.ts` uses `cache: 'no-store'`. Gaps: no explicit `Cache-Control: private, no-store` on `/dashboard/*` & `/auth/*` (`LL-MED-18`), SSR GET mutation, `LegalFactOfTheDay` hydration risk |
| **AO. Pagination** | **FAIL** | **2.0** | Zero pagination UI across all dashboard lists; multiple completely unbounded queries (`documents`, `matters` + 4 child tables, `compliance`, `admin`, `constitution`); silent hard caps hiding older user data; uncapped SQL `OFFSET` (`LL-MED-15`, `LL-MED-05`) |
| **AP. Lazy Loading** | **PARTIAL** | **3.0** | App Router route code-splitting works; however 15 monolithic `'use client'` pages load after hydration instead of streaming SSR data, and `matters` eagerly fetches all child tables for all matters |
| **AR. Code Optimization** | **FAIL** | **2.0** | **1,543.7 KB** total static JS/CSS chunks (`35` files); dead `three`, `@react-three/fiber`, misplaced `@types/three`, `@heroicons/react`, near-unused `motion`, 13 unused components, 494 KB unused/duplicate brand images (`LL-HIGH-19`) |

---

## 2. Measured Local Load Benchmarks (Category AF)

> **Important:** These benchmarks measure **only** local Windows loopback performance (`127.0.0.1`) for unauthenticated Next.js pages and the OCR `/health` endpoint. They do **not** reflect Supabase Postgres, pgvector, Deno Edge Functions, or paid LLM latency under load.

### 2.1 Production Next.js Server (`next start -H 127.0.0.1 -p 3199`)

| Target | Concurrency | Total Reqs | Throughput (RPS) | P50 (ms) | P95 (ms) | P99 (ms) | Errors | Status Codes |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `/` (static SSG, cached) | 1 | 20 | `37.4` | `27.2` | `35.2` | `35.2` | `0` | `200: 20` |
| `/` (static SSG, cached) | 5 | 50 | `70.3` | `69.8` | `83.3` | `85.9` | `0` | `200: 50` |
| `/` (static SSG, cached) | 10 | 100 | `94.0` | `101.0` | `142.1` | `146.5` | `0` | `200: 100` |
| `/` (static SSG, cached) | 25 | 150 | `100.2` | `241.0` | `290.3` | `292.6` | `0` | `200: 150` |
| `/dashboard` (unauth `proxy.ts` 307) | 1 | 10 | `66.2` | `16.7` | `21.9` | `21.9` | `0` | `307: 10` |
| `/dashboard` (unauth `proxy.ts` 307) | 5 | 25 | `170.2` | `28.1` | `31.2` | `31.2` | `0` | `307: 25` |
| `/dashboard` (unauth `proxy.ts` 307) | 10 | 50 | `172.5` | `55.7` | `69.6` | `71.3` | `0` | `307: 50` |

### 2.2 Local Python OCR Gateway (`ThreadingHTTPServer`, `GET /health`)

| Concurrency | Total Reqs | Throughput (RPS) | P50 (ms) | P95 (ms) | P99 (ms) | Errors |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 20 | `132.9` | `4.57` | `22.47` | `22.47` | `0` |
| 5 | 50 | `291.6` | `16.25` | `20.73` | `24.10` | `0` |
| 10 | 100 | `177.4` | `21.71` | `31.61` | **`520.75`** | `0` |
| 25 | 150 | `194.8` | `21.72` | **`528.11`** | **`533.48`** | `0` |

*Observation:* Even a trivial JSON `/health` handler on stdlib `ThreadingHTTPServer` exhibits a **>24× tail-latency spike (`p95 = 528.11ms`) at just 25 concurrent clients**, empirically reinforcing `LL-HIGH-18` (replace `ThreadingHTTPServer` with Gunicorn/Uvicorn). Note CPU/memory/DB utilization could not be sampled for staging; 50-user staging test with mocked AI providers remains **BLOCKED**.

### 2.3 Client Static Bundle Inventory (`.next/static/chunks`)
- **Total static assets:** `35` files, **`1,543.7 KB`** uncompressed JS/CSS.
- **Largest chunks:** `0ro9uw784wvms.js` (`246.3 KB`), `092r-mewpaf3q.js` (`223.7 KB`), `23v1s2ompdml5.js` (`155.8 KB`), `24o-d9b0-mrzi.js` (`133.9 KB`), `0cz1d0mv5g_q7.js` (`110.0 KB`), `1_59c11-571wm.css` (`53.8 KB`).

---

## 3. Caching & Pagination Findings (`LL-MED-18`, `LL-MED-15`)

### `LL-MED-18` — Missing `Cache-Control: private, no-store`, SSR GET DB Mutation & Date Hydration Risk
1. **Finding ID:** `LL-MED-18`
2. **Category:** AN (Caching)
3. **Test name:** Authenticated cache-control headers & SSR idempotency
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Next.js headers, `/dashboard/page.tsx`, `LegalFactOfTheDay`
7. **Affected file or endpoint:** `apps/web/next.config.js:16-53`, `apps/web/proxy.ts`, `apps/web/app/dashboard/page.tsx:92-99`, `apps/web/components/LegalFactOfTheDay.tsx:10`
8. **Description:** No explicit `Cache-Control: private, no-store, max-age=0` header is set on `/dashboard/*` or `/auth/*`. Meanwhile `dashboard/page.tsx:92-99` performs `UPDATE conversations` during SSR GET requests, and `LegalFactOfTheDay` invokes `new Date()` synchronously during render (risking SSG/client hydration mismatch when day rolls over in `Africa/Lagos`).
9. **Technical evidence:** Confirmed live: `/`, `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password` all returned `cache-control: s-maxage=31536000` (expected for public static pages); `/dashboard/*` returned `cacheControl: null` on 307 redirect, with zero `no-store` directive configured in `next.config.js` or `proxy.ts`.
10. **Reproduction steps:** Inspect `next.config.js` headers and `dashboard/page.tsx:92-99`.
11. **Expected behavior:** Private routes explicitly emit `Cache-Control: private, no-store, max-age=0` + `Vary: Cookie`; GET requests are read-only; date-based UI hydrates deterministically.
12. **Actual behavior:** No explicit `no-store` header on private routes; GET mutates `conversations`; sync `new Date()` on render.
13. **Security or business impact:** Shared-device/proxy caching risk for private legal data; React hydration warnings/flashes.
14. **Recommended remediation:** Add `Cache-Control: private, no-store, max-age=0` for `/dashboard/:path*` and `/auth/:path*`; move title backfill to `ask` Edge Function creation; compute fact index on server or post-mount.
15. **Verification criteria:** Authenticated `/dashboard` responses include `Cache-Control: private, no-store, max-age=0`.

*(See [DATABASE_SECURITY_REPORT.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/DATABASE_SECURITY_REPORT.md) for full `LL-MED-15` index/pagination breakdown across dashboard pages and SQL RPCs, and [DEPENDENCY_SECURITY_REPORT.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/DEPENDENCY_SECURITY_REPORT.md) for `LL-HIGH-19`.)*
