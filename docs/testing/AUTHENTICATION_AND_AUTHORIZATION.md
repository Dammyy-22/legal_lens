# LegalLens — Authentication, Session Management, Authorization & RBAC Report

**Categories Covered:** **B** (Authentication), **C** (Password Hashing), **D** (Session Management), **E** (Authorization), **F** (Role-Based Access Control)  
**Assessment Date:** 2026-12-21  
**Note:** Live two-account (`Account A` vs `Account B`) cross-tenant testing against hosted Supabase is **BLOCKED** due to absence of authorized staging accounts and local Docker/Postgres. All static controls and unauthenticated dynamic HTTP probes were verified directly.

---

## 1. Category Summary Matrix

| Category | Status | Score (0–5) | Key Verified Strengths | Primary Weaknesses / Blockers |
|---|---|---:|---|---|
| **B. Authentication** | **PARTIAL** | **2.5** | Server-verified `getUser()`, PKCE OAuth, generic forgot-password message, `safeLocalRedirectPath()` | Zero MFA/`aal2` (`LL-HIGH-12`), no server password policy in `config.toml` (`LL-MED-01`), no current-password check on change (`LL-MED-02`), missing `emailRedirectTo` (`LL-LOW-01`), live login/signup/recovery **BLOCKED** |
| **C. Password Hashing** | **PARTIAL** | **3.0** | Delegated to Supabase Auth (GoTrue, industry-standard bcrypt/argon2 managed hashing — LegalLens never stores/logs/compares raw passwords) | Actual hosted GoTrue hashing parameters & cost factor are **UNVERIFIED** (managed black-box outside repo; no password policy config in `supabase/config.toml`) |
| **D. Session Management** | **PARTIAL** | **2.5** | `signOut({ scope: 'local' / 'global' })` calls GoTrue `/logout` revoking refresh tokens; 15m local `jwt_expiry` & 1h inactivity target | `@supabase/ssr` sets `httpOnly: false`, **no `Secure` flag**, `maxAge: 400d` (`LL-MED-03`); bypassable client idle timer + loop risk; no session revocation on password change/reset (`LL-MED-02`) |
| **E. Authorization** | **PARTIAL** | **2.0** | Unauthenticated `GET /dashboard/*` returns live `307` -> `/auth/login`; `proxy.ts` + `layout.tsx` + RLS + Edge `getUser()` | `LL-CRIT-01` broken upload trigger; `LL-HIGH-03` `NULL` limit bypass in 4 RPCs; `LL-HIGH-05` cross-tenant `consultation_requests.matter_id` FK & status forgery; live Account A/B test **BLOCKED** |
| **F. RBAC** | **PARTIAL** | **2.5** | Strictly checks `app_metadata.role = 'admin'` everywhere (never `user_metadata`); audit trigger derives `verified_by`/`verified_at` | No admin MFA/`aal2` (`LL-HIGH-12`); `legal_professionals` grant/policy mismatch breaks admin CRUD (`LL-HIGH-06`); unconstrained `legal_source_versions` `UPDATE` (`LL-MED-11`); `legal?mode=integrations` open to all users (`LL-MED-07`) |

---

## 2. Dynamic Test Evidence (Local Production `next start`)

| Test | Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|
| Unauthenticated `/dashboard` | `GET /dashboard` | `307` redirect to `/auth/login?next=%2Fdashboard` | `307`, `Location: /auth/login?next=%2Fdashboard` | **PASS** |
| Unauthenticated `/dashboard/admin` | `GET /dashboard/admin` | `307` redirect to `/auth/login` | `307`, `Location: /auth/login?next=%2Fdashboard%2Fadmin` | **PASS** |
| Unauthenticated `/dashboard/ask` | `GET /dashboard/ask` | `307` redirect to `/auth/login` | `307`, `Location: /auth/login?next=%2Fdashboard%2Fask` | **PASS** |
| Unauthenticated `/dashboard/settings` | `GET /dashboard/settings` | `307` redirect to `/auth/login` | `307`, `Location: /auth/login?next=%2Fdashboard%2Fsettings` | **PASS** |
| Open redirect via `/auth/callback?next=//evil.example` | `GET` | Reject external target, redirect safely | `307`, `Location: http://localhost:3199/auth/login?error=oauth_callback_failed` | **PASS** |
| Open redirect via `/auth/callback?next=https://evil.example` | `GET` | Reject external target, redirect safely | `307`, `Location: http://localhost:3199/auth/login?error=oauth_callback_failed` | **PASS** |
| Direct Edge Function calls without Auth header | Static + live staging | `401 Unauthorized` | Statically confirmed on all 8 Edge Functions; **live staging probe BLOCKED** | **BLOCKED** |
| Two-user Account A vs Account B isolation | Live staging | Account B denied (`403`/0 rows) | **BLOCKED** — no staging credentials or local Docker Postgres | **BLOCKED** |

