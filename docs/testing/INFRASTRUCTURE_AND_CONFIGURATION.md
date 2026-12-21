# LegalLens — Infrastructure, Secrets, Environment, Monitoring & DR Report

**Categories Covered:** **A** (HTTPS Configuration), **O** (Secret Management), **P** (Environment Variables), **Z** (Uptime Monitoring), **AA** (Performance Monitoring), **AH** (Staging Environment), **AI** (Rollback Strategy), **AJ** (Disaster Recovery)  
**Assessment Date:** 2026-12-21  
**Secret-Safety Guarantee:** Zero `.env` or `.env.local` values were read or printed in this assessment. Only variable **names** and file locations are reported.

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **A. HTTPS Configuration** | **PARTIAL** | **3.0** | Live `next start` emits `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, no `X-Powered-By`. Gaps: weak CSP & broken `Permissions-Policy` (`LL-HIGH-15`), HSTS omits `includeSubDomains`/`preload` (`LL-LOW-04`), cookies lack `Secure` (`LL-MED-03`), live TLS cert/HTTP→HTTPS redirect **BLOCKED** (no deployed domain target) |
| **O. Secret Management** | **PARTIAL** | **2.5** | Tracked source scan clean (zero live API keys/JWTs); `DECISIONS.md:150-156` records historical `.env` zip exposure & OpenRouter spend cap `limit: null` still pending (`LL-MED-21`); `supabase/.temp/*` exposes project ref & pooler URL |
| **P. Environment Variables** | **PARTIAL** | **2.5** | Clean public/private separation in `apps/web/.env.local` (5 public/URL keys only); stale `NEXT_PUBLIC_API_URL` & `RATE_LIMIT_BACKEND`, missing `ALLOWED_ORIGINS` & 15+ Edge vars from checklists (`LL-CRIT-03`), silent fallbacks in `ask`/`legal` (`LL-MED-06`) |
| **Z. Uptime Monitoring** | **NOT IMPLEMENTED** | **0.5** | Only OCR gateway `GET /health` exists (process-only, no vLLM probe). Zero `/api/health` in Next.js, zero Edge health endpoints, zero uptime monitors/alerting (`LL-HIGH-17`) |
| **AA. Performance Monitoring** | **NOT IMPLEMENTED** | **1.0** | Only `ai_usage_events.latency_ms` exists in Postgres (no dashboard/alerting). Zero Sentry, OpenTelemetry, Vercel Analytics, Web Vitals, or APM (`LL-HIGH-17`) |
| **AH. Staging Environment** | **FAIL** | **1.0** | Only paper runbook (`docs/operations/staging-setup.md`, severely stale); single linked project ref (`supabase/.temp/linked-project.json`) (`LL-CRIT-03`) |
| **AI. Rollback Strategy** | **FAIL** | **1.0** | Only **1 destructive rollback script** (`user_consent_rollback.sql`) out of 10 SQL migrations; zero automated app/Edge rollback runbook (`LL-HIGH-17`) |
| **AJ. Disaster Recovery** | **NOT IMPLEMENTED** | **0.5** | Zero DR plan, zero RPO/RTO definitions, zero restore drills, zero Storage/corpus backup procedures (`LL-HIGH-17`) |

---

## 2. Secret Scan Evidence (Category O)

- **Current tracked files (`git grep`):**
  - `sk-or-v1-`, `gsk_`, `AIzaSy`: matches ONLY regex documentation line in `docs/audit/01-executive-summary.md:53` (no actual keys).
  - `sk_live_`: matches ONLY example doc in `.agents/skills/supabase-server/SKILL.md:315` and `.claude/skills/supabase-server/SKILL.md:315`.
  - `pk_live_`, `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9`, `-----BEGIN PRIVATE KEY-----`, `SUPABASE_SERVICE_ROLE_KEY=ey`: **CLEAN (0 matches)**.
- **Git history (`git log --all -S`):**
  - `sk-or-v1-`, `gsk_`, `AIzaSy`: only commit `bb6e412` (`docs/audit/01-executive-summary.md`).
  - JWT prefix `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9`: **CLEAN** across all commits.
- **Local `.env` files (key names only, zero values read):**
  - `apps/web/.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_JWKS_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL` (no service-role or AI keys).
  - `scripts/ingestion/.env`: `SUPABASE_URL`, `SKIP_EMBEDDINGS`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` (gitignored).
- **Historical Exposure (`LL-MED-21`):** `DECISIONS.md:150-156` documents a past live `.env` with `SUPABASE_SECRET_KEY` shared in an uploaded zip archive; external key rotation and OpenRouter credit cap configuration remain pending operator actions.

---

## 3. Complete Environment Variable Inventory & Sanitized Templates (Category P)

### 3.1 Key Inventory Gaps
- **Missing from `deployment-checklist.md`:** `ALLOWED_ORIGINS`, `OPENROUTER_FALLBACK_MODEL`, `OPENROUTER_FAST_MODEL`, `OPENROUTER_COMPLEX_MODEL`, `OPENROUTER_DRAFT_MODEL`, `OPENROUTER_VISION_MODEL`, `OPENROUTER_GUARD_MODEL`, `GROQ_API_KEY`, `GROQ_ZDR_CONFIRMED`, `GROQ_GUARD_MODEL`, `GROQ_FAST_MODEL`, `GROQ_CLASS_A_FALLBACK_MODEL`, `GEMINI_ZDR_CONFIRMED`, `AI_DAILY_TOKEN_BUDGET`, `LAWS_AFRICA_API_TOKEN`, `LAWS_AFRICA_API_BASE_URL`, `ADMIN_REVIEW_EMAIL`.
- **Stale / dead vars:** `NEXT_PUBLIC_API_URL` (`apps/web/.env.example:4`), `RATE_LIMIT_BACKEND` (`deployment-checklist.md:26,117,132`), dead `GEMINI_API_KEY`/`GEMINI_MODEL` (`registry.mjs:43-44`).
- **Naming mismatch:** `API_INTEGRATION_MATRIX.md:12` lists `OCR_GATEWAY_URL`/`OCR_GATEWAY_API_KEY` instead of Edge secret names `UNLIMITED_OCR_GATEWAY_URL`/`UNLIMITED_OCR_GATEWAY_KEY`.
- **Unguarded `!` assertions:** `ask/index.ts:90-91`, `legal/index.ts:40-41`, `client.ts:8-9`, `server.ts:11-12`. Silent `service_role` fallback in `ask/index.ts:92,103,477`.

### 3.2 Sanitized Templates (Placeholders Only)

**`apps/web/.env.example`:**
```env
NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-supabase-anon-public-key>
# Optional recommended for OAuth callback trusted origin (LL-LOW-03)
NEXT_PUBLIC_SITE_URL=https://<your-production-domain>
```

**`supabase/functions/.env.example` (recommended new file):**
```env
# Platform-injected in hosted Supabase (local serve only):
# SUPABASE_URL=https://<your-project-ref>.supabase.co
# SUPABASE_ANON_KEY=<your-supabase-anon-public-key>
# SUPABASE_SERVICE_ROLE_KEY=<your-supabase-service-role-key>

ALLOWED_ORIGINS=https://<your-production-domain>
OPENROUTER_API_KEY=<your-openrouter-api-key>
OPENROUTER_MODEL=openai/gpt-4.1-mini
OPENROUTER_FALLBACK_MODEL=anthropic/claude-haiku-4.5
OPENROUTER_FAST_MODEL=openai/gpt-4.1-nano
OPENROUTER_COMPLEX_MODEL=openai/gpt-4.1-mini
OPENROUTER_DRAFT_MODEL=openai/gpt-4.1-mini
OPENROUTER_VISION_MODEL=openai/gpt-4.1-mini
OPENROUTER_GUARD_MODEL=openai/gpt-4.1-nano
OPENROUTER_EMBEDDING_MODEL=openai/text-embedding-3-small
AI_DAILY_TOKEN_BUDGET=100000

# Optional Groq Class-A / fallback (keep GROQ_ZDR_CONFIRMED=false until contractual ZDR opt-in)
# GROQ_API_KEY=<your-groq-api-key>
# GROQ_ZDR_CONFIRMED=false
# GROQ_GUARD_MODEL=meta-llama/llama-prompt-guard-2-86m
# GROQ_FAST_MODEL=openai/gpt-oss-20b
# GROQ_CLASS_A_FALLBACK_MODEL=openai/gpt-oss-120b

# Optional OCR Gateway (HTTPS required outside localhost)
# UNLIMITED_OCR_GATEWAY_URL=https://<private-ocr-gateway-host>
# UNLIMITED_OCR_GATEWAY_KEY=<shared-32plus-char-random-secret>

# Optional Laws.Africa Content API v3 (Class A public search only)
# LAWS_AFRICA_API_TOKEN=<your-laws-africa-token>
# LAWS_AFRICA_API_BASE_URL=https://api.laws.africa/v3
```

**`services/unlimited-ocr-gateway/.env.example` (recommended new file):**
```env
OCR_GATEWAY_API_KEY=<shared-32plus-char-random-secret>
VLLM_API_BASE_URL=https://<private-vllm-host>:8000/v1
# VLLM_API_KEY=<optional-vllm-bearer-key>
VLLM_MODEL=baidu/Unlimited-OCR
OCR_GATEWAY_PORT=8080
```

---

## 4. Detailed Findings (15-Field Format)

### `LL-HIGH-17` — Zero Observability, Uptime Monitoring, Health Endpoints, Rollbacks, or DR Plan
1. **Finding ID:** `LL-HIGH-17`
2. **Category:** Z (Uptime) / AA (Perf Monitoring) / AI (Rollback) / AJ (DR) / U (Backups)
3. **Test name:** Operational readiness, observability, backup, and disaster recovery verification
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Full production stack & `infrastructure/`
7. **Affected file or endpoint:** `infrastructure/{docker,monitoring,terraform}` (empty), `apps/web/app/` (no `error.tsx`, `global-error.tsx`, or `/api/health`), `database/rollbacks/` (1 file only)
8. **Description:** No Sentry, Datadog, OpenTelemetry, Vercel Analytics, uptime probes, alerting rules, `/api/health` endpoint, React error boundaries, DR runbook, RPO/RTO targets, or non-destructive rollback scripts exist.
9. **Technical evidence:** `Get-ChildItem -Recurse infrastructure -File` returned `0` files; `database/rollbacks/` contains only `user_consent_rollback.sql` (which destroys consent audit logs); zero monitoring SDKs in `apps/web/package.json`.
10. **Reproduction steps:** Inspect `infrastructure/`, `apps/web/app/`, and `database/rollbacks/`.
11. **Expected behavior:** External error/crash tracking, active synthetic uptime monitors on `/api/health` + Edge + DB + OCR, defined RTO/RPO, automated PITR/backups with tested restores, and reversible migrations.
12. **Actual behavior:** Silent production failures, invisible client crashes, no recovery targets or verified restore procedure.
13. **Security or business impact:** Prolonged undetected outages, silent security/budget fail-open degradation, and permanent data loss risk during failed migrations.
14. **Recommended remediation:** Add Sentry + OpenTelemetry + `/api/health` + `error.tsx`/`global-error.tsx`; configure synthetic uptime probes + PagerDuty/Slack alerts; enable Supabase PITR + encrypted Storage backups; author tested DR runbook with target **RTO ≤ 4 hours, RPO ≤ 15 minutes** (recommended for legal-tech SaaS storing private client matters); create reversible migrations under `supabase/migrations/`.
15. **Verification criteria:** Forced error triggers Sentry alert; uptime probe detects simulated outage; staging restore drill completes within RTO/RPO.

### `LL-MED-21` — Pending Key Rotation / Spend Cap, Committed `supabase/.temp/*`, Corrupted Filename & Outbound Fetch Hardening
- **Finding ID:** `LL-MED-21` | **Category:** O / P / V-SSRF Hygiene | **Severity:** MEDIUM | **Confidence:** CONFIRMED
- **Evidence:**
  - `DECISIONS.md:150-156` records past live `.env` exposure in a zip archive; `docs/audit/10-production-readiness-scorecard.md:26,35` notes key rotation & OpenRouter spend limit (`limit: null`) remain open.
  - 9 tracked files under `supabase/.temp/*` expose `project-ref: fhmxbjwvflgxdhvestqp`, org slug `hnxuhuoorqswozciykom`, and pooler URL (no passwords). Same URL hardcoded in `scripts/ingestion/README.md:20`.
  - Corrupted filename `scripts/ingestionc:UsershpDocumentslegal_lens.venvScriptsactivate.bat` breaks Windows PowerShell tooling.
  - `laws-africa.ts:39-66` lacks HTTPS/host validation on `LAWS_AFRICA_API_BASE_URL`; `fetch()`/`urlopen()` follow 3xx redirects by default; `process-user-document` allows `http://localhost`/`127.0.0.1` unconditionally.
- **Remediation:** Rotate all previously exposed keys and cap OpenRouter credit limit; `git rm -r --cached supabase/.temp` + update `.gitignore`; `git rm` corrupted filename; enforce `https:` + `redirect: 'error'` on outbound fetches (and disable `HTTPRedirectHandler` / `ProxyHandler` in `gateway.py`).

### `LL-LOW-04` — HSTS Missing `includeSubDomains`/`preload` & Contradictory `SECURITY.md`
- **Finding ID:** `LL-LOW-04` | **Category:** A (HTTPS) | **Severity:** LOW | **Confidence:** CONFIRMED
- **Evidence:** `apps/web/next.config.js:48-51` sets `Strict-Transport-Security: max-age=31536000` (production only) without `includeSubDomains` or `preload`. `SECURITY.md:103-105` falsely states *"CSP is intentionally not set yet"*.
- **Remediation:** Upgrade to `max-age=63072000; includeSubDomains` and align `SECURITY.md` with actual headers.
