-- LegalLens Platform Feature Expansion Migration
-- Apply after database/audit_hardening_v2_migration.sql. Safe to re-run (idempotent).

-- ============================================================
-- 1. Conversations: saved bookmark & language preference
-- ============================================================

alter table public.conversations
    add column if not exists is_saved boolean not null default false;

alter table public.conversations
    add column if not exists language text not null default 'en';

do $$
begin
    alter table public.conversations
        add constraint ck_conversations_language check (language in ('en', 'pcm', 'yo', 'ig', 'ha'));
exception
    when duplicate_object then null;
end $$;

create index if not exists idx_conversations_user_saved
    on public.conversations (user_id, is_saved, updated_at desc);

-- ============================================================
-- 2. Image upload support (PNG / JPEG) on user_documents & bucket
-- ============================================================

do $$
declare
    con_name text;
begin
    for con_name in
        select c.conname
        from pg_constraint c
        where c.conrelid = 'public.user_documents'::regclass
          and c.contype = 'c'
          and (
              pg_get_constraintdef(c.oid) like '%mime_type%'
              or c.conname = 'ck_user_documents_storage_path_exact'
          )
    loop
        execute format('alter table public.user_documents drop constraint %I', con_name);
    end loop;

    alter table public.user_documents
        add constraint ck_user_documents_mime_type check (
            mime_type in (
                'application/pdf',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'text/plain',
                'image/png',
                'image/jpeg'
            )
        );

    alter table public.user_documents
        add constraint ck_user_documents_storage_path_exact check (
            storage_path = owner_id::text || '/' || id::text || '.' ||
                case mime_type
                    when 'application/pdf' then 'pdf'
                    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'docx'
                    when 'image/png' then 'png'
                    when 'image/jpeg' then 'jpg'
                    else 'txt'
                end
        );
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'user-documents',
    'user-documents',
    false,
    15728640,
    array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain',
        'image/png',
        'image/jpeg'
    ]
)
on conflict (id) do update set
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- ============================================================
-- 3. Expand rate-limit actions & AI telemetry features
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
                'analyze_document', 'run_agent', 'legal_research'
            )
        );
end $$;

create or replace function public.consume_rate_limit(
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
    v_user_id uuid := auth.uid();
    v_window_start timestamptz;
    v_count integer;
    v_oldest timestamptz;
begin
    if v_user_id is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if p_action not in (
        'ask', 'search', 'review', 'draft',
        'document_upload', 'document_process', 'document_ask',
        'analyze_document', 'run_agent', 'legal_research'
    ) then
        raise exception 'Invalid rate limit action' using errcode = '22023';
    end if;

    if p_max_requests < 1 or p_max_requests > 500
       or p_window_seconds < 1 or p_window_seconds > 86400 then
        raise exception 'Invalid rate limit parameters' using errcode = '22023';
    end if;

    v_window_start := now() - make_interval(secs => p_window_seconds);

    perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_action, 0));

    select count(*)::integer, min(e.created_at)
      into v_count, v_oldest
      from public.rate_limit_events e
     where e.user_id = v_user_id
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
        v_user_id,
        p_action,
        v_window_start,
        v_count + 1,
        jsonb_build_object('limit', p_max_requests, 'window_seconds', p_window_seconds)
    );

    return query select true, greatest(p_max_requests - v_count - 1, 0), 0;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.consume_rate_limit(text, integer, integer) to authenticated;

do $$
declare
    con_name text;
begin
    for con_name in
        select c.conname
        from pg_constraint c
        where c.conrelid = 'public.ai_usage_events'::regclass
          and c.contype = 'c'
          and pg_get_constraintdef(c.oid) like '%feature%'
    loop
        execute format('alter table public.ai_usage_events drop constraint %I', con_name);
    end loop;

    alter table public.ai_usage_events
        add constraint ck_ai_usage_events_feature check (
            feature in (
                'ask', 'ask_user_document', 'draft_document', 'process_user_document',
                'analyze_document', 'run_agent', 'legal_research'
            )
        );
end $$;

