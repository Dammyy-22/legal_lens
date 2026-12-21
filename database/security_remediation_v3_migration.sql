-- Security & integrity remediation migration v3 (2026-12-21 assessment).
-- Apply after database/platform_expansion_migration.sql. Safe to re-run (idempotent).
-- Addresses: LL-CRIT-01, LL-HIGH-01, LL-HIGH-02, LL-HIGH-03, LL-HIGH-04, LL-HIGH-05,
--            LL-HIGH-06, LL-HIGH-07, LL-MED-05, LL-MED-09, LL-MED-11, LL-MED-12,
--            LL-MED-13, LL-MED-14, LL-MED-15, LL-LOW-05, LL-LOW-06.

-- ============================================================
-- 1. LL-CRIT-01: Fix SECURITY DEFINER role check in enforce_user_document_quota()
-- ============================================================
-- Inside a SECURITY DEFINER function, current_user is always the function owner (postgres),
-- never the caller (service_role). Inspect request JWT role / active session role instead.

create or replace function public.enforce_user_document_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    document_total integer;
    v_is_service boolean;
begin
    if new.owner_id is null then
        raise exception 'Document owner is required' using errcode = '42501';
    end if;

    v_is_service := coalesce(auth.jwt() ->> 'role', '') = 'service_role'
        or current_setting('role', true) = 'service_role'
        or (auth.uid() is null and coalesce(current_setting('role', true), '') in ('postgres', 'supabase_admin'));

    if not v_is_service and (auth.uid() is null or new.owner_id <> auth.uid()) then
        raise exception 'Document owner must match the authenticated user' using errcode = '42501';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 0));
    select count(*)
      into document_total
      from public.user_documents
     where owner_id = new.owner_id;

    if document_total >= 20 then
        raise exception 'Document storage quota exceeded' using errcode = '54000';
    end if;
    return new;
end;
$$;

revoke all on function public.enforce_user_document_quota() from public, anon, authenticated;

