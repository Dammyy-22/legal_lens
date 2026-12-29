# LegaLens Super Admin Secure Access Gateway — Authentication Test Report

**Date:** 2026-12-29  
**Scope:** Multi-layer Super Admin gateway at `/admin` protecting all 21 nested console routes (`/admin/dashboard` and sibling `/admin/*` pages), `/api/admin-gateway`, `/api/edge/admin`, and `supabase/functions/admin` + `supabase/functions/admin-gateway`.  
**Test Environment:** Local Windows workstation (`next build` + `next start` production server on `127.0.0.1:3015`, Node unit test runner, headless Chrome visual inspection).  
**External/Hosted Constraints:** `deno` and `psql` are not installed locally (configured to run in GitHub Actions CI). `database/admin_gateway_migration.sql`, `admin-gateway`, and the updated `admin` Edge Function have not yet been deployed to the hosted Supabase project, and `RESEND_API_KEY` is not yet provisioned. No real user accounts or production data were modified.

---

## 1. Automated Verification Summary

| Check | Command / Artifact | Result |
| --- | --- | --- |
| Gateway crypto & session unit tests | `node --test supabase/functions/_shared/admin-gateway.test.mjs` | **PASS** (`7/7` passed, `0` failed, `1054.99ms`) |
| Full Edge Function unit test suite | `node --test` across `supabase/functions/**/*.test.mjs` | **PASS** (`113/113` passed, `0` failed) |
| TypeScript static typecheck | `npm --prefix apps/web run typecheck` (`tsc --noEmit`) | **PASS** (`0` errors) |
| ESLint check | `npm --prefix apps/web run lint` (`eslint .`) | **PASS** (`0` errors, `0` warnings) |
| Production build | `npm --prefix apps/web run build` (Next.js `16.4.6`) | **PASS** (`56/56` routes; `/admin` static, 21 `/admin/*` dynamic) |
| DB constraints & RLS SQL tests | `database/tests/admin_gateway_test.sql` (CI-wired) | **BLOCKED (local)** — `psql` not installed locally; executes in GitHub Actions CI |
| Deno typecheck | `deno check supabase/functions/admin-gateway/index.ts` (CI-wired) | **BLOCKED (local)** — `deno` not installed locally; executes in GitHub Actions CI |

---

## 2. Live Production HTTP & Security Probes (`next start` on `http://127.0.0.1:3015`)

| Probe | Expected | Actual | Status |
| --- | --- | --- | --- |
| `GET /admin` | `200`, gateway UI rendered, no dashboard leakage | `200`, `has_gateway=True`, `leaks_dashboard=False` | **PASS** |
| `GET /admin/dashboard` (unauthenticated, no `ll_admin_gw`) | `307` redirect to `/admin` | `307`, `Location: /admin` | **PASS** |
| `POST /api/admin-gateway` `puzzle.create` (same-origin `Origin: http://127.0.0.1:3015`) | `200`, dynamic challenge without answer leaked | `200`, keys `['challenge_id', 'expires_at', 'hint', 'kind', 'options', 'prompt']`, `has_answer=False`, prompt `'Calculate: (16 + 5) − 2'` | **PASS** |
| `POST /api/admin-gateway` `puzzle.verify` (wrong answer) | `400`, decrements remaining attempts | `400`, `{"error":"Incorrect response. Please try again.","attempts_remaining":4}` | **PASS** |
| `POST /api/admin-gateway` `puzzle.verify` (correct answer `19`) | `200`, signed `puzzle_token` issued | `200`, `has_token=True` | **PASS** |
| `POST /api/admin-gateway` `puzzle.verify` (replayed `challenge_id`) | `400`, replay rejected | `400`, `{"error":"Challenge is invalid or already used. Request a new challenge."}` | **PASS** |
| `POST /api/admin-gateway` `auth.status` (unauthenticated) | `401` | `401`, `{"error":"Authentication session required."}` | **PASS** |
| `POST /api/admin-gateway` `puzzle.create` (cross-origin `Origin: https://evil.example`) | `403`, CSRF blocked | `403`, `{"error":"Cross-origin request rejected"}` | **PASS** |
| `POST /api/edge/admin` `dashboard.overview` (direct unauthenticated) | `401` | `401` | **PASS** |

---

## 3. All 18 Required Test Scenarios (Section 12)

