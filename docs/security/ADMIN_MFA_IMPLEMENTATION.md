# LegaLens Super Admin — MFA Implementation Guide

**Date:** 2026-12-29  
**Policy:** Mandatory MFA for all Super Admin access through `/admin`.

---

## 1. Option A — Authenticator Application (TOTP, Primary Mandatory)
Implemented natively via **Supabase Auth MFA (`supabase.auth.mfa`)**, supporting Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden, Authy, and any RFC 6238 TOTP app.

- **Enrollment:** Triggered inside Stage 4 of `AdminGateway.tsx` (`supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'LegaLens Super Admin TOTP' })`) or under `/dashboard/settings`.
  - Displays QR code and copyable manual secret **strictly during enrollment**.
  - Requires immediate verification of the first 6-digit code (`challenge` + `verify`).
  - Secrets are encrypted and managed server-side by Supabase Auth — never stored in `public.*` tables or returned after enrollment.
- **Verification:** `challenge` + `verify` followed by `supabase.auth.refreshSession()` so the signed Supabase JWT carries `aal: "aal2"`.
- **Server-Side Enforcement:**
  - `admin-gateway` `session.finalize` with `mfa_method: 'totp'` strictly requires JWT `aal === 'aal2'`.
  - `admin` Edge Function enforces `aal === 'aal2'` on all actions in `SENSITIVE_ADMIN_ACTIONS` whenever `ADMIN_REQUIRE_MFA=true` OR `platform_settings.admin_require_mfa = true`.
- **Replay Protection:** Enforced by Supabase Auth's TOTP window validation on the server.

---

## 2. Option B — Email OTP Fallback (Policy-Gated, Default OFF)
- Controlled by `platform_settings.admin_allow_email_otp` (seeded `false`). Email OTP **cannot silently downgrade** mandatory TOTP while this setting is `false`.
- Requires:
  - Verified administrator email (`user.email_confirmed_at` non-null).
  - Server-side mail provider configured via `RESEND_API_KEY` and `ADMIN_OTP_FROM_EMAIL` (returns HTTP `503` if unset — never prints or leaks OTPs).
- Security controls:
  - Cryptographically secure 6-digit code via rejection sampling (zero modulo bias).
  - 5-minute TTL, single-use (`used_at`), max 5 verification attempts.
  - 60-second resend cooldown; issuing a new code invalidates all prior unused OTPs (`invalidated_at`).
  - Stored solely as a salted `scrypt` hash in `public.admin_email_otps`. Never logged.

---

## 3. Single-Use Recovery Codes
- Generated strictly on an `aal2`-verified session (`recovery.generate`).
- **10 codes per batch**, format `XXXX-XXXX-XXXX` (unambiguous uppercase alphabet excluding `0/O/1/I/L`).
- Previous unused batch is automatically revoked upon regeneration.
- Only salted `scrypt` hashes are stored in `public.admin_recovery_codes`.
- Plaintext codes are displayed **exactly once** upon generation with instructions to store offline.
- Using a recovery code marks it `used_at = now()`, writes a **high-severity `security_events` alert** (`admin_gateway_recovery_code_used`), and flags `needs_mfa_reenroll: true`.

---

## 4. Non-Logged Secrets Guarantee
Passwords, custom security answers, email OTP codes, TOTP secrets, recovery codes, and session tokens are **never** written to console logs, `admin_audit_events`, `security_events`, or error telemetry. `sanitizeGatewayLogMeta()` redacts matching keys defensively before insertion.