create or replace function public.record_ai_usage(
    p_feature text,
    p_provider text,
    p_model text,
    p_prompt_tokens integer default 0,
    p_completion_tokens integer default 0,
    p_total_tokens integer default 0,
    p_status text default 'ok',
    p_fallback_used boolean default false,
    p_latency_ms integer default null,
    p_estimated_cost_usd numeric default 0
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user_id uuid := auth.uid();
    v_prompt integer := greatest(coalesce(p_prompt_tokens, 0), 0);
    v_completion integer := greatest(coalesce(p_completion_tokens, 0), 0);
    v_total integer := greatest(coalesce(p_total_tokens, v_prompt + v_completion), 0);
    v_latency integer := case when p_latency_ms is null then null else greatest(p_latency_ms, 0) end;
    v_cost numeric(10, 6) := greatest(coalesce(p_estimated_cost_usd, 0), 0);
begin
    if v_user_id is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if p_feature not in (
        'ask', 'ask_user_document', 'draft_document', 'process_user_document',
        'analyze_document', 'run_agent', 'legal_research'
    ) then
        raise exception 'Invalid AI feature' using errcode = '22023';
    end if;

    if p_status not in ('ok', 'error', 'blocked') then
        raise exception 'Invalid AI usage status' using errcode = '22023';
    end if;

    if p_provider is null or length(trim(p_provider)) not between 1 and 64 then
        raise exception 'Invalid AI provider' using errcode = '22023';
    end if;

    if p_model is null or length(trim(p_model)) not between 1 and 128 then
        raise exception 'Invalid AI model' using errcode = '22023';
    end if;

    if v_prompt > 1000000 or v_completion > 1000000 or v_total > 1000000 then
        raise exception 'Token counts out of bounds' using errcode = '22023';
    end if;

    if v_latency is not null and v_latency > 600000 then
        raise exception 'Latency out of bounds' using errcode = '22023';
    end if;

    if v_cost > 1000 then
        raise exception 'Estimated cost out of bounds' using errcode = '22023';
    end if;

    insert into public.ai_usage_events (
        user_id,
        feature,
        provider,
        model,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        status,
        fallback_used,
        latency_ms,
        estimated_cost_usd
    )
    values (
        v_user_id,
        p_feature,
        trim(p_provider),
        trim(p_model),
        v_prompt,
        v_completion,
        v_total,
        p_status,
        coalesce(p_fallback_used, false),
        v_latency,
        v_cost
    );
end;
$$;

revoke all on function public.record_ai_usage(text, text, text, integer, integer, integer, text, boolean, integer, numeric) from public, anon;
grant execute on function public.record_ai_usage(text, text, text, integer, integer, integer, text, boolean, integer, numeric) to authenticated;

-- ============================================================
-- 4. Legal Research: saved_searches & research_history
-- ============================================================

create table if not exists public.saved_searches (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null check (char_length(title) between 1 and 160),
    query text not null check (char_length(query) between 2 and 500),
    filters jsonb not null default '{}'::jsonb,
    alert_enabled boolean not null default false,
    last_checked_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_saved_searches_user_created
    on public.saved_searches (user_id, created_at desc);

alter table public.saved_searches enable row level security;
revoke all on public.saved_searches from public, anon, authenticated;
grant select, insert, update, delete on public.saved_searches to authenticated;
grant all on public.saved_searches to service_role;

drop policy if exists "Users manage their own saved searches" on public.saved_searches;
create policy "Users manage their own saved searches"
    on public.saved_searches for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

create table if not exists public.research_history (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    query text not null check (char_length(query) between 2 and 500),
    mode text not null default 'search' check (mode in ('search', 'case_law', 'amendments')),
    filters jsonb not null default '{}'::jsonb,
    result_count integer not null default 0 check (result_count >= 0),
    created_at timestamptz not null default now()
);

create index if not exists idx_research_history_user_created
    on public.research_history (user_id, created_at desc);

alter table public.research_history enable row level security;
revoke all on public.research_history from public, anon, authenticated;
grant select, insert, delete on public.research_history to authenticated;
grant all on public.research_history to service_role;

drop policy if exists "Users manage their own research history" on public.research_history;
create policy "Users manage their own research history"
    on public.research_history for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

-- ============================================================
-- 5. Document Intelligence: document_analyses & generated_documents
-- ============================================================

create table if not exists public.document_analyses (
    id uuid primary key default gen_random_uuid(),
    document_id uuid not null,
    owner_id uuid not null references auth.users(id) on delete cascade,
    analysis_type text not null check (
        analysis_type in ('summary', 'contract_review', 'clauses', 'risks', 'missing_clauses', 'comparison')
    ),
    compared_document_id uuid,
    summary_text text not null,
    result_json jsonb not null default '{}'::jsonb,
    citations jsonb not null default '[]'::jsonb,
    is_uncertain boolean not null default false,
    created_at timestamptz not null default now(),
    foreign key (document_id, owner_id)
        references public.user_documents(id, owner_id) on delete cascade,
    foreign key (compared_document_id, owner_id)
        references public.user_documents(id, owner_id) on delete set null
);

create index if not exists idx_document_analyses_doc_owner
    on public.document_analyses (document_id, owner_id, created_at desc);

alter table public.document_analyses enable row level security;
revoke all on public.document_analyses from public, anon, authenticated;
grant select, delete on public.document_analyses to authenticated;
grant all on public.document_analyses to service_role;

drop policy if exists "Owners read or delete their document analyses" on public.document_analyses;
create policy "Owners read or delete their document analyses"
    on public.document_analyses for select to authenticated
    using (owner_id = auth.uid());

drop policy if exists "Owners delete their document analyses" on public.document_analyses;
create policy "Owners delete their document analyses"
    on public.document_analyses for delete to authenticated
    using (owner_id = auth.uid());

create table if not exists public.generated_documents (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    template_type text not null check (char_length(template_type) between 1 and 80),
    title text not null check (char_length(title) between 1 and 180),
    inputs jsonb not null default '{}'::jsonb,
    missing_fields jsonb not null default '[]'::jsonb,
    clause_notes jsonb not null default '[]'::jsonb,
    content text not null,
    jurisdiction text not null default 'Nigeria' check (char_length(jurisdiction) between 1 and 100),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_generated_documents_owner_created
    on public.generated_documents (owner_id, created_at desc);

alter table public.generated_documents enable row level security;
revoke all on public.generated_documents from public, anon, authenticated;
grant select, insert, update, delete on public.generated_documents to authenticated;
grant all on public.generated_documents to service_role;

drop policy if exists "Owners manage their generated documents" on public.generated_documents;
create policy "Owners manage their generated documents"
    on public.generated_documents for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

-- ============================================================
-- 6. Case & Matter Expansion: notes, timeline, evidence/documents
-- ============================================================

create table if not exists public.legal_matter_notes (
    id uuid primary key default gen_random_uuid(),
    matter_id uuid not null,
    owner_id uuid not null references auth.users(id) on delete cascade,
    title text not null check (char_length(title) between 1 and 160),
    content text not null check (char_length(content) between 1 and 8000),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    foreign key (matter_id, owner_id)
        references public.legal_matters(id, owner_id) on delete cascade
);

create index if not exists idx_legal_matter_notes_matter_owner
    on public.legal_matter_notes (matter_id, owner_id, created_at desc);

alter table public.legal_matter_notes enable row level security;
revoke all on public.legal_matter_notes from public, anon, authenticated;
grant select, insert, update, delete on public.legal_matter_notes to authenticated;
grant all on public.legal_matter_notes to service_role;

drop policy if exists "Owners manage notes in their legal matters" on public.legal_matter_notes;
create policy "Owners manage notes in their legal matters"
    on public.legal_matter_notes for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

create table if not exists public.legal_matter_timeline (
    id uuid primary key default gen_random_uuid(),
    matter_id uuid not null,
    owner_id uuid not null references auth.users(id) on delete cascade,
    event_date date not null,
    title text not null check (char_length(title) between 1 and 180),
    description text,
    event_type text not null default 'milestone' check (
        event_type in ('filing', 'hearing', 'deadline', 'correspondence', 'evidence', 'milestone', 'other')
    ),
    created_at timestamptz not null default now(),
    foreign key (matter_id, owner_id)
        references public.legal_matters(id, owner_id) on delete cascade
);

create index if not exists idx_legal_matter_timeline_matter_date
    on public.legal_matter_timeline (matter_id, owner_id, event_date asc);

alter table public.legal_matter_timeline enable row level security;
revoke all on public.legal_matter_timeline from public, anon, authenticated;
grant select, insert, update, delete on public.legal_matter_timeline to authenticated;
grant all on public.legal_matter_timeline to service_role;

drop policy if exists "Owners manage timeline in their legal matters" on public.legal_matter_timeline;
create policy "Owners manage timeline in their legal matters"
    on public.legal_matter_timeline for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

create table if not exists public.legal_matter_documents (
    matter_id uuid not null,
    document_id uuid not null,
    owner_id uuid not null references auth.users(id) on delete cascade,
    role text not null default 'evidence' check (role in ('evidence', 'contract', 'pleading', 'correspondence', 'other')),
    notes text,
    created_at timestamptz not null default now(),
    primary key (matter_id, document_id),
    foreign key (matter_id, owner_id)
        references public.legal_matters(id, owner_id) on delete cascade,
    foreign key (document_id, owner_id)
        references public.user_documents(id, owner_id) on delete cascade
);

create index if not exists idx_legal_matter_documents_owner
    on public.legal_matter_documents (owner_id, matter_id);

alter table public.legal_matter_documents enable row level security;
revoke all on public.legal_matter_documents from public, anon, authenticated;
grant select, insert, delete on public.legal_matter_documents to authenticated;
grant all on public.legal_matter_documents to service_role;

drop policy if exists "Owners manage document links in their legal matters" on public.legal_matter_documents;
create policy "Owners manage document links in their legal matters"
    on public.legal_matter_documents for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

-- ============================================================
-- 7. AI Agent Runs
-- ============================================================

create table if not exists public.agent_runs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    agent_type text not null check (
        agent_type in (
            'legal_research',
            'legal_assistant',
            'document_intelligence',
            'contract_review',
            'legal_rights',
            'scenario_analysis',
            'case_analysis',
            'legal_drafting',
            'citation_verification',
            'legal_compliance'
        )
    ),
    title text not null check (char_length(title) between 1 and 180),
    input_payload jsonb not null default '{}'::jsonb,
    steps jsonb not null default '[]'::jsonb,
    output_text text not null,
    structured_output jsonb not null default '{}'::jsonb,
    citations jsonb not null default '[]'::jsonb,
    status text not null default 'completed' check (status in ('completed', 'failed', 'blocked', 'uncertain')),
    provider text,
    model text,
    total_tokens integer not null default 0 check (total_tokens >= 0),
    latency_ms integer check (latency_ms is null or latency_ms >= 0),
    created_at timestamptz not null default now()
);

create index if not exists idx_agent_runs_user_created
    on public.agent_runs (user_id, created_at desc);

alter table public.agent_runs enable row level security;
revoke all on public.agent_runs from public, anon, authenticated;
grant select, delete on public.agent_runs to authenticated;
grant all on public.agent_runs to service_role;

drop policy if exists "Users read their own agent runs" on public.agent_runs;
create policy "Users read their own agent runs"
    on public.agent_runs for select to authenticated
    using (user_id = auth.uid());

drop policy if exists "Users delete their own agent runs" on public.agent_runs;
create policy "Users delete their own agent runs"
    on public.agent_runs for delete to authenticated
    using (user_id = auth.uid());

-- ============================================================
-- 8. Business Compliance (NDPA 2023 Assessments & Checklists)
-- ============================================================

create table if not exists public.compliance_assessments (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    organization_name text not null check (char_length(organization_name) between 1 and 160),
    sector text not null check (char_length(sector) between 1 and 100),
    handles_sensitive_data boolean not null default false,
    processes_cross_border boolean not null default false,
    data_subject_volume text not null default 'under_1000' check (
        data_subject_volume in ('under_1000', '1000_to_10000', 'over_10000')
    ),
    answers jsonb not null default '{}'::jsonb,
    score integer not null check (score between 0 and 100),
    risk_tier text not null check (risk_tier in ('low', 'moderate', 'high')),
    findings jsonb not null default '[]'::jsonb,
    recommendations jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists idx_compliance_assessments_owner_created
    on public.compliance_assessments (owner_id, created_at desc);

alter table public.compliance_assessments enable row level security;
revoke all on public.compliance_assessments from public, anon, authenticated;
grant select, insert, delete on public.compliance_assessments to authenticated;
grant all on public.compliance_assessments to service_role;

drop policy if exists "Owners manage their compliance assessments" on public.compliance_assessments;
create policy "Owners manage their compliance assessments"
    on public.compliance_assessments for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

create table if not exists public.compliance_checklist_items (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    framework text not null default 'NDPA 2023' check (char_length(framework) between 1 and 80),
    category text not null check (char_length(category) between 1 and 80),
    title text not null check (char_length(title) between 1 and 180),
    description text,
    status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'not_applicable')),
    due_date date,
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_compliance_checklist_owner_due
    on public.compliance_checklist_items (owner_id, status, due_date asc);

alter table public.compliance_checklist_items enable row level security;
revoke all on public.compliance_checklist_items from public, anon, authenticated;
grant select, insert, update, delete on public.compliance_checklist_items to authenticated;
grant all on public.compliance_checklist_items to service_role;

drop policy if exists "Owners manage their compliance checklist items" on public.compliance_checklist_items;
create policy "Owners manage their compliance checklist items"
    on public.compliance_checklist_items for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

-- ============================================================
-- 9. Verified Legal Professional Directory & Consultation Requests
-- ============================================================

create table if not exists public.legal_professionals (
    id uuid primary key default gen_random_uuid(),
    full_name text not null check (char_length(full_name) between 2 and 160),
    firm_name text,
    practice_areas text[] not null default '{}',
    state text not null check (char_length(state) between 2 and 80),
    city text,
    nba_enrolment_ref text,
    bio text,
    consultation_modes text[] not null default array['video', 'in_person']::text[],
    verified boolean not null default false,
    verified_by text,
    verified_at timestamptz,
    active boolean not null default true,
    created_at timestamptz not null default now()
);

create index if not exists idx_legal_professionals_verified_state
    on public.legal_professionals (verified, active, state);

alter table public.legal_professionals enable row level security;
revoke all on public.legal_professionals from public, anon, authenticated;
grant select on public.legal_professionals to authenticated;
grant all on public.legal_professionals to service_role;

drop policy if exists "Verified active legal professionals are readable" on public.legal_professionals;
create policy "Verified active legal professionals are readable"
    on public.legal_professionals for select to authenticated
    using (
        (verified = true and active = true)
        or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    );

drop policy if exists "Admins manage legal professionals" on public.legal_professionals;
create policy "Admins manage legal professionals"
    on public.legal_professionals for all to authenticated
    using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
    with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create table if not exists public.consultation_requests (
    id uuid primary key default gen_random_uuid(),
    requester_id uuid not null references auth.users(id) on delete cascade,
    professional_id uuid not null references public.legal_professionals(id) on delete cascade,
    matter_id uuid references public.legal_matters(id) on delete set null,
    preferred_date date not null,
    preferred_mode text not null default 'video' check (preferred_mode in ('video', 'phone', 'in_person')),
    summary text not null check (char_length(summary) between 10 and 2000),
    status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'cancelled')),
    created_at timestamptz not null default now()
);