| # | Scenario | Status | Evidence & Notes |
| --- | --- | --- | --- |
| 1 | Unauthenticated visitor accesses `/admin` | **PASS** | Live probe: `GET /admin` returned `200` showing dedicated gateway UI (`has_gateway=True`, `leaks_dashboard=False`). Verified visually at `1440×900` and `768×1024`. |
| 2 | Visitor fails the puzzle | **PASS** | Live probe: `puzzle.verify` with wrong answer returned `400` with `attempts_remaining: 4`. Unit test confirmed `verifyPuzzleAnswer` rejects wrong answers. |
| 3 | Visitor repeatedly attempts the puzzle | **PASS** | Live probe confirmed replay rejection (`400`) and attempt decrement. Unit test and `admin-gateway` enforce max `5` attempts per challenge and per-IP rate limits (`15` create / `20` verify per minute). |
| 4 | Visitor submits an incorrect security answer | **PASS (unit) / BLOCKED (live E2E)** | Unit tests verified `scrypt` mismatch rejection (`verifySecretVerifier` returns `false`), predictable-question denylist, and progressive temporary lockout (`5m → 15m → 30m → 60m` cap). Live hosted DB E2E awaits deployment of `admin_gateway_migration.sql` and `admin-gateway`. |
| 5 | Correct security answer with incorrect password | **BLOCKED (live E2E)** | Gateway enforces Stage 2 (`supabase.auth.signInWithPassword`) prior to Stage 3 (`question.verify`), returning generic invalid-credentials error. Full live credential test requires hosted test admin account + deployed gateway function. |
| 6 | Visitor uses an unverified account | **BLOCKED (live E2E)** | Email OTP (`otp.send`) requires `user.email_confirmed_at` non-null; live E2E requires hosted Supabase test account with unverified email. |
| 7 | Visitor attempts to access admin dashboard directly | **PASS** | Live probe: `GET /admin/dashboard` returned `307` → `/admin`; `POST /api/edge/admin` returned `401`. Also protected independently by `(console)/layout.tsx` server check and `admin` Edge Function `X-Admin-Gateway-Token` check. |
| 8 | Authenticated ordinary user accesses `/admin` | **BLOCKED (live E2E)** | Code enforces `admin_user_roles` check returning generic `403 "Administrative access denied."` (zero enumeration). SQL test `admin_gateway_test.sql` verifies `authenticated` role is denied access to all 5 gateway tables (CI-gated). Live browser test requires hosted test member account + deployed migration/functions. |
| 9 | Administrator has an expired session | **PASS (unit) / BLOCKED (live E2E)** | Unit test `gateway session validator checks revocation, expiry, idle timeout, and all 4 stages` verified `session_expired` (`120m` absolute TTL) and `session_idle_timeout` (`30m` inactivity). Live hosted E2E awaits deployment. |
| 10 | Administrator enters an incorrect TOTP code | **BLOCKED (live E2E)** | Uses native Supabase Auth MFA (`supabase.auth.mfa.challenge` + `verify`) requiring `aal === 'aal2'` JWT claim server-side. Requires hosted Supabase test admin with enrolled TOTP factor. |
| 11 | Administrator enters an expired email OTP | **BLOCKED (live E2E)** | Enforced by `expires_at` (`5m` TTL) and `platform_settings.admin_allow_email_otp = false` default. Requires hosted deployment + `RESEND_API_KEY` + `ADMIN_OTP_FROM_EMAIL`. |
| 12 | Administrator reuses an OTP | **BLOCKED (live E2E)** | Enforced by single-use `used_at` and invalidation of prior unused OTPs on resend (`invalidated_at`). Requires hosted deployment + `RESEND_API_KEY`. |
| 13 | Administrator attempts repeated MFA failures | **BLOCKED (live E2E)** | Email OTP enforces max `5` attempts per issued code; TOTP rate-limiting enforced by Supabase Auth. Requires hosted deployment. |
| 14 | Administrator uses a recovery code | **PASS (unit) / BLOCKED (live E2E)** | Unit test verified 10-code batch generation (`XXXX-XXXX-XXXX`), uniqueness, normalization, and `scrypt` verification. Live consumption (`used_at`, high-severity `security_events` alert, `needs_mfa_reenroll: true`) awaits hosted deployment. |
| 15 | Administrator loses authenticator access | **BLOCKED (live E2E)** | Recovery procedure documented in `docs/security/ADMIN_RECOVERY_PROCEDURE.md` (self-service recovery code or dual-control second Super Admin reset via `database/provision_second_super_admin.sql`). Requires hosted deployment to rehearse live. |
| 16 | Administrator is suspended | **BLOCKED (live E2E)** | Enforced by Supabase Auth active/non-banned status + unexpired `admin_user_roles` (`revoked_at is null`). Requires hosted deployment with a suspended test admin account. |
| 17 | Administrator attempts access after session revocation | **PASS (unit) / BLOCKED (live E2E)** | Unit test confirmed `evaluateGatewaySessionState` returns `session_revoked` when `revoked_at` is set. `session.revoke` clears `HttpOnly` `ll_admin_gw` cookie and revokes DB row. Live E2E awaits hosted deployment. |
| 18 | Administrator successfully completes all verification stages | **BLOCKED (live E2E)** | All 4 stages + `session.finalize` implemented and unit-tested (`incomplete_verification` rejected if `question_verified_at` or `mfa_verified_at` missing). Live E2E completion into `/admin/dashboard` awaits hosted deployment and seeded test Super Admin. |