---

## 3. Password Hashing Verification (Category C)

- **What is tested:** Storage, hashing algorithm, salt, work factor, reset flow, comparison, and log/response exposure.
- **Why it matters:** Weak password storage enables offline cracking after database compromise.
- **How it was tested:** Full repository search across `apps/web/`, `supabase/functions/`, and `database/` for password tables, custom hashing, `password` logging, and Supabase Auth config (`supabase/config.toml`).
- **Expected / Actual result:** LegalLens delegates 100% of password storage, salting, hashing, and comparison to **Supabase Auth (GoTrue)**. Zero password columns, custom hash functions, or password log/API response exposures exist in LegalLens code. GoTrue uses salted bcrypt by default.
- **Limitations / Risk:** `supabase/config.toml` (7 lines) contains no password strength, breached-password, or hashing configuration; hosted Supabase settings cannot be audited from the repo. **Confidence:** `CONFIRMED` for delegation; `UNVERIFIED` for hosted GoTrue settings.
- **Remediation:** Document and verify hosted Supabase Auth settings (bcrypt cost, minimum 10–12 char password length, complexity, HaveIBeenPwned leaked-password protection if on Pro tier).

---

## 4. Detailed Findings (15-Field Evidence Format)

### `LL-HIGH-12` — Zero MFA Enrollment, Challenge, or Admin `aal2` Enforcement
1. **Finding ID:** `LL-HIGH-12`
2. **Category:** B (Authentication) / F (RBAC)
3. **Test name:** Admin & user Multi-Factor Authentication enforcement
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Next.js Auth/Settings/Admin UI & Postgres Admin RLS
7. **Affected file or endpoint:** `apps/web/app/dashboard/settings/page.tsx`, `apps/web/app/dashboard/admin/page.tsx`, `apps/web/proxy.ts`, `database/*.sql`
8. **Description:** Despite `SECURITY.md:35,113` mandating MFA for administrator accounts before production, zero MFA enrollment, TOTP challenge, or `aal2` checks exist anywhere in the codebase.
9. **Technical evidence:** Repo-wide search returned `0` matches for `supabase.auth.mfa`, `aal2`, or `authenticator_assurance_level`. Admin gates check only `app_metadata.role === 'admin'`.
10. **Reproduction steps:** Search `apps/web/`, `supabase/functions/`, and `database/` for `mfa` or `aal2`; inspect `dashboard/admin/page.tsx:10-19` and `settings/page.tsx`.
11. **Expected behavior:** Users (and obligatorily admins) can enroll TOTP MFA; admin routes and RLS policies require `(auth.jwt() ->> 'aal') = 'aal2'`.
12. **Actual behavior:** Single-factor password or OAuth grants full administrative corpus verification privileges.
13. **Security or business impact:** Single compromised admin credential allows silent publication of fabricated/poisoned Nigerian legal sources to all users.
14. **Recommended remediation:** Implement TOTP MFA enrollment/unenrollment in `settings/page.tsx`, MFA challenge on login, and enforce `aal2` in `dashboard/admin/page.tsx` and all admin Postgres RLS policies.
15. **Verification criteria:** Attempt admin login and `legal_source_versions` update at `aal1` (must fail with redirect/403/42501); succeed only after TOTP verification (`aal2`).

