-- LegaLens Super Admin Console — Granular RBAC & Governance Migration
-- Apply after database/security_remediation_v3_migration.sql.
-- Safe to re-run (idempotent). Rollback: database/rollbacks/super_admin_rbac_rollback.sql.
-- DO NOT run directly on production without explicit approval and staging verification.

-- ============================================================
-- 1. Core RBAC Tables: roles, permissions, mappings, assignments
-- ============================================================

create table if not exists public.admin_roles (
    id uuid primary key default gen_random_uuid(),
    key text not null unique check (key ~ '^[a-z][a-z0-9_]{2,47}$'),
    name text not null check (char_length(name) between 2 and 80),
    description text not null default '',
    rank integer not null default 10 check (rank between 1 and 100),
    is_system boolean not null default false,
    is_protected boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.admin_permissions (
    key text primary key check (key ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
    category text not null check (char_length(category) between 2 and 40),
    description text not null,
    is_sensitive boolean not null default false,
    created_at timestamptz not null default now()
);

create table if not exists public.admin_role_permissions (
    role_id uuid not null references public.admin_roles(id) on delete cascade,
    permission_key text not null references public.admin_permissions(key) on delete cascade,
    granted_by uuid references auth.users(id) on delete set null,
    granted_at timestamptz not null default now(),
    primary key (role_id, permission_key)
);

create table if not exists public.admin_user_roles (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    role_id uuid not null references public.admin_roles(id) on delete restrict,
    assigned_by uuid references auth.users(id) on delete set null,
    reason text,
    assigned_at timestamptz not null default now(),
    expires_at timestamptz,
    revoked_at timestamptz,
    revoked_by uuid references auth.users(id) on delete set null,
    revoke_reason text
);

create unique index if not exists uq_admin_user_roles_active
    on public.admin_user_roles (user_id, role_id)
    where revoked_at is null;

create index if not exists idx_admin_user_roles_user_active
    on public.admin_user_roles (user_id)
    where revoked_at is null;

create index if not exists idx_admin_user_roles_role_active
    on public.admin_user_roles (role_id)
    where revoked_at is null;

-- ============================================================
-- 2. Immutable Administrative Audit Logs & Security Events
-- ============================================================

create table if not exists public.admin_audit_events (
    id uuid primary key default gen_random_uuid(),
    actor_id uuid references auth.users(id) on delete set null,
    actor_email text,
    actor_roles text[] not null default '{}',
    action text not null check (char_length(action) between 2 and 120),
    target_type text not null check (char_length(target_type) between 2 and 64),
    target_id text,
    outcome text not null default 'success' check (outcome in ('success', 'denied', 'failure')),
    reason text,
    request_id text,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_events_created
    on public.admin_audit_events (created_at desc);
create index if not exists idx_admin_audit_events_actor
    on public.admin_audit_events (actor_id, created_at desc);
create index if not exists idx_admin_audit_events_action
    on public.admin_audit_events (action, created_at desc);

create table if not exists public.security_events (
    id uuid primary key default gen_random_uuid(),
    severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
    event_type text not null check (char_length(event_type) between 2 and 100),
    actor_id uuid references auth.users(id) on delete set null,
    target_resource text,
    source_ip_masked text,
    action_attempted text not null,
    outcome text not null check (outcome in ('blocked', 'detected', 'allowed', 'failed')),
    investigation_status text not null default 'open' check (
        investigation_status in ('open', 'investigating', 'resolved', 'false_positive')
    ),
    resolution_notes text,
    resolved_by uuid references auth.users(id) on delete set null,
    resolved_at timestamptz,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists idx_security_events_status_created
    on public.security_events (investigation_status, created_at desc);
create index if not exists idx_security_events_severity_created
    on public.security_events (severity, created_at desc);

-- ============================================================
-- 3. Operational Governance Tables
-- ============================================================

create table if not exists public.admin_internal_notes (
    id uuid primary key default gen_random_uuid(),
    subject_user_id uuid not null references auth.users(id) on delete cascade,
    author_id uuid references auth.users(id) on delete set null,
    note text not null check (char_length(note) between 1 and 4000),
    category text not null default 'general' check (
        category in ('general', 'support', 'security', 'compliance', 'billing')
    ),
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_internal_notes_subject
    on public.admin_internal_notes (subject_user_id, created_at desc);

create table if not exists public.support_tickets (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete set null,
    subject text not null check (char_length(subject) between 3 and 200),
    description text not null check (char_length(description) between 1 and 8000),
    category text not null default 'general' check (
        category in ('general', 'account_recovery', 'bug', 'legal_content', 'privacy', 'billing', 'security')
    ),
    priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
    status text not null default 'open' check (
        status in ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')
    ),
    assigned_to uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_support_tickets_status_priority
    on public.support_tickets (status, priority, created_at desc);

create table if not exists public.support_ticket_messages (
    id uuid primary key default gen_random_uuid(),
    ticket_id uuid not null references public.support_tickets(id) on delete cascade,
    author_id uuid references auth.users(id) on delete set null,
    is_internal boolean not null default true,
    body text not null check (char_length(body) between 1 and 6000),
    created_at timestamptz not null default now()
);

create index if not exists idx_support_ticket_messages_ticket
    on public.support_ticket_messages (ticket_id, created_at asc);

-- Non-secret operational settings only — CHECK forbids secret-like keys.
create table if not exists public.platform_settings (
    key text primary key check (
        key ~ '^[a-z][a-z0-9_]{2,80}$'
        and key !~* '(secret|password|token|api_key|private_key|service_role|webhook_secret)'
    ),
    category text not null default 'general' check (
        category in ('general', 'branding', 'registration', 'uploads', 'ai_limits', 'notifications', 'security')
    ),
    value jsonb not null,
    description text not null default '',
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);

create table if not exists public.feature_flags (
    key text primary key check (key ~ '^[a-z][a-z0-9_]{2,80}$'),
    label text not null check (char_length(label) between 2 and 120),
    category text not null default 'core' check (
        category in ('core', 'ai', 'documents', 'research', 'compliance', 'governance', 'billing')
    ),
    enabled boolean not null default true,
    description text not null default '',
    rollout_notes text,
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);

create table if not exists public.admin_setting_history (
    id uuid primary key default gen_random_uuid(),
    setting_scope text not null check (
        setting_scope in ('platform_setting', 'feature_flag', 'ai_provider', 'ai_agent', 'role_permission')
    ),
    setting_key text not null check (char_length(setting_key) between 1 and 120),
    previous_value jsonb,
    new_value jsonb,
    changed_by uuid references auth.users(id) on delete set null,
    reason text,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_setting_history_scope_created
    on public.admin_setting_history (setting_scope, setting_key, created_at desc);

-- Non-secret AI provider metadata only (credentials live solely in Edge Function secrets).
create table if not exists public.ai_provider_configs (
    provider_id text primary key check (provider_id in ('openrouter', 'groq', 'gemini', 'unlimited_ocr', 'laws_africa')),
    display_name text not null,
    enabled boolean not null default true,
    priority integer not null default 10 check (priority between 1 and 100),
    default_model text,
    fallback_model text,
    daily_token_quota bigint check (daily_token_quota is null or daily_token_quota >= 0),
    rate_limit_per_min integer check (rate_limit_per_min is null or rate_limit_per_min between 1 and 10000),
    notes text,
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);

create table if not exists public.ai_agent_configs (
    agent_type text primary key check (
        agent_type in (
            'legal_research', 'legal_assistant', 'document_intelligence',
            'contract_review', 'legal_rights', 'scenario_analysis',
            'case_analysis', 'legal_drafting', 'citation_verification',
            'legal_compliance'
        )
    ),
    display_name text not null,
    enabled boolean not null default true,
    allowed_tools text[] not null default '{}',
    max_steps integer not null default 3 check (max_steps between 1 and 10),
    timeout_ms integer not null default 25000 check (timeout_ms between 1000 and 120000),
    token_budget integer not null default 16000 check (token_budget between 500 and 200000),
    model_override text,
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);

-- Two-person approval queue for high-risk actions.
create table if not exists public.admin_approval_requests (
    id uuid primary key default gen_random_uuid(),
    action_type text not null check (
        action_type in (
            'delete_super_admin',
            'modify_root_permissions',
            'disable_security_control',
            'high_value_refund',
            'bulk_operation',
            'emergency_access',
            'change_auth_settings'
        )
    ),
    target_resource text not null check (char_length(target_resource) between 2 and 240),
    payload jsonb not null default '{}'::jsonb,
    reason text not null check (char_length(reason) between 10 and 2000),
    requester_id uuid not null references auth.users(id) on delete cascade,
    status text not null default 'pending' check (
        status in ('pending', 'approved', 'rejected', 'cancelled', 'expired', 'executed')
    ),
    approver_id uuid references auth.users(id) on delete set null,
    decision_notes text,
    decided_at timestamptz,
    expires_at timestamptz not null default (now() + interval '24 hours'),
    created_at timestamptz not null default now(),
    constraint ck_approval_distinct_reviewer check (approver_id is null or approver_id <> requester_id)
);

create index if not exists idx_admin_approval_requests_status
    on public.admin_approval_requests (status, created_at desc);

-- NDPA 2023 privacy / DSAR / incident queue.
create table if not exists public.privacy_requests (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete set null,
    requester_email text,
    request_type text not null check (
        request_type in ('access', 'export', 'deletion', 'correction', 'complaint', 'incident')
    ),
    status text not null default 'received' check (
        status in ('received', 'verifying', 'in_progress', 'completed', 'rejected')
    ),
    due_date date,
    summary text not null check (char_length(summary) between 5 and 4000),
    resolution_notes text,
    assigned_to uuid references auth.users(id) on delete set null,
    completed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_privacy_requests_status
    on public.privacy_requests (status, due_date asc nulls last, created_at desc);

-- Backup verification metadata log (never stores credentials or dump contents).
create table if not exists public.backup_verification_logs (
    id uuid primary key default gen_random_uuid(),
    backup_label text not null check (char_length(backup_label) between 2 and 160),
    backup_type text not null default 'scheduled' check (
        backup_type in ('scheduled', 'manual', 'pitr_check', 'restore_drill')
    ),
    status text not null check (status in ('verified', 'warning', 'failed')),
    rpo_minutes integer check (rpo_minutes is null or rpo_minutes >= 0),
    rto_minutes integer check (rto_minutes is null or rto_minutes >= 0),
    notes text,
    recorded_by uuid references auth.users(id) on delete set null,
    verified_at timestamptz not null default now()
);

create index if not exists idx_backup_verification_logs_verified
    on public.backup_verification_logs (verified_at desc);

-- ============================================================
-- 4. Integrity & Security Triggers
-- ============================================================

-- 4a. Immutable audit log (reject UPDATE and DELETE).
create or replace function public.prevent_admin_audit_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    raise exception 'admin_audit_events is append-only and cannot be modified or deleted'
        using errcode = '42501';
end;
$$;

revoke all on function public.prevent_admin_audit_mutation() from public, anon, authenticated;
drop trigger if exists trg_prevent_admin_audit_mutation on public.admin_audit_events;
create trigger trg_prevent_admin_audit_mutation
    before update or delete on public.admin_audit_events
    for each row execute function public.prevent_admin_audit_mutation();

-- 4b. Protect system super_admin role from accidental deletion / demotion.
create or replace function public.protect_super_admin_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'DELETE' and old.is_protected then
        raise exception 'Protected system role % cannot be deleted', old.key using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.is_protected and (
        new.key is distinct from old.key
        or new.is_protected is distinct from old.is_protected
        or new.is_system is distinct from old.is_system
    ) then
        raise exception 'Protected system role % identity flags cannot be altered', old.key using errcode = '42501';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.protect_super_admin_role() from public, anon, authenticated;
drop trigger if exists trg_protect_super_admin_role on public.admin_roles;
create trigger trg_protect_super_admin_role
    before update or delete on public.admin_roles
    for each row execute function public.protect_super_admin_role();

-- 4c. Prevent removing or revoking the LAST active viable super_admin (race-safe advisory lock).
create or replace function public.prevent_last_super_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_super_role_id uuid;
    v_remaining integer;
    v_removing_active boolean := false;
begin
    select id into v_super_role_id from public.admin_roles where key = 'super_admin';
    if v_super_role_id is null or old.role_id <> v_super_role_id then
        return case when tg_op = 'DELETE' then old else new end;
    end if;

    if tg_op = 'DELETE' and old.revoked_at is null and (old.expires_at is null or old.expires_at > now()) then
        v_removing_active := true;
    elsif tg_op = 'UPDATE'
        and old.revoked_at is null
        and (old.expires_at is null or old.expires_at > now())
        and (
            new.revoked_at is not null
            or (new.expires_at is not null and new.expires_at <= now())
            or new.role_id <> old.role_id
        ) then
        v_removing_active := true;
    end if;

    if not v_removing_active then
        return case when tg_op = 'DELETE' then old else new end;
    end if;

    perform pg_advisory_xact_lock(hashtextextended('legallens:super_admin_floor', 0));
    select count(*)::integer
      into v_remaining
      from public.admin_user_roles ur
     where ur.role_id = v_super_role_id
       and ur.id <> old.id
       and ur.revoked_at is null
       and (ur.expires_at is null or ur.expires_at > now());

    if v_remaining < 1 then
        raise exception 'Cannot remove or revoke the last active Super Admin account'
            using errcode = '23514';
    end if;

    return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.prevent_last_super_admin_removal() from public, anon, authenticated;
drop trigger if exists trg_prevent_last_super_admin_removal on public.admin_user_roles;
create trigger trg_prevent_last_super_admin_removal
    before update or delete on public.admin_user_roles
    for each row execute function public.prevent_last_super_admin_removal();

-- ============================================================
-- 5. Helper Functions (RBAC evaluation)
-- ============================================================

create or replace function public.has_admin_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.admin_user_roles ur
        join public.admin_role_permissions rp on rp.role_id = ur.role_id
        where ur.user_id = auth.uid()
          and ur.revoked_at is null
          and (ur.expires_at is null or ur.expires_at > now())
          and rp.permission_key = p_permission
    );
$$;

create or replace function public.is_any_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.admin_user_roles ur
        where ur.user_id = auth.uid()
          and ur.revoked_at is null
          and (ur.expires_at is null or ur.expires_at > now())
    );
$$;

create or replace function public.get_my_admin_access()
returns table (
    roles text[],
    permissions text[]
)
language sql
stable
security definer
set search_path = public
as $$
    select
        coalesce((
            select array_agg(distinct r.key order by r.key)
            from public.admin_user_roles ur
            join public.admin_roles r on r.id = ur.role_id
            where ur.user_id = auth.uid()
              and ur.revoked_at is null
              and (ur.expires_at is null or ur.expires_at > now())
        ), '{}'::text[]),
        coalesce((
            select array_agg(distinct rp.permission_key order by rp.permission_key)
            from public.admin_user_roles ur
            join public.admin_role_permissions rp on rp.role_id = ur.role_id
            where ur.user_id = auth.uid()
              and ur.revoked_at is null
              and (ur.expires_at is null or ur.expires_at > now())
        ), '{}'::text[]);
$$;

revoke all on function public.has_admin_permission(text) from public, anon;
revoke all on function public.is_any_admin() from public, anon;
revoke all on function public.get_my_admin_access() from public, anon;
grant execute on function public.has_admin_permission(text) to authenticated, service_role;
grant execute on function public.is_any_admin() to authenticated, service_role;
grant execute on function public.get_my_admin_access() to authenticated, service_role;

-- ============================================================
-- 6. Strict RLS & Least-Privilege Grants
-- ============================================================
-- All administrative mutations flow through the trusted supabase/functions/admin Edge
-- Function using service_role after strict JWT + permission + audit checks. Direct
-- authenticated writes are denied across all governance tables.

alter table public.admin_roles enable row level security;
alter table public.admin_permissions enable row level security;
alter table public.admin_role_permissions enable row level security;
alter table public.admin_user_roles enable row level security;
alter table public.admin_audit_events enable row level security;
alter table public.security_events enable row level security;
alter table public.admin_internal_notes enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
alter table public.platform_settings enable row level security;
alter table public.feature_flags enable row level security;
alter table public.admin_setting_history enable row level security;
alter table public.ai_provider_configs enable row level security;
alter table public.ai_agent_configs enable row level security;
alter table public.admin_approval_requests enable row level security;
alter table public.privacy_requests enable row level security;
alter table public.backup_verification_logs enable row level security;

revoke all on public.admin_roles, public.admin_permissions, public.admin_role_permissions,
    public.admin_user_roles, public.admin_audit_events, public.security_events,
    public.admin_internal_notes, public.support_tickets, public.support_ticket_messages,
    public.platform_settings, public.feature_flags, public.admin_setting_history,
    public.ai_provider_configs, public.ai_agent_configs, public.admin_approval_requests,
    public.privacy_requests, public.backup_verification_logs
    from public, anon, authenticated;

grant all on public.admin_roles, public.admin_permissions, public.admin_role_permissions,
    public.admin_user_roles, public.admin_audit_events, public.security_events,
    public.admin_internal_notes, public.support_tickets, public.support_ticket_messages,
    public.platform_settings, public.feature_flags, public.admin_setting_history,
    public.ai_provider_configs, public.ai_agent_configs, public.admin_approval_requests,
    public.privacy_requests, public.backup_verification_logs
    to service_role;

-- Authenticated users may read ONLY public non-secret feature flags if needed by UI later.
grant select on public.feature_flags to authenticated;
drop policy if exists "Authenticated read feature flags" on public.feature_flags;
create policy "Authenticated read feature flags"
    on public.feature_flags for select to authenticated
    using (true);

-- Scoped read-only policies for RBAC holders inside Postgres (defense-in-depth).
grant select on public.admin_roles, public.admin_permissions, public.admin_role_permissions to authenticated;
drop policy if exists "Admins with roles.read read roles" on public.admin_roles;
create policy "Admins with roles.read read roles"
    on public.admin_roles for select to authenticated
    using (public.has_admin_permission('roles.read'));

drop policy if exists "Admins with roles.read read permissions" on public.admin_permissions;
create policy "Admins with roles.read read permissions"
    on public.admin_permissions for select to authenticated
    using (public.has_admin_permission('roles.read'));

drop policy if exists "Admins with roles.read read role permissions" on public.admin_role_permissions;
create policy "Admins with roles.read read role permissions"
    on public.admin_role_permissions for select to authenticated
    using (public.has_admin_permission('roles.read'));

grant select on public.admin_audit_events to authenticated;
drop policy if exists "Admins with audit_logs.read read audit log" on public.admin_audit_events;
create policy "Admins with audit_logs.read read audit log"
    on public.admin_audit_events for select to authenticated
    using (public.has_admin_permission('audit_logs.read'));

grant select on public.security_events to authenticated;
drop policy if exists "Admins with security.read read security events" on public.security_events;
create policy "Admins with security.read read security events"
    on public.security_events for select to authenticated
    using (public.has_admin_permission('security.read'));

-- ============================================================
-- 7. Expand rate_limit_events & RPC to include 'admin' action
-- ============================================================

do $$
declare
    con_name text;
begin
    for con_name in
        select c.conname
        from pg_constraint c
        where c.conrelid = 'public.rate_limit_events'::regclass
          and c.contype = 'c'
          and pg_get_constraintdef(c.oid) like '%action%'
    loop
        execute format('alter table public.rate_limit_events drop constraint %I', con_name);
    end loop;

    alter table public.rate_limit_events
        add constraint ck_rate_limit_events_action check (
            action in (
                'ask', 'search', 'review', 'draft',
                'document_upload', 'document_process', 'document_ask',
                'analyze_document', 'run_agent', 'legal_research',
                'delete_account', 'admin'
            )
        );
end $$;

create or replace function public.consume_rate_limit_for_user(
    p_user_id uuid,
    p_action text,
    p_max_requests integer,
    p_window_seconds integer
)
returns table (
    allowed boolean,
    remaining integer,
    retry_after_seconds integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
    v_window_start timestamptz;
    v_count integer;
    v_oldest timestamptz;
begin
    if p_user_id is null then
        raise exception 'User ID is required' using errcode = '22023';
    end if;

    if p_action is null or p_action not in (
        'ask', 'search', 'review', 'draft',
        'document_upload', 'document_process', 'document_ask',
        'analyze_document', 'run_agent', 'legal_research',
        'delete_account', 'admin'
    ) then
        raise exception 'Invalid rate limit action' using errcode = '22023';
    end if;

    if p_max_requests is null or p_max_requests < 1 or p_max_requests > 500
       or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
        raise exception 'Invalid rate limit parameters' using errcode = '22023';
    end if;

    v_window_start := now() - make_interval(secs => p_window_seconds);
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_action, 0));

    select count(*)::integer, min(e.created_at)
      into v_count, v_oldest
      from public.rate_limit_events e
     where e.user_id = p_user_id
       and e.action = p_action
       and e.created_at >= v_window_start;

    if v_count >= p_max_requests then
        return query select
            false,
            0,
            greatest(
                1,
                ceil(extract(epoch from (v_oldest + make_interval(secs => p_window_seconds) - now())))::integer
            );
        return;
    end if;

    insert into public.rate_limit_events (user_id, action, window_start, request_count, metadata)
    values (
        p_user_id,
        p_action,
        v_window_start,
        v_count + 1,
        jsonb_build_object('limit', p_max_requests, 'window_seconds', p_window_seconds)
    );

    return query select true, greatest(p_max_requests - v_count - 1, 0), 0;
end;
$$;

revoke all on function public.consume_rate_limit_for_user(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit_for_user(uuid, text, integer, integer) to service_role;

-- ============================================================
-- 8. Seed 8 Roles, 36 Granular Permissions & Least-Privilege Matrix
-- ============================================================

insert into public.admin_roles (key, name, description, rank, is_system, is_protected) values
    ('super_admin', 'Super Admin', 'Full platform governance, role protection, and root security authority.', 100, true, true),
    ('platform_admin', 'Platform Administrator', 'Manages general platform operations without root security authority.', 80, true, false),
    ('support_admin', 'User Support Administrator', 'Handles support tickets, account issues, and approved account actions.', 50, true, false),
    ('legal_content_admin', 'Legal Content Administrator', 'Manages legal sources, version verification, and lawyer directory records.', 60, true, false),
    ('finance_admin', 'Finance Administrator', 'Manages future subscription plans, billing records, and approved refunds.', 60, true, false),
    ('ai_admin', 'AI Administrator', 'Manages AI provider metadata, model routing, quotas, and AI agents.', 65, true, false),
    ('security_auditor', 'Security Auditor', 'Reviews security events, audit logs, and access posture (read-focused).', 55, true, false),
    ('read_only_admin', 'Read-Only Administrator', 'Views authorized operational summaries without modifying any records.', 20, true, false)
on conflict (key) do update set
    name = excluded.name,
    description = excluded.description,
    rank = excluded.rank,
    is_system = true,
    is_protected = (excluded.key = 'super_admin');

insert into public.admin_permissions (key, category, description, is_sensitive) values
    ('dashboard.read', 'overview', 'View administrative overview dashboard KPIs', false),
    ('users.read', 'users', 'List and inspect user account metadata', false),
    ('users.create', 'users', 'Invite or create user accounts', true),
    ('users.update', 'users', 'Update user notes or non-security metadata', false),
    ('users.suspend', 'users', 'Suspend or reactivate user accounts', true),
    ('users.delete', 'users', 'Initiate approved account deletion workflows', true),
    ('users.export', 'users', 'Export sanitized user directory CSV', true),
    ('roles.read', 'rbac', 'View roles, permissions, and admin assignments', false),
    ('roles.manage', 'rbac', 'Create/edit non-protected roles and assign/revoke them', true),
    ('permissions.manage', 'rbac', 'Modify role-permission mappings and root access', true),
    ('ai.read', 'ai', 'View AI providers, usage, quotas, and latency', false),
    ('ai.configure', 'ai', 'Update AI provider routing, priority, and quotas', true),
    ('ai.disable', 'ai', 'Enable or disable AI providers', true),
    ('agents.read', 'agents', 'View AI agents and run telemetry', false),
    ('agents.manage', 'agents', 'Enable/disable agents and configure bounds', true),
    ('legal_content.read', 'legal', 'View unverified/verified legal sources and versions', false),
    ('legal_content.create', 'legal', 'Add legal source or directory records', false),
    ('legal_content.update', 'legal', 'Review/reject legal versions and edit directory records', false),
    ('legal_content.publish', 'legal', 'Verify and publish legal source versions to all users', true),
    ('documents.read', 'documents', 'View document queue metadata and processing failures', false),
    ('documents.inspect', 'documents', 'Inspect private document content with recorded reason', true),
    ('billing.read', 'billing', 'View future subscription and transaction records', false),
    ('billing.manage', 'billing', 'Manage future subscription plans and billing records', true),
    ('refunds.approve', 'billing', 'Approve future refund requests', true),
    ('analytics.read', 'analytics', 'View platform usage and operational analytics', false),
    ('security.read', 'security', 'View security events and posture', false),
    ('security.manage', 'security', 'Update security event investigations and controls', true),
    ('audit_logs.read', 'audit', 'View immutable administrative audit logs', false),
    ('support.read', 'support', 'View support tickets and messages', false),
    ('support.manage', 'support', 'Update support tickets and post internal notes/replies', false),
    ('notifications.send', 'notifications', 'Send platform announcements and notifications', true),
    ('platform_settings.read', 'settings', 'View non-secret platform settings and feature flags', false),
    ('platform_settings.manage', 'settings', 'Modify platform settings and feature flags', true),
    ('integrations.manage', 'integrations', 'View and verify external integration posture', true),
    ('system_health.read', 'health', 'View live system health probes and error metrics', false),
    ('privacy_requests.manage', 'privacy', 'Manage NDPA 2023 DSAR, consent, and incident queues', true),
    ('approvals.manage', 'governance', 'Review and decide two-person approval requests', true),
    ('backups.read', 'backups', 'View backup verification logs and recovery posture', false),
    ('backups.manage', 'backups', 'Record backup verification and drill outcomes', true)
on conflict (key) do update set
    category = excluded.category,
    description = excluded.description,
    is_sensitive = excluded.is_sensitive;

-- Super Admin receives every permission.
insert into public.admin_role_permissions (role_id, permission_key)
select r.id, p.key
from public.admin_roles r
cross join public.admin_permissions p
where r.key = 'super_admin'
on conflict do nothing;

-- Role-specific least-privilege mappings.
with role_map(role_key, perm_key) as (
    values
        -- Platform Administrator (no root permissions.manage, no users.delete, no refunds.approve, no backups.manage)
        ('platform_admin', 'dashboard.read'),
        ('platform_admin', 'users.read'),
        ('platform_admin', 'users.update'),
        ('platform_admin', 'users.suspend'),
        ('platform_admin', 'roles.read'),
        ('platform_admin', 'ai.read'),
        ('platform_admin', 'agents.read'),
        ('platform_admin', 'legal_content.read'),
        ('platform_admin', 'documents.read'),
        ('platform_admin', 'analytics.read'),
        ('platform_admin', 'security.read'),
        ('platform_admin', 'audit_logs.read'),
        ('platform_admin', 'support.read'),
        ('platform_admin', 'support.manage'),
        ('platform_admin', 'notifications.send'),
        ('platform_admin', 'platform_settings.read'),
        ('platform_admin', 'platform_settings.manage'),
        ('platform_admin', 'system_health.read'),
        ('platform_admin', 'privacy_requests.manage'),
        ('platform_admin', 'backups.read'),
        -- User Support Administrator
        ('support_admin', 'dashboard.read'),
        ('support_admin', 'users.read'),
        ('support_admin', 'users.update'),
        ('support_admin', 'users.suspend'),
        ('support_admin', 'support.read'),
        ('support_admin', 'support.manage'),
        ('support_admin', 'privacy_requests.manage'),
        ('support_admin', 'documents.read'),
        -- Legal Content Administrator
        ('legal_content_admin', 'dashboard.read'),
        ('legal_content_admin', 'legal_content.read'),
        ('legal_content_admin', 'legal_content.create'),
        ('legal_content_admin', 'legal_content.update'),
        ('legal_content_admin', 'legal_content.publish'),
        ('legal_content_admin', 'documents.read'),
        ('legal_content_admin', 'analytics.read'),
        -- Finance Administrator
        ('finance_admin', 'dashboard.read'),
        ('finance_admin', 'billing.read'),
        ('finance_admin', 'billing.manage'),
        ('finance_admin', 'refunds.approve'),
        ('finance_admin', 'analytics.read'),
        ('finance_admin', 'users.read'),
        -- AI Administrator
        ('ai_admin', 'dashboard.read'),
        ('ai_admin', 'ai.read'),
        ('ai_admin', 'ai.configure'),
        ('ai_admin', 'ai.disable'),
        ('ai_admin', 'agents.read'),
        ('ai_admin', 'agents.manage'),
        ('ai_admin', 'analytics.read'),
        ('ai_admin', 'system_health.read'),
        ('ai_admin', 'integrations.manage'),
        -- Security Auditor (read-only over security, audit, RBAC, privacy, health)
        ('security_auditor', 'dashboard.read'),
        ('security_auditor', 'security.read'),
        ('security_auditor', 'audit_logs.read'),
        ('security_auditor', 'roles.read'),
        ('security_auditor', 'users.read'),
        ('security_auditor', 'system_health.read'),
        ('security_auditor', 'backups.read'),
        ('security_auditor', 'platform_settings.read'),
        ('security_auditor', 'ai.read'),
        ('security_auditor', 'agents.read'),
        -- Read-Only Administrator
        ('read_only_admin', 'dashboard.read'),
        ('read_only_admin', 'analytics.read'),
        ('read_only_admin', 'system_health.read'),
        ('read_only_admin', 'legal_content.read'),
        ('read_only_admin', 'ai.read'),
        ('read_only_admin', 'agents.read'),
        ('read_only_admin', 'platform_settings.read'),
        ('read_only_admin', 'backups.read')
)
insert into public.admin_role_permissions (role_id, permission_key)
select r.id, m.perm_key
from role_map m
join public.admin_roles r on r.key = m.role_key
on conflict do nothing;

-- ============================================================
-- 9. Seed Default Non-Secret Settings, Flags, Providers & 10 Agents
-- ============================================================

insert into public.platform_settings (key, category, value, description) values
    ('platform_name', 'branding', '"LegaLens"'::jsonb, 'Displayed product name across the platform.'),
    ('maintenance_mode', 'general', 'false'::jsonb, 'When true, non-admin users see a maintenance notice.'),
    ('registration_enabled', 'registration', 'true'::jsonb, 'Allow new user sign-ups.'),
    ('max_upload_bytes', 'uploads', '15728640'::jsonb, 'Maximum per-file upload size in bytes (15 MiB default).'),
    ('max_documents_per_user', 'uploads', '20'::jsonb, 'Per-account uploaded document quota.'),
    ('default_daily_token_limit', 'ai_limits', '100000'::jsonb, 'Default per-user daily AI token budget.'),
    ('admin_require_mfa', 'security', 'false'::jsonb, 'Require verified TOTP MFA (aal2) for privileged admin mutations.')
on conflict (key) do nothing;

insert into public.feature_flags (key, label, category, enabled, description) values
    ('ai_assistant', 'AI Legal Assistant', 'ai', true, 'Grounded conversational legal Q&A (/dashboard/ask).'),
    ('ai_agents', 'Specialized AI Agents', 'ai', true, '10 task-scoped AI agent workflows (/dashboard/agents).'),
    ('document_workspace', 'Document Workspace', 'documents', true, 'Private upload, Q&A, analysis, and comparison.'),
    ('document_generator', 'Document Generator', 'documents', true, '16 guided plain-language legal templates.'),
    ('case_law_research', 'Case Law Research', 'research', true, 'Indexed Nigerian court judgment lookup.'),
    ('business_compliance', 'NDPA 2023 Compliance', 'compliance', true, 'Self-assessment and starter compliance checklist.'),
    ('multilingual_modes', 'Nigerian Languages (PCM/YO/IG/HA)', 'ai', true, 'Non-English assistant response selector.'),
    ('payments_billing', 'Subscriptions & Payments', 'billing', false, 'Disabled until Paystack integration & webhooks are implemented.')
on conflict (key) do nothing;

insert into public.ai_provider_configs (provider_id, display_name, enabled, priority, default_model, fallback_model, daily_token_quota, rate_limit_per_min, notes) values
    ('openrouter', 'OpenRouter (ZDR Gateway)', true, 1, 'openai/gpt-4.1-mini', 'anthropic/claude-haiku-4.5', 1000000, 60, 'Primary gateway locked to zero-data-retention per request.'),
    ('groq', 'Groq (Optional Class A / Guard)', true, 2, 'openai/gpt-oss-120b', null, 500000, 30, 'Secondary inference; requires GROQ_ZDR_CONFIRMED=true for Class B/C data.'),
    ('gemini', 'Google Gemini API (Optional)', false, 3, 'gemini-2.5-flash', null, 500000, 30, 'Optional synthesis fallback; requires GEMINI_ZDR_CONFIRMED=true for Class B/C data.'),
    ('unlimited_ocr', 'Unlimited-OCR Gateway', true, 10, 'pymupdf-raster', null, null, 20, 'Self-hosted document OCR gateway for scanned PDFs and images.'),
    ('laws_africa', 'Laws.Africa Content API v3', false, 20, null, null, null, 30, 'Optional public Nigerian legislation lookup (Class A only).')
on conflict (provider_id) do nothing;

insert into public.ai_agent_configs (agent_type, display_name, enabled, allowed_tools, max_steps, timeout_ms, token_budget) values
    ('legal_research', 'Legal Research Agent', true, array['hybrid_corpus_search','citation_verifier','grounded_synthesis'], 3, 25000, 16000),
    ('legal_assistant', 'Legal Assistant Agent', true, array['safety_triage','hybrid_corpus_search','grounded_synthesis'], 3, 25000, 16000),
    ('document_intelligence', 'Document Intelligence Agent', true, array['owner_document_chunks','document_citation_guard'], 3, 30000, 20000),
    ('contract_review', 'Contract Review Agent', true, array['owner_document_chunks','hybrid_corpus_search','document_citation_guard'], 3, 35000, 24000),
    ('legal_rights', 'Legal Rights Agent', true, array['safety_triage','hybrid_corpus_search','grounded_synthesis'], 3, 25000, 16000),
    ('scenario_analysis', 'Scenario Analysis Agent', true, array['safety_triage','hybrid_corpus_search','grounded_synthesis'], 3, 30000, 20000),
    ('case_analysis', 'Case Analysis Agent', true, array['owner_matter_reader','hybrid_corpus_search','grounded_synthesis'], 3, 30000, 20000),
    ('legal_drafting', 'Legal Drafting Agent', true, array['template_validator','draft_leakage_guard'], 2, 25000, 16000),
    ('citation_verification', 'Citation Verification Agent', true, array['reference_extractor','deterministic_citation_matrix'], 2, 20000, 12000),
    ('legal_compliance', 'Legal Compliance Agent', true, array['compliance_rule_evaluator','hybrid_corpus_search'], 2, 25000, 16000)
on conflict (agent_type) do nothing;