-- ============================================================
-- 2. LL-HIGH-01 & LL-HIGH-02: Lock down rate limiting & AI usage RPCs to service_role
-- ============================================================

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.record_ai_usage(text, text, text, integer, integer, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.record_ai_usage(text, text, text, integer, integer, integer, text, boolean, integer, numeric) from public, anon, authenticated;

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
        'delete_account'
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

create or replace function public.record_ai_usage_for_user(
    p_user_id uuid,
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
    v_prompt integer := greatest(coalesce(p_prompt_tokens, 0), 0);
    v_completion integer := greatest(coalesce(p_completion_tokens, 0), 0);
    v_total integer := greatest(coalesce(p_total_tokens, v_prompt + v_completion), 0);
    v_latency integer := case when p_latency_ms is null then null else greatest(p_latency_ms, 0) end;
    v_cost numeric(10, 6) := greatest(coalesce(p_estimated_cost_usd, 0), 0);
begin
    if p_user_id is null then
        raise exception 'User ID is required' using errcode = '22023';
    end if;

    if p_feature is null or p_feature not in (
        'ask', 'ask_user_document', 'draft_document', 'process_user_document',
        'analyze_document', 'run_agent', 'legal_research'
    ) then
        raise exception 'Invalid AI feature' using errcode = '22023';
    end if;

    if p_status is null or p_status not in ('ok', 'error', 'blocked') then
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
        p_user_id,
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

revoke all on function public.record_ai_usage_for_user(uuid, text, text, text, integer, integer, integer, text, boolean, integer, numeric) from public, anon, authenticated;
grant execute on function public.record_ai_usage_for_user(uuid, text, text, text, integer, integer, integer, text, boolean, integer, numeric) to service_role;

-- Switch check_ai_token_budget to bigint & guard NULL daily limit (prevents INT4 overflow bypass)
drop function if exists public.check_ai_token_budget(integer);
create or replace function public.check_ai_token_budget(
    p_daily_limit integer default 100000
)
returns table (
    allowed boolean,
    used_tokens bigint,
    remaining_tokens bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_user_id uuid := auth.uid();
    v_day_start timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
    v_used bigint;
begin
    if v_user_id is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if p_daily_limit is null or p_daily_limit < 1000 or p_daily_limit > 10000000 then
        raise exception 'Invalid daily token budget' using errcode = '22023';
    end if;

    select coalesce(sum(e.total_tokens::bigint), 0)
      into v_used
      from public.ai_usage_events e
     where e.user_id = v_user_id
       and e.created_at >= v_day_start;

    return query select
        v_used < p_daily_limit::bigint,
        v_used,
        greatest(p_daily_limit::bigint - v_used, 0::bigint);
end;
$$;

revoke all on function public.check_ai_token_budget(integer) from public, anon;
grant execute on function public.check_ai_token_budget(integer) to authenticated;

-- ============================================================
-- 3. LL-HIGH-03, LL-MED-05, LL-MED-13, LL-LOW-06: Harden all 4 retrieval/search RPCs
-- ============================================================

create or replace function public.match_document_chunks(
    query_embedding vector(1536),
    match_threshold float default 0.72,
    match_count int default 6
)
returns table (
    id uuid,
    text text,
    similarity float,
    section_label text,
    section_heading text,
    source_title text,
    source_url text
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if query_embedding is null
       or match_threshold is null or match_threshold < -1 or match_threshold > 1
       or match_count is null or match_count < 1 or match_count > 20 then
        raise exception 'Invalid retrieval parameters' using errcode = '22023';
    end if;

    return query
    select
        dc.id,
        dc.text,
        1 - (dc.embedding <=> query_embedding) as similarity,
        ls.label as section_label,
        ls.heading as section_heading,
        src.title as source_title,
        src.source_url as source_url
    from public.document_chunks dc
    join public.legal_source_versions v on v.id = dc.version_id
    join public.legal_sections ls on ls.id = dc.section_id
    join public.legal_sources src on src.id = v.source_id
    where v.verified = true
      and v.status = 'current'
      and dc.embedding is not null
      and 1 - (dc.embedding <=> query_embedding) > match_threshold
    order by dc.embedding <=> query_embedding
    limit match_count;
end;
$$;

revoke all on function public.match_document_chunks(vector, float, int) from public, anon;
grant execute on function public.match_document_chunks(vector, float, int) to authenticated;

create or replace function public.match_user_document_chunks(
    query_embedding vector(1536),
    p_document_id uuid,
    match_threshold float default 0.55,
    match_count int default 6
)
returns table (
    id uuid,
    text text,
    similarity float,
    page_number integer,
    chunk_index integer
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if query_embedding is null
       or p_document_id is null
       or match_threshold is null or match_threshold < -1 or match_threshold > 1
       or match_count is null or match_count < 1 or match_count > 10 then
        raise exception 'Invalid retrieval parameters' using errcode = '22023';
    end if;

    if not exists (
        select 1
        from public.user_documents d
        where d.id = p_document_id
          and d.owner_id = auth.uid()
          and d.processing_status = 'ready'
    ) then
        raise exception 'Document not found or not ready' using errcode = '42501';
    end if;

    return query
    select
        c.id,
        c.text,
        1 - (c.embedding <=> query_embedding) as similarity,
        c.page_number,
        c.chunk_index
    from public.user_document_chunks c
    where c.document_id = p_document_id
      and c.owner_id = auth.uid()
      and c.embedding is not null
      and 1 - (c.embedding <=> query_embedding) > match_threshold
    order by c.embedding <=> query_embedding
    limit match_count;
end;
$$;

revoke all on function public.match_user_document_chunks(vector, uuid, float, int) from public, anon;
grant execute on function public.match_user_document_chunks(vector, uuid, float, int) to authenticated;

create or replace function public.search_legal_corpus(
    p_query text,
    p_jurisdiction text default null,
    p_document_type text default null,
    p_authority_level text default null,
    p_limit integer default 20,
    p_offset integer default 0
)
returns table (
    chunk_id uuid,
    source_id uuid,
    version_id uuid,
    source_title text,
    source_url text,
    jurisdiction text,
    document_type text,
    authority_level text,
    version_label text,
    section_label text,
    section_heading text,
    status text,
    effective_date date,
    text text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_tsquery tsquery;
    v_like text;
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    if p_query is null or length(trim(p_query)) < 2 or length(p_query) > 500 then
        raise exception 'Invalid search query' using errcode = '22023';
    end if;
    if p_limit is null or p_limit < 1 or p_limit > 50
       or p_offset is null or p_offset < 0 or p_offset > 1000 then
        raise exception 'Invalid pagination bounds' using errcode = '22023';
    end if;

    v_tsquery := websearch_to_tsquery('english', trim(p_query));
    v_like := replace(replace(replace(lower(trim(p_query)), '\', '\\'), '%', '\%'), '_', '\_');

    return query
    select
        dc.id as chunk_id,
        src.id as source_id,
        v.id as version_id,
        src.title as source_title,
        src.source_url,
        src.jurisdiction,
        src.document_type,
        src.authority_level,
        v.version_label,
        ls.label as section_label,
        ls.heading as section_heading,
        v.status,
        v.effective_date,
        dc.text
    from public.document_chunks dc
    join public.legal_source_versions v on v.id = dc.version_id
    join public.legal_sections ls on ls.id = dc.section_id
    join public.legal_sources src on src.id = v.source_id
    where v.verified = true
      and v.status = 'current'
      and (p_jurisdiction is null or lower(src.jurisdiction) = lower(trim(p_jurisdiction)))
      and (p_document_type is null or src.document_type = p_document_type)
      and (p_authority_level is null or src.authority_level = p_authority_level)
      and (
          (
              v_tsquery is not null
              and (
                  setweight(to_tsvector('english', src.title), 'A') ||
                  setweight(to_tsvector('english', ls.label), 'A') ||
                  setweight(to_tsvector('english', coalesce(ls.heading, '')), 'A') ||
                  setweight(to_tsvector('english', dc.text), 'B')
              ) @@ v_tsquery
          )
          or lower(dc.text) like '%' || v_like || '%' escape '\'
          or lower(src.title) like '%' || v_like || '%' escape '\'
      )
    order by
        coalesce(
            ts_rank_cd(
                setweight(to_tsvector('english', src.title), 'A') ||
                setweight(to_tsvector('english', ls.label), 'A') ||
                setweight(to_tsvector('english', coalesce(ls.heading, '')), 'A') ||
                setweight(to_tsvector('english', dc.text), 'B'),
                v_tsquery
            ),
            0
        ) desc nulls last,
        ls.order_index asc,
        dc.chunk_index asc
    limit p_limit
    offset p_offset;
end;
$$;

revoke all on function public.search_legal_corpus(text, text, text, text, integer, integer) from public, anon;
grant execute on function public.search_legal_corpus(text, text, text, text, integer, integer) to authenticated;

create or replace function public.search_verified_document_chunks(
    query_text text,
    match_count integer default 6
)
returns table (
    id uuid,
    text text,
    similarity float,
    section_label text,
    section_heading text,
    source_title text,
    source_url text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    parsed_query tsquery;
    escaped_like text;
    sanitized_query text;
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if query_text is null or length(trim(query_text)) < 2 or length(query_text) > 2000 then
        raise exception 'Invalid legal search query' using errcode = '22023';
    end if;
    if match_count is null or match_count < 1 or match_count > 20 then
        raise exception 'Invalid legal search result limit' using errcode = '22023';
    end if;

    escaped_like := replace(replace(replace(lower(trim(query_text)), '\', '\\'), '%', '\%'), '_', '\_');
    -- Replace punctuation/slashes with spaces before tokenization so to_tsquery never throws 42601.
    sanitized_query := regexp_replace(
        regexp_replace(
            query_text,
            '\m(nigeria|nigerian|constitution|constitutional|law|legal)\M',
            ' ',
            'gi'
        ),
        '[^a-zA-Z0-9]+',
        ' ',
        'g'
    );

    select to_tsquery(
        'english',
        nullif(
            (
                select string_agg(tok, ' | ')
                from (
                    select distinct regexp_replace(t, '[^a-zA-Z0-9]', '', 'g') as tok
                    from unnest(tsvector_to_array(to_tsvector('english', sanitized_query))) as t
                ) s
                where tok <> ''
            ),
            ''
        )
    )
    into parsed_query;

    return query
    with ranked_chunks as (
        select
            dc.id,
            dc.text,
            case
                when parsed_query is null then 0::double precision
                else coalesce(
                    ts_rank_cd(
                        setweight(to_tsvector('english', ls.label), 'A') ||
                        setweight(to_tsvector('english', coalesce(ls.heading, '')), 'A') ||
                        setweight(to_tsvector('english', dc.text), 'B'),
                        parsed_query
                    )::double precision,
                    0::double precision
                )
            end as rank,
            ls.label as section_label,
            ls.heading as section_heading,
            src.title as source_title,
            src.source_url as source_url
        from public.document_chunks dc
        join public.legal_source_versions v on v.id = dc.version_id
        join public.legal_sections ls on ls.id = dc.section_id
        join public.legal_sources src on src.id = v.source_id
        where v.verified = true
          and v.status = 'current'
          and (
              (
                  parsed_query is not null
                  and (
                      setweight(to_tsvector('english', ls.label), 'A') ||
                      setweight(to_tsvector('english', coalesce(ls.heading, '')), 'A') ||
                      setweight(to_tsvector('english', dc.text), 'B')
                  ) @@ parsed_query
              )
              or lower(dc.text) like '%' || escaped_like || '%' escape '\'
          )
    )
    select
        ranked_chunks.id,
        ranked_chunks.text,
        ranked_chunks.rank,
        ranked_chunks.section_label,
        ranked_chunks.section_heading,
        ranked_chunks.source_title,
        ranked_chunks.source_url
    from ranked_chunks
    order by ranked_chunks.rank desc nulls last, ranked_chunks.id
    limit match_count;
end;
$$;

revoke all on function public.search_verified_document_chunks(text, integer) from public, anon;
grant execute on function public.search_verified_document_chunks(text, integer) to authenticated;

-- ============================================================
-- 4. LL-HIGH-04: Fix document_analyses composite FK ON DELETE SET NULL
-- ============================================================

do $$
declare
    con_name text;
begin
    for con_name in
        select c.conname
        from pg_constraint c
        where c.conrelid = 'public.document_analyses'::regclass
          and c.contype = 'f'
          and pg_get_constraintdef(c.oid) like '%compared_document_id%'
    loop
        execute format('alter table public.document_analyses drop constraint %I', con_name);
    end loop;

    alter table public.document_analyses
        add constraint fk_document_analyses_compared_doc
        foreign key (compared_document_id, owner_id)
        references public.user_documents(id, owner_id)
        on delete set null (compared_document_id);
end $$;

-- ============================================================
-- 5. LL-HIGH-05: Harden consultation_requests FK & status transitions
-- ============================================================

do $$
declare
    con_name text;
begin
    for con_name in
        select c.conname
        from pg_constraint c
        where c.conrelid = 'public.consultation_requests'::regclass
          and c.contype = 'f'
          and pg_get_constraintdef(c.oid) like '%matter_id%'
    loop
        execute format('alter table public.consultation_requests drop constraint %I', con_name);
    end loop;

    alter table public.consultation_requests
        add constraint fk_consultation_requests_matter_owner
        foreign key (matter_id, requester_id)
        references public.legal_matters(id, owner_id)
        on delete set null (matter_id);
end $$;

drop policy if exists "Requesters manage their own consultation requests" on public.consultation_requests;
drop policy if exists "Requesters read their consultation requests" on public.consultation_requests;
drop policy if exists "Requesters create pending consultation requests" on public.consultation_requests;
drop policy if exists "Requesters cancel their consultation requests" on public.consultation_requests;
drop policy if exists "Requesters delete their consultation requests" on public.consultation_requests;

create policy "Requesters read their consultation requests"
    on public.consultation_requests for select to authenticated
    using (requester_id = auth.uid());

create policy "Requesters create pending consultation requests"
    on public.consultation_requests for insert to authenticated
    with check (
        requester_id = auth.uid()
        and status = 'pending'
        and exists (
            select 1
            from public.legal_professionals p
            where p.id = professional_id
              and p.verified = true
              and p.active = true
        )
    );

create policy "Requesters cancel their consultation requests"
    on public.consultation_requests for update to authenticated
    using (requester_id = auth.uid())
    with check (requester_id = auth.uid() and status = 'cancelled');

create policy "Requesters delete their consultation requests"
    on public.consultation_requests for delete to authenticated
    using (requester_id = auth.uid());

create or replace function public.enforce_consultation_request_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_is_service boolean;
begin
    v_is_service := coalesce(auth.jwt() ->> 'role', '') = 'service_role'
        or current_setting('role', true) = 'service_role';

    if not v_is_service then
        if new.requester_id is distinct from old.requester_id
           or new.professional_id is distinct from old.professional_id
           or new.matter_id is distinct from old.matter_id
           or new.preferred_date is distinct from old.preferred_date
           or new.preferred_mode is distinct from old.preferred_mode
           or new.summary is distinct from old.summary
           or new.created_at is distinct from old.created_at then
            raise exception 'Only consultation status cancellation is permitted' using errcode = '42501';
        end if;
        if new.status <> 'cancelled' then
            raise exception 'Requesters may only cancel consultation requests' using errcode = '42501';
        end if;
    end if;

    return new;
end;
$$;

revoke all on function public.enforce_consultation_request_update() from public, anon, authenticated;
drop trigger if exists trg_enforce_consultation_request_update on public.consultation_requests;
create trigger trg_enforce_consultation_request_update
    before update on public.consultation_requests
    for each row
    execute function public.enforce_consultation_request_update();

-- ============================================================
-- 6. LL-HIGH-06: Align legal_professionals admin grants & audit trigger
-- ============================================================

grant select, insert, update, delete on public.legal_professionals to authenticated;

create or replace function public.enforce_legal_professional_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'INSERT' then
        if new.verified is true then
            new.verified_by := coalesce(auth.uid()::text, new.verified_by);
            new.verified_at := now();
        else
            new.verified_by := null;
            new.verified_at := null;
        end if;
    elsif tg_op = 'UPDATE' then
        if new.verified is true and coalesce(old.verified, false) is false then
            new.verified_by := coalesce(auth.uid()::text, new.verified_by);
            new.verified_at := now();
        elsif new.verified is true and coalesce(old.verified, false) is true then
            new.verified_by := old.verified_by;
            new.verified_at := old.verified_at;
        else
            new.verified_by := null;
            new.verified_at := null;
        end if;
    end if;
    return new;
end;
$$;

revoke all on function public.enforce_legal_professional_audit() from public, anon, authenticated;
drop trigger if exists trg_enforce_legal_professional_audit on public.legal_professionals;
create trigger trg_enforce_legal_professional_audit
    before insert or update on public.legal_professionals
    for each row
    execute function public.enforce_legal_professional_audit();

-- ============================================================
-- 7. LL-HIGH-07 & LL-MED-15: Indexing & HNSW remediation
-- ============================================================

-- Drop global multi-tenant HNSW index on user_document_chunks (causes recall collapse under doc filtering).
drop index if exists public.idx_user_document_chunks_embedding_hnsw;
create index if not exists idx_user_document_chunks_doc_owner
    on public.user_document_chunks (document_id, owner_id);

-- Missing FK and hot-filter indexes
create index if not exists idx_legal_source_versions_verified_current
    on public.legal_source_versions (id, source_id)
    where verified = true and status = 'current';
create index if not exists idx_legal_source_versions_superseded_by
    on public.legal_source_versions (superseded_by_version_id)
    where superseded_by_version_id is not null;
create index if not exists idx_legal_sections_parent
    on public.legal_sections (parent_section_id)
    where parent_section_id is not null;
create index if not exists idx_citations_chunk_id
    on public.citations (chunk_id);
create index if not exists idx_lawyer_waitlist_user_id
    on public.lawyer_waitlist (user_id);
create index if not exists idx_legal_matter_tasks_matter_owner
    on public.legal_matter_tasks (matter_id, owner_id);
create index if not exists idx_document_analyses_compared_doc
    on public.document_analyses (compared_document_id, owner_id)
    where compared_document_id is not null;
create index if not exists idx_legal_matter_documents_doc_owner
    on public.legal_matter_documents (document_id, owner_id);
create index if not exists idx_consultation_requests_professional
    on public.consultation_requests (professional_id);
create index if not exists idx_consultation_requests_matter
    on public.consultation_requests (matter_id)
    where matter_id is not null;
create index if not exists idx_user_documents_stale_processing
    on public.user_documents (processing_status, processing_started_at)
    where processing_status = 'processing';
create index if not exists idx_rate_limit_events_created_at
    on public.rate_limit_events (created_at);
create index if not exists idx_ai_usage_events_created_at
    on public.ai_usage_events (created_at);

drop index if exists public.idx_conversations_user_saved;
create index if not exists idx_conversations_user_saved
    on public.conversations (user_id, updated_at desc)
    where is_saved = true;

-- ============================================================
-- 8. LL-MED-09: Constrain user_notifications.link_href to relative paths
-- ============================================================

do $$
begin
    alter table public.user_notifications
        add constraint ck_user_notifications_link_href_relative
        check (link_href is null or (char_length(link_href) <= 500 and link_href ~ '^/[^/]'));
exception
    when duplicate_object then null;
end $$;

-- ============================================================
-- 9. LL-MED-11: Harden enforce_legal_source_version_audit()
-- ============================================================

create or replace function public.enforce_legal_source_version_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_is_service boolean;
begin
    v_is_service := coalesce(auth.jwt() ->> 'role', '') = 'service_role'
        or current_setting('role', true) = 'service_role';

    if not v_is_service then
        if new.source_id is distinct from old.source_id
           or new.checksum_sha256 is distinct from old.checksum_sha256
           or new.version_label is distinct from old.version_label then
            raise exception 'Immutable source version metadata cannot be modified' using errcode = '42501';
        end if;
    end if;

    if new.verified is true and coalesce(old.verified, false) is false then
        if auth.uid() is not null then
            new.verified_by := auth.uid()::text;
        end if;
        new.verified_at := now();
    elsif new.verified is true and coalesce(old.verified, false) is true then
        new.verified_by := old.verified_by;
        new.verified_at := old.verified_at;
    elsif new.verified is false and coalesce(old.verified, false) is true then
        new.verified_by := null;
        new.verified_at := null;
    end if;

    if new.status is distinct from old.status and new.status in ('current', 'rejected', 'superseded', 'amended', 'repealed') then
        if auth.uid() is not null then
            new.reviewed_by := auth.uid()::text;
        end if;
        new.reviewed_at := now();
    elsif new.review_notes is distinct from old.review_notes then
        if auth.uid() is not null then
            new.reviewed_by := auth.uid()::text;
        end if;
        new.reviewed_at := now();
    else
        new.reviewed_by := old.reviewed_by;
        new.reviewed_at := old.reviewed_at;
    end if;

    return new;
end;
$$;

revoke all on function public.enforce_legal_source_version_audit() from public, anon, authenticated;

-- ============================================================
-- 10. LL-MED-12: Explicit REVOKE/GRANT hygiene & lawyer_waitlist bounds
-- ============================================================

revoke all on public.legal_sources, public.legal_source_versions, public.legal_sections,
    public.document_chunks, public.conversations, public.messages, public.citations,
    public.lawyer_waitlist, public.rate_limit_events
    from public, anon;

grant select on public.legal_sources, public.legal_source_versions, public.legal_sections, public.document_chunks to authenticated;
grant update on public.legal_source_versions to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select on public.messages, public.citations to authenticated;
grant insert on public.lawyer_waitlist to authenticated;
grant all on public.legal_matters, public.legal_matter_tasks to service_role;
grant all on public.legal_sources, public.legal_source_versions, public.legal_sections,
    public.document_chunks, public.conversations, public.messages, public.citations,
    public.lawyer_waitlist, public.rate_limit_events
    to service_role;

do $$
begin
    alter table public.lawyer_waitlist
        add constraint ck_lawyer_waitlist_email_len check (char_length(email) between 5 and 254);
exception
    when duplicate_object then null;
end $$;

do $$
begin
    alter table public.lawyer_waitlist
        add constraint ck_lawyer_waitlist_practice_len check (practice_area is null or char_length(practice_area) <= 120);
exception
    when duplicate_object then null;
end $$;

create unique index if not exists uq_lawyer_waitlist_user_id
    on public.lawyer_waitlist (user_id)
    where user_id is not null;

-- ============================================================
-- 11. LL-MED-14: Tighten storage folder depth on user-documents bucket
-- ============================================================

drop policy if exists "Users read objects in their own document folder" on storage.objects;
create policy "Users read objects in their own document folder"
    on storage.objects for select to authenticated
    using (
        bucket_id = 'user-documents'
        and (storage.foldername(name))[1] = auth.uid()::text
        and array_length(storage.foldername(name), 1) = 1
    );

drop policy if exists "Users delete objects in their own document folder" on storage.objects;
create policy "Users delete objects in their own document folder"
    on storage.objects for delete to authenticated
    using (
        bucket_id = 'user-documents'
        and (storage.foldername(name))[1] = auth.uid()::text
        and array_length(storage.foldername(name), 1) = 1
    );

-- ============================================================
-- 12. LL-LOW-05: Deduplicate repeated identical consent events
-- ============================================================

create or replace function public.grant_consent(p_purpose text, p_policy_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_last_action text;
    v_last_version text;
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;
    select action, policy_version
      into v_last_action, v_last_version
      from public.user_consent_events
     where user_id = auth.uid() and purpose = p_purpose
     order by seq desc
     limit 1;
    if v_last_action = 'granted' and v_last_version = p_policy_version then
        return;
    end if;
    insert into public.user_consent_events (user_id, purpose, action, policy_version)
    values (auth.uid(), p_purpose, 'granted', p_policy_version);
end;
$$;

create or replace function public.withdraw_consent(p_purpose text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_last_action text;
    v_version text;
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;
    select action, policy_version
      into v_last_action, v_version
      from public.user_consent_events
     where user_id = auth.uid() and purpose = p_purpose
     order by seq desc
     limit 1;
    if v_last_action = 'withdrawn' then
        return;
    end if;
    insert into public.user_consent_events (user_id, purpose, action, policy_version)
    values (auth.uid(), p_purpose, 'withdrawn', coalesce(v_version, 'none'));
end;
$$;
