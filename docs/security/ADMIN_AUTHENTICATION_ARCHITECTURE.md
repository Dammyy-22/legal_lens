# LegaLens Super Admin Secure Access Gateway — Authentication Architecture

**Date:** 2026-12-29  
**Protected Entry Point:** `/admin` (gateway) → `/admin/dashboard` (and all 21 nested console routes)  
**Integration:** Built directly onto Next.js 16 App Router (`proxy.ts` + Route Group `(console)`), Supabase Auth + native TOTP MFA, existing granular RBAC (`public.admin_user_roles` / `admin_role_permissions`), and the `admin` Edge Function.

---

## 1. Multi-Layer Verification Sequence

```text
Visitor requests /admin/dashboard (or any /admin/* sub-route)
  │
  ▼  [proxy.ts + (console)/layout.tsx] Missing/invalid user OR HttpOnly `ll_admin_gw` cookie
Redirect 307 → /admin (Dedicated Secure Access Gateway)
  │
  ├─ Stage 1: Dynamic Security Puzzle (`puzzle.create` → `puzzle.verify`)
  │    Randomized math / sequence / accessible logic challenge (3-min TTL, max 5 attempts,
  │    single-use, HMAC-SHA256 answer hash stored server-side, rate-limited per masked IP).
  │    Returns short-lived signed `puzzle_token` (10-min TTL). Answer never leaves server.
  │
  ├─ Stage 2: Primary Administrator Authentication (`supabase.auth.signInWithPassword`)
  │    Standard Supabase Auth verified email/password + active (non-banned) account status.
  │    Followed by `auth.status`: checks `admin_user_roles` (`revoked_at is null`, unexpired).
  │    Non-admins receive generic HTTP 403 `"Administrative access denied."` (zero enumeration).
  │
  ├─ Stage 3: Custom Administrator Security Question (`question.enroll` / `question.verify`)
  │    Rejects predictable prompts (mother's maiden name, DOB, school, pet, football team, etc.).
  │    Normalizes answers (NFKC, lowercase, trimmed, collapsed whitespace) and hashes with
  │    memory-hard `scrypt` (`N=16384, r=8, p=1`, 16-byte random salt, 64-byte derived key).
  │    Changing an existing question requires `aal2` MFA. Progressive lockout: 5m → 15m → 30m → 60m.
  │
  ├─ Stage 4: Mandatory Multi-Factor Authentication
  │    Primary: TOTP Authenticator App (`supabase.auth.mfa`, JWT `aal === 'aal2'`).
  │    Fallback (off by default): Email OTP when `platform_settings.admin_allow_email_otp = true`.
  │    Emergency: Single-use recovery codes (10 per batch, `scrypt`-hashed, high-severity alert).
  │
  └─ Stage 5: Gateway Session Creation (`session.finalize` → HttpOnly `ll_admin_gw` cookie)
       Stores SHA-256 hash of opaque 256-bit token in `public.admin_gateway_sessions`.
       Absolute TTL: 120 minutes (configurable 15–480); Idle timeout: 30 minutes.
       Cookie attributes: `HttpOnly`, `SameSite=Lax`, `Secure` (production), `Path=/`.
```

---

## 2. Independent Server-Side Enforcement (Zero Bypass)
- **Next.js Edge Proxy (`apps/web/proxy.ts`):** Exact `/admin` renders the gateway; all `/admin/*` sub-routes require BOTH a valid Supabase user AND a valid HMAC-SHA256-signed `ll_admin_gw` cookie whose `uid` matches `user.id` and is unexpired.
- **Server Component Guard (`apps/web/app/admin/(console)/layout.tsx`):** Re-verifies both `getServerUser()` and `verifyAdminGatewayCookie()` on SSR before rendering `<AdminShell>`.
- **Same-Origin API Proxy (`apps/web/app/api/edge/[fn]/route.ts`):** Reads the `HttpOnly` cookie server-side and forwards its opaque token in `X-Admin-Gateway-Token` to `supabase/functions/admin`. Client JavaScript never sees the raw gateway token.
- **Edge Function Backend (`supabase/functions/admin/index.ts`):** Every privileged action (other than `me`) independently verifies `X-Admin-Gateway-Token` against `public.admin_gateway_sessions` (checking `user_id`, `revoked_at is null`, `expires_at > now()`, 30-min idle window, and all 4 stage timestamps) when the gateway table exists. Direct bypassed calls return `403 gateway_session_required` and log a high-severity `security_events` row.

---

## 3. Password/Answer Hashing Design Note (`scrypt` vs. Argon2id)
The gateway hashes custom security answers, email OTPs, and recovery codes using **prefix-versioned memory-hard `scrypt`** (`scrypt$16384$8$1$<saltHex>$<keyHex>`) via native `node:crypto` `scryptSync` + `timingSafeEqual`. `scrypt` runs natively without external WASM/binary dependencies across both Node 22 CI and Supabase Edge Runtime (Deno v2). Because the stored verifier is prefix-versioned, an `argon2id$...` verifier can be introduced as a drop-in upgrade without breaking existing records.

---

## 4. Database Isolation
All 5 gateway tables (`admin_gateway_challenges`, `admin_security_questions`, `admin_email_otps`, `admin_recovery_codes`, `admin_gateway_sessions`) have RLS enabled and explicit `REVOKE ALL FROM anon, authenticated`. Only `service_role` inside trusted Edge Functions can read or write them.
