# LegalLens — Payment & Webhook Security Report

**Categories Covered:** **V** (Webhook Security), **W** (Payment Verification)  
**Assessment Date:** 2026-12-21  

---

## 1. Status Verdict

| Category | Status | Score (0–5) | Evidence |
|---|---|---:|---|
| **V. Webhook Security** | **NOT IMPLEMENTED** | **N/A** (Excluded from score denominator) | Zero inbound webhook endpoints exist across `apps/web/`, `supabase/functions/`, `database/`, and `services/`. |
| **W. Payment Verification** | **NOT IMPLEMENTED** | **N/A** (Excluded from score denominator) | Zero Paystack, Stripe, Flutterwave, billing, checkout, subscription, or entitlement tables/code exist anywhere in the repository. |

---

## 2. Repository Verification Evidence

- Repository-wide `git grep` across `apps/web/`, `supabase/functions/`, `database/`, and `services/` for `paystack`, `stripe`, `flutterwave`, `webhook`, `checkout`, `billing`, `subscription` returned **zero application implementations**.
- Matches for `payment`/`invoice`/`stripe` occurred only in:
  1. Legal drafting template field labels and contract-review prompts (e.g., `supabase/functions/draft-document/logic.mjs:83,161`, `analyze-document/logic.mjs:10`, `apps/web/app/dashboard/drafting/page.tsx:82`).
  2. Reference documentation inside `.agents/skills/supabase-server/SKILL.md`.
  3. Ingested Nigerian statutory text (e.g., Road Traffic Law fines, FRSC uniform stripes).
- **No external payments or webhooks were triggered during testing.**

---

## 3. Mandatory Security Controls Required Before Future Implementation

When Paystack / billing / webhooks are introduced in future phases, enforce the following before launch:
1. **Webhook Signature Verification:** Verify raw request body HMAC-SHA512 (Paystack `x-paystack-signature`) or provider signature header using constant-time comparison (`crypto.timingSafeEqual`). Reject unsigned or invalid requests with `401`.
2. **Dedicated Edge Config:** Only set `verify_jwt = false` in `supabase/config.toml` for the specific verified webhook endpoint — never globally.
3. **Replay & Idempotency Protection:** Persist processed `event.id` / transaction `reference` in a `UNIQUE`-constrained table; ignore duplicate deliveries idempotently (`200 OK`). Enforce timestamp freshness where supported.
4. **Server-Side Verification Authority:** Never trust frontend callback parameters or redirect URLs as proof of payment. Always call the provider's server-side verify API (e.g., `GET https://api.paystack.co/transaction/verify/:reference`) and assert exact `status === 'success'`, exact integer `amount` in kobo matching server-side plan catalog, exact `currency === 'NGN'`, and matching `user_id` ownership.
5. **Entitlement RLS:** Store plans/entitlements in a `service_role`-write-only table; users may only `SELECT` their own subscription status.
6. **Sandbox Testing:** Use Paystack test keys and mocked webhook payloads in staging CI before any live charge.
