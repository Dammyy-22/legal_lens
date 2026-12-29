# LegaLens Super Admin — Recovery & Lockout Procedure

**Date:** 2026-12-29  
**Principle:** Zero universal backdoors, zero authentication bypasses, zero silent MFA downgrades.

---

## 1. Progressive Temporary Lockout (Automated Protection)
- **Puzzle stage:** 5 attempts per challenge; 15 create / 20 verify requests per minute per masked IP.
- **Custom security question:** Temporary progressive lockout after 5 failed attempts (`5m → 15m → 30m → 60m cap`). Never permanently locks out an administrator account.
- **Email OTP:** 60s resend cooldown; max 5 attempts per issued code; prior codes invalidated on resend.
- **Expired/Idle Gateway Session:** Automatically invalidated after `30m` inactivity or `120m` absolute lifetime (configurable `15–480` minutes). Clicking **Lock admin gateway** or **Sign out** immediately revokes the DB session row and clears `ll_admin_gw`.

---

## 2. Administrator Loses Authenticator App (Self-Service with Recovery Code)
1. Complete Stage 1 (Challenge), Stage 2 (Email + Password), and Stage 3 (Custom Security Question) at `/admin`.
2. On Stage 4, select **Recovery** and enter one unused `XXXX-XXXX-XXXX` code from your offline backup.
3. The server validates the `scrypt` hash, consumes the code permanently (`used_at`), logs a **high-severity `security_events` alert**, and issues a verified session flagged `needs_mfa_reenroll: true`.
4. Immediately open `/dashboard/settings`, remove the lost TOTP factor, enroll your new authenticator app, and generate a fresh batch of 10 recovery codes (which revokes the old batch).

---

## 3. Lost Both Authenticator & All Recovery Codes (Dual-Control Platform Owner Recovery)
Requires an **independent second Super Admin** (provisioned via `database/provision_second_super_admin.sql`):
1. Verify the affected administrator's identity out-of-band (live video/phone verification + corporate confirmation).
2. Confirm no unauthorized session activity appears in `/admin/security` or `/admin/audit-logs`.
3. Second Super Admin revokes all active gateway sessions for the affected user in SQL Editor:
   ```sql
   update public.admin_gateway_sessions
      set revoked_at = now(), revoke_reason = 'verified_owner_recovery'
    where user_id = '<AFFECTED_USER_UUID>' and revoked_at is null;
   ```
4. Reset the affected user's Supabase TOTP factor via Supabase Dashboard → Authentication → Users (or Admin API) **after logging a documented reason in `admin_audit_events`**.
5. Affected administrator signs back into `/admin`, enrolls a fresh TOTP authenticator app, re-enrolls a fresh custom security question, and generates 10 new recovery codes.
6. Confirm the recovery event and audit trail in `/admin/security`.

---

## 4. Suspected Compromise / Emergency Revocation
1. Immediately ban/suspend the compromised account via `/admin/users` (or Supabase Dashboard).
2. Revoke all `admin_gateway_sessions` rows for that `user_id`.
3. Revoke unused `admin_recovery_codes` rows for that `user_id`.
4. Rotate `ADMIN_GATEWAY_SECRET` if token-signing compromise is suspected (invalidates all active `ll_admin_gw` cookies immediately).
5. Notify the remaining Super Admin(s) and preserve `admin_audit_events` & `security_events` for incident investigation.
