# LegalLens — Application Security Report (OWASP ASVS / Top 10 Reference)

**Categories Covered:** **G** (Input Validation), **H** (Form Validation), **J** (XSS Protection), **K** (CSRF Protection), **X** (Error Handling), **Y** (Error Logging), **AB** (Security Testing / OWASP Mapping)  
**Assessment Date:** 2026-12-21  
**Compliance Disclaimer:** OWASP ASVS v4.0, OWASP Top 10 (2021), and OWASP API Security Top 10 (2023) are used strictly as risk classification frameworks. LegalLens is **NOT** formally certified or compliant with OWASP ASVS.

---

## 1. Category Summary

| Category | Status | Score (0–5) | Key Findings |
|---|---|---:|---|
| **G. Input Validation** | **PARTIAL** | **2.5** | `readBoundedJson(null)` crashes all 7 POST Edge Functions (`LL-MED-06`); unvalidated `original_filename` `<>"'` & `structured_inputs` nesting; spoofed DOCX headers (`LL-HIGH-09`); `offset` uncapped (`LL-MED-05`) |
| **H. Form Validation** | **PARTIAL** | **2.5** | `drafting` `maxLength={300}` vs server `160` & stale template fields (`LL-MED-17`); missing duplicate-submit guards; missing `aria-invalid`/`aria-describedby`/`autoComplete` (`LL-HIGH-16`); past dates allowed; whitespace password bypass (`LL-MED-01`) |
| **J. XSS Protection** | **PARTIAL** | **3.0** | **Strength:** zero `dangerouslySetInnerHTML`/`innerHTML`/`eval` sinks; AI outputs rendered as plain React text (`whitespace-pre-line`). **Weaknesses:** weak CSP `'unsafe-inline' 'unsafe-eval'` (`LL-HIGH-15`), unsanitized `user_notifications.link_href` (`LL-MED-09`), reflected `<script>` probe returned safe (`hasScriptTagReflect: false`) |
| **K. CSRF Protection** | **PARTIAL** | **3.5** | No Server Actions or cookie-auth mutation routes; mutations use explicit `Authorization: Bearer` headers + PKCE OAuth (`SameSite=Lax`). Main CSRF-adjacent risk is XSS token theft via `httpOnly: false` cookies (`LL-MED-03`) + weak CSP (`LL-HIGH-15`) |
| **X. Error Handling** | **PARTIAL** | **2.5** | Sanitized client 4xx/5xx messages in most Edge Functions; **gaps:** `readBoundedJson(null)` -> 500 without CORS (`LL-MED-06`), `proxy.ts` unguarded `getUser()` (`LL-LOW-02`), zero `app/error.tsx`/`global-error.tsx` (`LL-HIGH-17`), `consent.ts` leaks SQL filenames to users (`LL-MED-10`) |
| **Y. Error Logging** | **PARTIAL** | **2.0** | `ai_usage_events` tracks LLM tokens/latency/cost; **gaps:** raw upstream error bodies (up to 240 chars) & Error objects logged server-side (`LL-LOW-07`), zero `x-request-id` correlation, zero external log aggregation/Sentry (`LL-HIGH-17`), raw `self.path` log injection in `gateway.py:352-353` |
| **AB. Security Testing** | **FAIL** | **2.0** | Active unit/security tests exist (`84/84`), but live DAST/pen-test, two-user IDOR tests, and SAST (CodeQL/Semgrep) are absent/blocked |

---

## 2. Dynamic XSS & Input Probe Evidence

