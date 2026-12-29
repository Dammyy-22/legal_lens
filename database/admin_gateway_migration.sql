-- LegaLens Super Admin Secure Access Gateway Migration
-- Safe to re-run (idempotent). Apply after database/super_admin_rbac_migration.sql.
-- Rollback: database/rollbacks/admin_gateway_rollback.sql.
-- All 5 gateway tables are strictly service_role-only (zero anon/authenticated access).
-- Never stores plaintext secret answers, email OTPs, recovery codes, or raw session tokens.

-- ============================================================
-- 1. Dynamic Pre-Auth Security Challenges (single-use, expiring)
-- ============================================================

create table if not exists public.admin_gateway_challenges (
    id uuid primary key default gen_random_uuid(),
    challenge_type text not null check (challenge_type in ('math', 'sequence', 'logic')),
    answer_hash text not null check (char_length(answer_hash) >= 32),
    ip_hash text,
    attempts integer not null default 0 check (attempts >= 0),
    max_attempts integer not null default 5 check (max_attempts between 1 and 10),
    expires_at timestamptz not null,
    consumed_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_gateway_challenges_expires
    on public.admin_gateway_challenges (expires_at);

-- ============================================================
-- 2. Administrator Custom Security Questions (memory-hard scrypt hash)
-- ============================================================

create table if not exists public.admin_security_questions (
    user_id uuid primary key references auth.users(id) on delete cascade,
    question_prompt text not null check (char_length(question_prompt) between 10 and 200),
    answer_hash text not null check (char_length(answer_hash) >= 32),
    failed_attempts integer not null default 0 check (failed_attempts >= 0),
    locked_until timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- ============================================================
-- 3. Administrator Email OTPs (single-use, short TTL, hashed)
-- ============================================================

create table if not exists public.admin_email_otps (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    code_hash text not null check (char_length(code_hash) >= 32),
    attempts integer not null default 0 check (attempts >= 0),
    max_attempts integer not null default 5 check (max_attempts between 1 and 10),
    expires_at timestamptz not null,
    used_at timestamptz,
    invalidated_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_email_otps_user_created
    on public.admin_email_otps (user_id, created_at desc);

-- ============================================================
-- 4. Single-Use MFA Recovery Codes (hashed batch, one-time reveal)
-- ============================================================

create table if not exists public.admin_recovery_codes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    code_hash text not null check (char_length(code_hash) >= 32),
    batch_id uuid not null,
    used_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_recovery_codes_user_active
    on public.admin_recovery_codes (user_id)
    where used_at is null and revoked_at is null;

-- ============================================================
-- 5. Verified Super Admin Gateway Sessions (multi-stage proof)
-- ============================================================

create table if not exists public.admin_gateway_sessions (
    id uuid primary key default gen_random_uuid(),
    token_hash text not null unique check (char_length(token_hash) = 64),
    user_id uuid not null references auth.users(id) on delete cascade,
    puzzle_verified_at timestamptz not null,
    password_verified_at timestamptz not null,
    question_verified_at timestamptz not null,
    mfa_verified_at timestamptz not null,
    mfa_method text not null check (mfa_method in ('totp', 'email_otp', 'recovery_code')),
    ip_masked text,
    user_agent_hash text,
    last_activity_at timestamptz not null default now(),
    expires_at timestamptz not null,
    revoked_at timestamptz,
    revoke_reason text,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_gateway_sessions_user_created
    on public.admin_gateway_sessions (user_id, created_at desc);

-- ============================================================
-- 6. Strict RLS & Privilege Revocation (service_role only)
-- ============================================================

alter table public.admin_gateway_challenges enable row level security;
alter table public.admin_security_questions enable row level security;
alter table public.admin_email_otps enable row level security;
alter table public.admin_recovery_codes enable row level security;
alter table public.admin_gateway_sessions enable row level security;

revoke all on public.admin_gateway_challenges from anon, authenticated;
revoke all on public.admin_security_questions from anon, authenticated;
revoke all on public.admin_email_otps from anon, authenticated;
revoke all on public.admin_recovery_codes from anon, authenticated;
revoke all on public.admin_gateway_sessions from anon, authenticated;

-- ============================================================
-- 7. Seed Non-Secret Gateway Policy Keys in platform_settings
-- ============================================================

insert into public.platform_settings (key, category, value, description) values
    ('admin_allow_email_otp', 'security', 'false'::jsonb, 'Allow verified email OTP fallback when TOTP authenticator is unavailable (TOTP remains mandatory primary).'),
    ('admin_gateway_session_ttl_minutes', 'security', '120'::jsonb, 'Absolute lifetime in minutes for a verified Super Admin gateway session (15–480).')
on conflict (key) do nothing;