### `LL-MED-01` — Client-Only Password Policy & Whitespace/Repeated-Symbol Bypass
1. **Finding ID:** `LL-MED-01`
2. **Category:** B (Authentication) / H (Form Validation)
3. **Test name:** Password complexity enforcement parity (client vs. Supabase Auth)
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Registration, Reset Password, Settings, Supabase Auth Config
7. **Affected file or endpoint:** `apps/web/app/auth/register/page.tsx:30-36`, `apps/web/app/auth/reset-password/page.tsx:15-21`, `apps/web/app/dashboard/settings/page.tsx:308-314`, `supabase/config.toml:1-7`
8. **Description:** Identical duplicated `passwordError()` functions require `length >= 10` and reject all-letter/all-digit strings, but accept `"          "` (10 spaces) or `"!!!!!!!!!!"`. Meanwhile `supabase/config.toml` sets zero password policy rules, leaving direct Auth API sign-ups subject to defaults (6 chars).
9. **Technical evidence:** `passwordError` only checks `pw.length < 10 || /^[a-zA-Z]+$/.test(pw) || /^[0-9]+$/.test(pw)`; `supabase/config.toml` contains only `jwt_expiry = 900` and `inactivity_timeout = "1h"`.
10. **Reproduction steps:** Enter `"          "` on `/auth/register`, or submit a 6-character password directly to Supabase `/auth/v1/signup`.
11. **Expected behavior:** Server and client enforce identical password policies rejecting whitespace-only and trivial strings.
12. **Actual behavior:** Whitespace/symbol-only strings pass client check; server defaults are unconfigured in repo.
13. **Security or business impact:** Weak passwords increase credential-stuffing/brute-force account takeover risk.
14. **Recommended remediation:** Configure `[auth] minimum_password_length = 10` and `password_requirements` in `supabase/config.toml` and hosted Supabase Auth (plus breached-password checks); extract shared client helper requiring letter + digit/symbol and rejecting whitespace-only values.
15. **Verification criteria:** Direct Auth REST API signup with 6-char or `"          "` password fails; valid mixed 10+ char password succeeds.

### `LL-MED-02` — No Current-Password Check or Session Revocation on Password Change/Reset
1. **Finding ID:** `LL-MED-02`
2. **Category:** B (Authentication) / D (Session Management)
3. **Test name:** Re-authentication and session invalidation on credential change
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Settings password update & Reset password flow
7. **Affected file or endpoint:** `apps/web/app/dashboard/settings/page.tsx:316-343`, `apps/web/app/auth/reset-password/page.tsx:39`
8. **Description:** `handlePasswordUpdate` invokes `supabase.auth.updateUser({ password })` with no current-password check or `reauthenticate()`, and neither password change nor password reset calls `signOut({ scope: 'others' })`.
9. **Technical evidence:** Lines 333 and 39 perform password update without any prior credential proof or subsequent session revocation call.
10. **Reproduction steps:** Inspect `settings/page.tsx:316-343` and `reset-password/page.tsx:39`.
11. **Expected behavior:** Changing password requires current-password proof (or reauth nonce); changing or resetting password revokes all other sessions.
12. **Actual behavior:** Hijacked/unlocked sessions can silently change the password, and stolen sessions survive a victim's password reset.
13. **Security or business impact:** Account takeover persistence and inability to evict attackers cleanly via password reset.
14. **Recommended remediation:** Require current password verification (via `reauthenticate()` or sign-in check) before password change and call `supabase.auth.signOut({ scope: 'others' })` after both change and reset.
15. **Verification criteria:** Test with two browsers (A & B): change/reset password in A; verify B's refresh token is rejected on next refresh.