| Test | Target / Input | Expected | Actual | Status |
|---|---|---|---|---|
| Reflected XSS probe | `GET /dashboard?x=%3Cscript%3Ealert(1)%3C/script%3E` | No unescaped script tag reflection | `307` redirect to `/auth/login` with double-encoded `next`; `hasScriptTagReflect: false` | **PASS** |
| Non-object JSON body PoC | `readBoundedJson(POST body='null')` | `400` `"JSON body must be an object"` | `{ ok: true, data: null }` -> unhandled `TypeError` 500 outside `try/catch` in all 7 POST Edge Functions | **FAIL (`LL-MED-06`)** |
| Dangerous DOM sink scan | `apps/web/{app,components,lib}` | 0 unsafe HTML sinks | 0 `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval(`, `new Function` | **PASS** |
| SSR `autoComplete` / `aria-invalid` / `aria-describedby` probe | `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password` | Standard tokens & linked validation ARIA | `autoCompleteCount: 0`, `ariaInvalidCount: 0`, `ariaDescribedByCount: 0` on all 4 auth pages | **FAIL (`LL-HIGH-16`)** |

---

## 3. Detailed Findings (15-Field Format)

### `LL-HIGH-15` — `Permissions-Policy: microphone=()` Breaks Voice Dictation & Weak CSP Weakens XSS Defense
1. **Finding ID:** `LL-HIGH-15`
2. **Category:** A (HTTPS/Headers) / J (XSS) / Functional
3. **Test name:** HTTP security headers compatibility & CSP strictness
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Next.js global HTTP headers & Ask voice dictation UI
7. **Affected file or endpoint:** `apps/web/next.config.js:19-31,45-46`, `apps/web/lib/speech.ts:33-78`, `apps/web/app/dashboard/ask/page.tsx:287-318,886-899`
8. **Description:** Two header defects exist on `/:path*`:
   - `Permissions-Policy: camera=(), microphone=(), geolocation=()` completely forbids microphone access even for `'self'`, causing `/dashboard/ask`'s "Dictate" button to always fail with `not-allowed`.
   - `Content-Security-Policy` includes `script-src 'self' 'unsafe-inline' 'unsafe-eval'`, eliminating CSP protection against inline XSS — critical because `@supabase/ssr` auth cookies are `httpOnly: false` (`LL-MED-03`). Also omits `object-src 'none'` and production `upgrade-insecure-requests`.
9. **Technical evidence:** Confirmed live via `next start` header probe:
   `content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; ...`
   `permissions-policy: camera=(), microphone=(), geolocation=()`
10. **Reproduction steps:** Fetch `/` headers on production `next start`; click Dictate in `/dashboard/ask` in Chrome/Edge.
11. **Expected behavior:** Nonce-based CSP without `'unsafe-inline'`/`'unsafe-eval'` in production; `microphone=(self)` (if voice dictation is kept).
12. **Actual behavior:** Weak CSP allows arbitrary inline/eval scripts; `microphone=()` blocks LegalLens's own dictation feature.
13. **Security or business impact:** Neutralized XSS defense-in-depth exposing JS-readable session tokens, plus broken advertised voice dictation feature.
14. **Recommended remediation:** Generate per-request CSP nonces in `apps/web/proxy.ts` (`'nonce-...' 'strict-dynamic'`), restrict `'unsafe-eval'` to dev, add `object-src 'none'` and `upgrade-insecure-requests`, and change `microphone=()` to `microphone=(self)` on `/dashboard/ask` (or remove the dictation UI).
15. **Verification criteria:** Production response headers contain nonce CSP with zero `'unsafe-inline'`/`'unsafe-eval'` in `script-src`; Dictate triggers browser mic prompt on `/dashboard/ask`.