---

## 4. Defects Found & Fixed During Testing

1. **Same-Origin Check False-Positive (`apps/web/app/api/admin-gateway/route.ts`):**
   - **Finding:** Visual inspection of the initial production screenshots (`1440×900` and `768×1024`) revealed a red `"Cross-origin request rejected"` banner on `/admin`. Comparing `request.headers.get('origin')` strictly against `request.nextUrl.origin` rejected legitimate browser calls from `http://127.0.0.1:3014` (and would similarly break behind reverse proxies where `Host`, `X-Forwarded-Host`, or `X-Forwarded-Proto` differs from `nextUrl.origin`).
   - **Fix:** Added `isAllowedSameOrigin(request)` allowing `request.nextUrl.origin`, `${proto}://${host}`, `${proto}://${x-forwarded-host}`, and valid `NEXT_PUBLIC_SITE_URL` origin, while still returning `403` with `Cache-Control: private, no-store, max-age=0` for untrusted cross-origin requests.
   - **Verification:** Re-ran live probe with explicit `Origin: http://127.0.0.1:3015` → `200` and `Origin: https://evil.example` → `403`; re-captured both screenshots with zero error banners and live randomized sequence puzzles rendered.

2. **Indefinite Spinner on Failed Puzzle Load (`apps/web/components/admin/AdminGateway.tsx`):**
   - **Finding:** Rendering `puzzleLoading || !puzzle` kept showing `"Generating dynamic challenge..."` even after loading completed with `puzzle === null`.
   - **Fix:** Split into three distinct UI states: loading spinner (`puzzleLoading`), retryable error fallback with a `Retry challenge` button (`!puzzle`), and active challenge (`puzzle`).

---

## 5. Visual & Environment Notes

- **Visual captures verified (production `next start`, post-fix):**
  - `1440×900` (`54.8 KB`): Clean LegaLens dark `#14261E` backdrop, `RESTRICTED ACCESS` badge, centered card with 4-step strip, live randomized sequence puzzle (`4, 11, 18, 25, ?`), zero error banner, zero clipping or overflow.
  - `768×1024` (`52.6 KB`): Responsive centered layout, live randomized sequence puzzle (`16, 19, 22, 25, ?`), crisp alignment and typography.
- **Dev-mode quirk observed (non-production):** On this workstation, Next.js `16.4.6` Turbopack `next dev` triggered a repeated `/manifest.webmanifest` recompile loop when headless Chrome loaded `/admin` (`gw-shot-dev.log`). Production `next start` showed zero recompiles, zero loops, and served `/admin` cleanly (`Ready in 1887ms`).
- **Windows headless Chrome width caveat:** Windows Chrome `--headless=new` clamps `--window-size` below ~`500px` (`390×844`, `375×667`), cropping the right edge of narrow mobile captures. Mobile verification below `500px` should be performed via real device or Playwright/DevTools device emulation on staging.

---

## 6. Next Steps to Unblock Hosted E2E Testing

1. Apply `database/admin_gateway_migration.sql` to staging Supabase (after `super_admin_rbac_migration.sql`).
2. Configure Edge Function secrets (`ADMIN_GATEWAY_SECRET`, and optionally `RESEND_API_KEY` + `ADMIN_OTP_FROM_EMAIL` only if enabling Email OTP fallback) and `ADMIN_GATEWAY_SECRET` in the Next.js hosting environment (matching value).
3. Deploy `supabase/functions/admin-gateway` (`--no-verify-jwt`) and redeploy `supabase/functions/admin`.
4. Provision a second Super Admin via `database/provision_second_super_admin.sql` before enabling strict enforcement in production.
5. Run Scenarios 4–6, 8–18 end-to-end against staging using dedicated test accounts (never production real user accounts) and verify all SQL/Deno checks pass in GitHub Actions CI.