### `LL-MED-03` — Cookie Hardening Gaps (`httpOnly: false`, Missing `Secure`, `400d` MaxAge) & Idle Timeout Flaws
1. **Finding ID:** `LL-MED-03`
2. **Category:** D (Session Management) / A (HTTPS)
3. **Test name:** Auth cookie flags, idle timeout integrity, cross-tab sign-out
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Supabase SSR client/server/proxy & `DashboardShell`
7. **Affected file or endpoint:** `apps/web/lib/supabase/client.ts:6-11`, `apps/web/lib/supabase/server.ts:7-31`, `apps/web/proxy.ts:24-37`, `apps/web/components/DashboardShell.tsx:232-278,306-319`, `apps/web/lib/session-idle.ts:21-26`
8. **Description:** None of the 3 `@supabase/ssr` client factories pass `cookieOptions`, inheriting defaults (`httpOnly: false`, `sameSite: 'lax'`, `maxAge: 400 days`, and **no `secure` flag** — verified in `node_modules/@supabase/ssr/dist/module/utils/constants.js:1-8`). Meanwhile, client idle timeout relies on `localStorage` (deleting key resets timer; `isSessionInactive(null)` returns `false`), lacks `try/catch` (causes logout loop in storage-blocked browsers), and manual sign-out does not clear the idle key for cross-tab propagation.
9. **Technical evidence:** Verified installed `@supabase/ssr` v0.12.5 `DEFAULT_COOKIE_OPTIONS`; `DashboardShell.tsx:232,268,276` bare `localStorage` calls vs `handleLogout` lines 306–319.
10. **Reproduction steps:** Inspect installed `@supabase/ssr` constants and `DashboardShell.tsx`. Note: unauthenticated `next start` probe returned `Set-Cookie: null` (cookies only issued after login).
11. **Expected behavior:** `Secure` flag in production, bounded session cookie lifetime aligned with server inactivity policy, resilient idle handling, and immediate cross-tab logout.
12. **Actual behavior:** Cookies omit `Secure`, persist 400 days, are JS-readable (`httpOnly: false`, compounded by weak CSP `LL-HIGH-15`), and idle handling can loop or miss cross-tab sign-out.
13. **Security or business impact:** Increased session theft risk over cleartext/XSS and inconsistent logout behavior on shared devices.
14. **Recommended remediation:** Pass `cookieOptions: { secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' }` in all 3 factories; verify hosted Supabase `inactivity_timeout = 1h` and `jwt_expiry = 900`; wrap `localStorage` in `try/catch`; listen to `onAuthStateChange('SIGNED_OUT')` and clear idle key on manual sign-out.
15. **Verification criteria:** Inspect `Set-Cookie` on staging login (must include `Secure; SameSite=Lax`); verify cross-tab sign-out triggers immediately; verify storage-blocked browser does not loop-logout.

### `LL-LOW-01` — Auth UX/Edge-Case Gaps (`emailRedirectTo`, Reset Session Check, Swallowed Errors)
- **Finding ID:** `LL-LOW-01` | **Category:** B | **Severity:** LOW | **Confidence:** CONFIRMED
- **Files:** `apps/web/app/auth/register/page.tsx:62-73`, `apps/web/app/auth/reset-password/page.tsx:8-101`, `apps/web/app/auth/forgot-password/page.tsx:17-21`.
- **Evidence:** `signUp` omits `emailRedirectTo: '${origin}/auth/callback'` (PKCE confirmation links landing on `/` won't exchange code); `reset-password` does not verify recovery session on mount; `forgot-password` silently swallows network/429 errors.
- **Remediation:** Pass `emailRedirectTo`, check session on reset mount, and surface transient network/429 errors generically without leaking account existence.

### `LL-LOW-02` — Unhandled `supabase.auth.getUser()` Error in `proxy.ts`
- **Finding ID:** `LL-LOW-02` | **Category:** B / X | **Severity:** LOW | **Confidence:** CONFIRMED
- **File:** `apps/web/proxy.ts:39-41`.
- **Evidence:** `await supabase.auth.getUser()` runs without `try/catch` on any route (including public `/`) whenever an `sb-*` cookie is present. A transient Auth outage returns HTTP 500 site-wide for returning users.
- **Remediation:** Wrap in `try/catch`: redirect protected routes to `/auth/login?reason=session_expired` (fail closed), let public routes render gracefully.

### `LL-LOW-03` — OAuth Callback Redirect Origin Derived from `request.url`
- **Finding ID:** `LL-LOW-03` | **Category:** B / E | **Severity:** LOW | **Confidence:** LIKELY
- **File:** `apps/web/app/auth/callback/route.ts:11,19,25`.
- **Evidence:** Uses `new URL(request.url).origin` for redirect destination; behind misconfigured reverse proxies or `Host` rewriting, `origin` could resolve to internal hosts (`localhost:3199` observed in local probe) or attacker-supplied hosts.
- **Remediation:** Use configured `NEXT_PUBLIC_SITE_URL` (or validated `x-forwarded-host` allowlist) in production.

*(Note: Critical/High AuthZ & RBAC findings `LL-CRIT-01`, `LL-HIGH-03`, `LL-HIGH-05`, `LL-HIGH-06`, `LL-MED-07`, `LL-MED-11` are documented in full 15-field format in [DATABASE_SECURITY_REPORT.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/DATABASE_SECURITY_REPORT.md) and [API_SECURITY_REPORT.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/API_SECURITY_REPORT.md) and indexed in [MASTER_FINDINGS_REGISTER.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/MASTER_FINDINGS_REGISTER.md).)*