### `LL-MED-06` — Non-Object JSON (`null`) Crashes All 7 POST Edge Functions With Unhandled 500
1. **Finding ID:** `LL-MED-06`
2. **Category:** G (Input Validation) / X (Error Handling)
3. **Test name:** Malformed/unexpected JSON type handling
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Shared body parser & all 7 POST Edge Functions
7. **Affected file or endpoint:** `supabase/functions/_shared/rate-limit.mjs:128`, `ask/index.ts:126-128`, `ask-user-document/index.ts:106-108`, `analyze-document/index.ts:89-95`, `create-user-document-upload/index.ts:68-71`, `draft-document/index.ts:93-103`, `process-user-document/index.ts:121-123`, `run-agent/index.ts:89-99`
8. **Description:** `readBoundedJson` parses JSON without verifying it is a plain object. Sending literal `null` returns `{ ok: true, data: null }`, and every POST handler accesses `body.<prop>` outside `try/catch`, crashing with an unhandled `TypeError` 500 without CORS headers. Also, `ask/index.ts:90-91` and `legal/index.ts:40-41` use unguarded `Deno.env.get(...)!` assertions.
9. **Technical evidence:** Live Node PoC output: `{"ok":true,"data":null}` for `POST` body `'null'`.
10. **Reproduction steps:** Send `POST` with valid JWT and raw JSON body `null` to any of the 7 POST Edge Functions.
11. **Expected behavior:** HTTP `400 Bad Request` with CORS headers (`"JSON body must be an object"`).
12. **Actual behavior:** Unhandled `TypeError` returning raw `500` without CORS headers.
13. **Security or business impact:** Trivial 500 error flooding and noisy server logs; `draft-document/index.ts:116-118,222` also persists unvalidated nested JSON inside `generated_documents.inputs`.
14. **Recommended remediation:** Reject non-plain objects inside `readBoundedJson`, validate `structured_inputs` to flat length-bounded strings, and replace `!` env assertions in `ask`/`legal` with `503` checks.
15. **Verification criteria:** Sending `null`, `[]`, `"str"`, or `123` returns `400` with CORS headers on all 7 endpoints.

### `LL-MED-09` — Unsanitized `user_notifications.link_href` Rendered Directly Into `<Link href>`
1. **Finding ID:** `LL-MED-09`
2. **Category:** J (XSS / Open Redirect)
3. **Test name:** Database-backed href sanitization
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Notifications UI & `user_notifications` table
7. **Affected file or endpoint:** `apps/web/app/dashboard/DashboardOverview.tsx:519`, `apps/web/app/dashboard/notifications/page.tsx:309`, `database/platform_expansion_migration.sql:714,729-736`
8. **Description:** `user_notifications.link_href` has no DB `CHECK` constraint and is writable by authenticated users (`FOR ALL` RLS), yet both render sites pass `link_href` straight into `<Link href>` without `safeLocalRedirectPath()`.
9. **Technical evidence:** Code inspection confirmed `href={notif.link_href || '/dashboard/notifications'}` and `<Link href={n.link_href}>`.
10. **Reproduction steps:** Insert a row with `link_href = 'https://evil.example'` or `'javascript:alert(1)'` under own user via PostgREST, then visit `/dashboard/notifications`.
11. **Expected behavior:** Only relative internal paths starting with `/` (and not `//`) accepted and rendered.
12. **Actual behavior:** Arbitrary strings pass DB and React render layer unvalidated.
13. **Security or business impact:** Phishing redirects or script URI execution if populated by future server producers or compromised session.
14. **Recommended remediation:** Wrap both call sites in `safeLocalRedirectPath(link_href, '/dashboard/notifications')` and add Postgres `CHECK (link_href IS NULL OR (char_length(link_href) <= 500 AND link_href ~ '^/[^/]'))`.
15. **Verification criteria:** DB rejects external/javascript URLs; UI falls back to `/dashboard/notifications`.

### `LL-MED-10` — `consent.ts` `localStorage` Fallback Diverges From Server & Leaks SQL Filenames
1. **Finding ID:** `LL-MED-10`
2. **Category:** K (Consent) / X (Error Handling)
3. **Test name:** Consent state consistency & internal error detail disclosure
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Web consent helper
7. **Affected file or endpoint:** `apps/web/lib/consent.ts:25-31,48-60,114-149`
8. **Description:** On Postgres `23514` constraint error (unapplied migration), `recordConsent` silently falls back to `localStorage` showing consent as `"Active"` in UI while server `ask/index.ts` fails closed (`403`/`503`). Error strings expose `database/user_consent_migration.sql`, `database/ai_provider_hardening_migration.sql`, and `NOTIFY pgrst, 'reload schema';` to end users.
9. **Technical evidence:** Direct inspection of `consent.ts:48-60` and `114-149`.
10. **Reproduction steps:** Call `recordConsent('legal_qa', 'grant')` when DB lacks `legal_qa` check constraint.
11. **Expected behavior:** Consent UI stays strictly server-authoritative with generic user-safe error text.
12. **Actual behavior:** False-positive `"Active"` state in UI + internal schema/SQL filenames shown to users.
13. **Security or business impact:** Misleading NDPA consent status and internal schema disclosure (information leakage).
14. **Recommended remediation:** Remove `localStorage` fallback for `legal_qa` and return generic user-facing error copy while logging technical codes internally.
15. **Verification criteria:** DB failure leaves checkbox unchecked and displays no SQL filenames or Postgres commands.