create index if not exists idx_consultation_requests_requester
    on public.consultation_requests (requester_id, created_at desc);

alter table public.consultation_requests enable row level security;
revoke all on public.consultation_requests from public, anon, authenticated;
grant select, insert, update, delete on public.consultation_requests to authenticated;
grant all on public.consultation_requests to service_role;

drop policy if exists "Requesters manage their own consultation requests" on public.consultation_requests;
create policy "Requesters manage their own consultation requests"
    on public.consultation_requests for all to authenticated
    using (requester_id = auth.uid())
    with check (requester_id = auth.uid());

-- ============================================================
-- 10. Notifications & Notification Preferences
-- ============================================================

create table if not exists public.user_notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    category text not null check (
        category in ('deadline', 'compliance', 'legislation', 'saved_search', 'document', 'system')
    ),
    title text not null check (char_length(title) between 1 and 180),
    body text not null check (char_length(body) between 1 and 1000),
    link_href text,
    read_at timestamptz,
    source_ref text,
    created_at timestamptz not null default now()
);

create index if not exists idx_user_notifications_user_created
    on public.user_notifications (user_id, read_at, created_at desc);

create unique index if not exists uq_user_notifications_user_source_ref
    on public.user_notifications (user_id, source_ref)
    where source_ref is not null;

alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from public, anon, authenticated;
grant select, insert, update, delete on public.user_notifications to authenticated;
grant all on public.user_notifications to service_role;

drop policy if exists "Users manage their own notifications" on public.user_notifications;
create policy "Users manage their own notifications"
    on public.user_notifications for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

create table if not exists public.notification_preferences (
    user_id uuid primary key references auth.users(id) on delete cascade,
    regulatory_alerts boolean not null default true,
    legislation_updates boolean not null default true,
    saved_search_alerts boolean not null default true,
    deadline_reminders boolean not null default true,
    compliance_reminders boolean not null default true,
    document_reminders boolean not null default true,
    updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;

drop policy if exists "Users manage their own notification preferences" on public.notification_preferences;
create policy "Users manage their own notification preferences"
    on public.notification_preferences for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
