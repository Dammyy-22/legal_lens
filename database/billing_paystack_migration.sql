-- LegaLens Paystack Subscriptions & Billing Migration
-- Safe to re-run (idempotent). Apply after database/super_admin_rbac_migration.sql.
-- Rollback: database/rollbacks/billing_paystack_rollback.sql.
-- Never stores raw card PAN, CVV, PIN, or Paystack authorization tokens.

-- ============================================================
-- 1. Subscription Plans (authoritative server-side pricing)
-- ============================================================

create table if not exists public.subscription_plans (
    id uuid primary key default gen_random_uuid(),
    code text not null unique check (code ~ '^[a-z][a-z0-9_]{1,47}$'),
    name text not null check (char_length(name) between 2 and 80),
    description text not null default '',
    price_kobo bigint not null check (price_kobo >= 0),
    currency text not null default 'NGN' check (currency in ('NGN', 'USD', 'GHS', 'ZAR', 'KES')),
    billing_interval text not null default 'monthly' check (billing_interval in ('none', 'monthly', 'annually')),
    paystack_plan_code text,
    features jsonb not null default '[]'::jsonb,
    limits jsonb not null default '{}'::jsonb,
    status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- ============================================================
-- 2. User Subscriptions
-- ============================================================

create table if not exists public.user_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    plan_id uuid not null references public.subscription_plans(id) on delete restrict,
    paystack_customer_code text,
    paystack_subscription_code text unique,
    status text not null default 'pending' check (
        status in ('pending', 'active', 'past_due', 'non_renewing', 'cancelled', 'expired')
    ),
    current_period_start timestamptz,
    current_period_end timestamptz,
    cancelled_at timestamptz,
    expires_at timestamptz,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_user_subscriptions_user_status
    on public.user_subscriptions (user_id, status, created_at desc);
create index if not exists idx_user_subscriptions_customer_code
    on public.user_subscriptions (paystack_customer_code)
    where paystack_customer_code is not null;

-- ============================================================
-- 3. Payment Transactions (sanitized metadata only)
-- ============================================================

create table if not exists public.payment_transactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subscription_id uuid references public.user_subscriptions(id) on delete set null,
    plan_id uuid references public.subscription_plans(id) on delete restrict,
    reference text not null unique check (char_length(reference) between 8 and 120),
    paystack_transaction_id bigint unique,
    amount_kobo bigint not null check (amount_kobo > 0),
    currency text not null default 'NGN' check (currency in ('NGN', 'USD', 'GHS', 'ZAR', 'KES')),
    status text not null default 'initialized' check (
        status in ('initialized', 'pending', 'success', 'failed', 'abandoned', 'reversed', 'refunded')
    ),
    channel text,
    paid_at timestamptz,
    verified_at timestamptz,
    verification_source text check (
        verification_source is null or verification_source in ('verify_api', 'webhook', 'admin_verify')
    ),
    provider_metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_payment_transactions_user_created
    on public.payment_transactions (user_id, created_at desc);
create index if not exists idx_payment_transactions_status_created
    on public.payment_transactions (status, created_at desc);

-- ============================================================
-- 4. Payment Refunds (duplicate active refund protection)
-- ============================================================

create table if not exists public.payment_refunds (
    id uuid primary key default gen_random_uuid(),
    transaction_id uuid not null references public.payment_transactions(id) on delete restrict,
    amount_kobo bigint not null check (amount_kobo > 0),
    currency text not null default 'NGN' check (currency in ('NGN', 'USD', 'GHS', 'ZAR', 'KES')),
    reason text not null check (char_length(reason) between 5 and 1000),
    status text not null default 'pending' check (
        status in ('pending', 'processing', 'processed', 'failed', 'needs_approval', 'rejected')
    ),
    paystack_refund_reference text unique,
    initiated_by uuid references auth.users(id) on delete set null,
    approval_request_id uuid references public.admin_approval_requests(id) on delete set null,
    approved_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_payment_refunds_transaction
    on public.payment_refunds (transaction_id, created_at desc);
create unique index if not exists uq_payment_refunds_active_tx
    on public.payment_refunds (transaction_id)
    where status in ('pending', 'processing', 'needs_approval');

-- ============================================================
-- 5. Processed Webhook Events (idempotency & audit ledger)
-- ============================================================

create table if not exists public.payment_webhook_events (
    id uuid primary key default gen_random_uuid(),
    provider text not null default 'paystack' check (provider in ('paystack')),
    event_id text not null check (char_length(event_id) between 6 and 200),
    event_type text not null check (char_length(event_type) between 2 and 100),
    reference text,
    payload_hash text not null check (char_length(payload_hash) = 64),
    signature_valid boolean not null default false,
    processing_status text not null default 'received' check (
        processing_status in ('received', 'processed', 'ignored', 'failed', 'rejected_signature')
    ),
    error_message text,
    processed_at timestamptz,
    created_at timestamptz not null default now(),
    unique (provider, event_id)
);

create index if not exists idx_payment_webhook_events_ref
    on public.payment_webhook_events (reference)
    where reference is not null;
create index if not exists idx_payment_webhook_events_created
    on public.payment_webhook_events (created_at desc);

-- ============================================================
-- 6. Row Level Security (strict least-privilege)
-- ============================================================

alter table public.subscription_plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.payment_refunds enable row level security;
alter table public.payment_webhook_events enable row level security;

drop policy if exists "Active subscription plans are readable by authenticated users" on public.subscription_plans;
create policy "Active subscription plans are readable by authenticated users"
    on public.subscription_plans for select to authenticated
    using (status = 'active');

drop policy if exists "Users read own subscriptions" on public.user_subscriptions;
create policy "Users read own subscriptions"
    on public.user_subscriptions for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users read own payment transactions" on public.payment_transactions;
create policy "Users read own payment transactions"
    on public.payment_transactions for select to authenticated
    using (auth.uid() = user_id);

-- Explicit revocation of direct client writes; all billing mutations run via Edge Functions (service_role).
revoke insert, update, delete on public.subscription_plans from anon, authenticated;
revoke insert, update, delete on public.user_subscriptions from anon, authenticated;
revoke insert, update, delete on public.payment_transactions from anon, authenticated;
revoke all on public.payment_refunds from anon, authenticated;
revoke all on public.payment_webhook_events from anon, authenticated;

-- ============================================================
-- 7. Seed Proposed Subscription Plans (configurable; subject to founder pricing approval)
-- ============================================================

insert into public.subscription_plans (code, name, description, price_kobo, currency, billing_interval, features, limits, status, sort_order) values
    (
        'free',
        'Starter (Free)',
        'Explore verified Nigerian statutes and basic legal information.',
        0,
        'NGN',
        'none',
        '["Verified statutory search", "Basic AI legal Q&A", "Rights Centre guides"]'::jsonb,
        '{"daily_tokens": 25000, "max_documents": 3, "agent_runs_daily": 3}'::jsonb,
        'active',
        1
    ),
    (
        'individual_monthly',
        'Individual (Proposed)',
        'Expanded AI assistant, document workspace, and drafting templates for individuals.',
        500000,
        'NGN',
        'monthly',
        '["Expanded AI legal assistant", "Private document Q&A & analysis", "16 plain-language templates", "Priority statutory citations"]'::jsonb,
        '{"daily_tokens": 150000, "max_documents": 20, "agent_runs_daily": 20}'::jsonb,
        'active',
        2
    ),
    (
        'professional_monthly',
        'Professional (Proposed)',
        'Higher limits for legal researchers, practitioners, and power users.',
        1500000,
        'NGN',
        'monthly',
        '["All Individual features", "Higher AI token & document quotas", "All 10 specialized AI agents", "NDPA compliance workspace"]'::jsonb,
        '{"daily_tokens": 500000, "max_documents": 100, "agent_runs_daily": 80}'::jsonb,
        'active',
        3
    ),
    (
        'business_monthly',
        'Business / SME (Proposed)',
        'Dedicated quotas for SMEs managing contracts, compliance, and internal legal research.',
        4500000,
        'NGN',
        'monthly',
        '["All Professional features", "Contract review & comparison", "NDPA 2023 audit prep packs", "Priority support"]'::jsonb,
        '{"daily_tokens": 1500000, "max_documents": 250, "agent_runs_daily": 200}'::jsonb,
        'active',
        4
    )
on conflict (code) do nothing;