### `LL-LOW-07` — Raw Upstream Error Body Logging & Missing Request Correlation IDs
- **Finding ID:** `LL-LOW-07` | **Category:** Y (Error Logging) | **Severity:** LOW | **Confidence:** CONFIRMED
- **Files:** `supabase/functions/_shared/openrouter.ts:166-167,360-361`, `supabase/functions/_shared/ai/providers.ts`, `services/unlimited-ocr-gateway/gateway.py:352-353`.
- **Evidence:** Raw upstream OpenRouter error bodies (up to 240 chars) and raw `Error` objects are printed to server logs; `gateway.py` logs unsanitized `self.path` (CR/LF log injection); zero `x-request-id` correlation headers exist across layers.
- **Remediation:** Log structured JSON `{ requestId, code, status, model }` without raw upstream bodies or prompt echoes; strip control characters in `gateway.py` `log_message`.

---

## 4. OWASP Top 10 (2021) & API Security Top 10 (2023) Mapping

| OWASP Risk | LegalLens Status | Mapped Findings |
|---|---|---|
| **A01 Broken Access Control / API1 BOLA / API5 BFLA** | **AT RISK** | `LL-CRIT-01`, `LL-HIGH-01`, `LL-HIGH-02`, `LL-HIGH-03`, `LL-HIGH-05`, `LL-HIGH-06`, `LL-MED-07`, `LL-MED-11` |
| **A02 Cryptographic Failures** | **PARTIAL** | `LL-CRIT-02` (plaintext PII egress), `LL-MED-03` (missing `Secure` cookie flag), no app-level column encryption |
| **A03 Injection** | **PARTIAL** | SQLi clean (parameterized); XML/prompt injection in `LL-HIGH-08`; `cross-spawn` dev-only (`LL-HIGH-18`); `search_verified_document_chunks` tsquery crash (`LL-MED-13`) |
| **A04 Insecure Design / API4 Unrestricted Resource Consumption** | **AT RISK** | `LL-HIGH-01`, `LL-HIGH-02`, `LL-HIGH-09`, `LL-HIGH-11`, `LL-MED-05`, `LL-MED-08` |
| **A05 Security Misconfiguration** | **AT RISK** | `LL-CRIT-03`, `LL-HIGH-10` (wildcard CORS), `LL-HIGH-15` (weak CSP / broken `Permissions-Policy`), `LL-MED-01`, `LL-MED-18` |
| **A06 Vulnerable & Outdated Components** | **PARTIAL** | `LL-HIGH-18` (`semver@7.8.5` runtime transitive, `cross-spawn@7.0.6` dev-only, unpinned Deno/Python, `pdf-parse@1.1.1`) |
| **A07 Identification & Authentication Failures** | **AT RISK** | `LL-HIGH-12` (no MFA/`aal2`), `LL-MED-01`, `LL-MED-02`, `LL-MED-03` |
| **A08 Software & Data Integrity Failures** | **PARTIAL** | `LL-HIGH-18` (unpinned CI Actions, no Deno/Python lockfiles), `LL-MED-11` (no corpus hash pinning at verify time) |
| **A09 Security Logging & Monitoring Failures** | **FAIL** | `LL-HIGH-17` (zero APM/Sentry/uptime/alerting), `LL-LOW-07` |
| **A10 SSRF / API7 SSRF** | **PARTIAL** | No direct user-controlled SSRF sink; env-level hardening gaps in `LL-MED-21` (`LAWS_AFRICA_API_BASE_URL`, redirects) |
