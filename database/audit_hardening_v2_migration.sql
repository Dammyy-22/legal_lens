-- Audit hardening v2 migration (DB-SEC-01, ARC-02 stale-processing recovery, OPS-01 latency & cost telemetry).
-- Apply after database/ai_provider_hardening_migration.sql. Safe to re-run (idempotent).

-- ============================================================
-- 1. DB-SEC-01: Restrict non-admin corpus SELECT policies to verified + current
-- ============================================================

drop policy if exists "Only verified versions are readable" on public.legal_source_versions;
drop policy if exists "Admins can read unverified versions for review" on public.legal_source_versions;
drop policy if exists "Verified current versions or admin review" on public.legal_source_versions;
create policy "Verified current versions or admin review"
    on public.legal_source_versions for select to authenticated
    using (
        (verified = true and status = 'current')
        or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    );

drop policy if exists "Sections of verified versions are readable" on public.legal_sections;
drop policy if exists "Admins can read sections of unverified versions" on public.legal_sections;
drop policy if exists "Sections of verified current versions or admin review" on public.legal_sections;
create policy "Sections of verified current versions or admin review"
    on public.legal_sections for select to authenticated
    using (
        exists (
            select 1 from public.legal_source_versions v
            where v.id = version_id
              and (
                  (v.verified = true and v.status = 'current')
                  or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
              )
        )
    );

drop policy if exists "Chunks of verified versions are readable" on public.document_chunks;
drop policy if exists "Chunks of verified current versions or admin review" on public.document_chunks;
create policy "Chunks of verified current versions or admin review"
    on public.document_chunks for select to authenticated
    using (
        exists (
            select 1 from public.legal_source_versions v
            where v.id = version_id
              and (
                  (v.verified = true and v.status = 'current')
                  or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
              )
        )
    );

-- ============================================================
-- 2. Require authenticated caller inside search_verified_document_chunks
-- ============================================================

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
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if query_text is null or length(trim(query_text)) < 2 or length(query_text) > 2000 then
        raise exception 'Invalid legal search query' using errcode = '22023';
    end if;
    if match_count < 1 or match_count > 20 then
        raise exception 'Invalid legal search result limit' using errcode = '22023';
    end if;

    escaped_like := replace(replace(replace(lower(trim(query_text)), '\', '\\'), '%', '\%'), '_', '\_');

    select to_tsquery(
        'english',
        nullif(
            array_to_string(
                tsvector_to_array(
                    to_tsvector(
                        'english',
                        regexp_replace(
                            query_text,
                            '\m(nigeria|nigerian|constitution|constitutional|law|legal)\M',
                            ' ',
                            'gi'
                        )
                    )
                ),
                ' | '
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
            ts_rank_cd(
                setweight(to_tsvector('english', ls.label), 'A') ||
                setweight(to_tsvector('english', coalesce(ls.heading, '')), 'A') ||
                setweight(to_tsvector('english', dc.text), 'B'),
                parsed_query
            )::double precision as rank,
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
    order by ranked_chunks.rank desc, ranked_chunks.id
    limit match_count;
end;
$$;

revoke all on function public.search_verified_document_chunks(text, integer) from public, anon;
grant execute on function public.search_verified_document_chunks(text, integer) to authenticated;

-- ============================================================
-- 3. ARC-02: Stale document processing timestamp
-- ============================================================

alter table public.user_documents
    add column if not exists processing_started_at timestamptz;

-- ============================================================
-- 4. OPS-01: Latency & estimated cost telemetry in ai_usage_events
-- ============================================================

alter table public.ai_usage_events
    add column if not exists latency_ms integer;

do $$
begin
    alter table public.ai_usage_events
        add constraint ck_ai_usage_events_latency_ms check (latency_ms is null or latency_ms >= 0);
exception
    when duplicate_object then null;
end $$;

alter table public.ai_usage_events
    add column if not exists estimated_cost_usd numeric(10, 6) not null default 0;

do $$
begin
    alter table public.ai_usage_events
        add constraint ck_ai_usage_events_cost check (estimated_cost_usd >= 0);
exception
    when duplicate_object then null;
end $$;

-- Drop the 8-argument overload before creating the 10-argument version with defaults
-- so PostgREST RPC resolution remains unambiguous.
drop function if exists public.record_ai_usage(text, text, text, integer, integer, integer, text, boolean);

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

    if p_feature not in ('ask', 'ask_user_document', 'draft_document', 'process_user_document') then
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
