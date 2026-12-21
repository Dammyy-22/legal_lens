-- Rollback for database/security_remediation_v3_migration.sql.
-- Restores prior policy/grant definitions safely without destroying user data.

drop trigger if exists trg_enforce_consultation_request_update on public.consultation_requests;
drop function if exists public.enforce_consultation_request_update();
drop trigger if exists trg_enforce_legal_professional_audit on public.legal_professionals;
drop function if exists public.enforce_legal_professional_audit();

drop function if exists public.consume_rate_limit_for_user(uuid, text, integer, integer);
drop function if exists public.record_ai_usage_for_user(uuid, text, text, text, integer, integer, integer, text, boolean, integer, numeric);

grant execute on function public.consume_rate_limit(text, integer, integer) to authenticated;
grant execute on function public.record_ai_usage(text, text, text, integer, integer, integer, text, boolean, integer, numeric) to authenticated;

drop index if exists public.idx_user_document_chunks_doc_owner;
drop index if exists public.idx_legal_source_versions_verified_current;
drop index if exists public.idx_legal_source_versions_superseded_by;
drop index if exists public.idx_legal_sections_parent;
drop index if exists public.idx_citations_chunk_id;
drop index if exists public.idx_lawyer_waitlist_user_id;
drop index if exists public.idx_legal_matter_tasks_matter_owner;
drop index if exists public.idx_document_analyses_compared_doc;
drop index if exists public.idx_legal_matter_documents_doc_owner;
drop index if exists public.idx_consultation_requests_professional;
drop index if exists public.idx_consultation_requests_matter;
drop index if exists public.idx_user_documents_stale_processing;
drop index if exists public.idx_rate_limit_events_created_at;
drop index if exists public.idx_ai_usage_events_created_at;
drop index if exists public.uq_lawyer_waitlist_user_id;

alter table public.user_notifications
    drop constraint if exists ck_user_notifications_link_href_relative;
alter table public.lawyer_waitlist
    drop constraint if exists ck_lawyer_waitlist_email_len;
alter table public.lawyer_waitlist
    drop constraint if exists ck_lawyer_waitlist_practice_len;

revoke insert, update, delete on public.legal_professionals from authenticated;

drop policy if exists "Requesters read their consultation requests" on public.consultation_requests;
drop policy if exists "Requesters create pending consultation requests" on public.consultation_requests;
drop policy if exists "Requesters cancel their consultation requests" on public.consultation_requests;
drop policy if exists "Requesters delete their consultation requests" on public.consultation_requests;
create policy "Requesters manage their own consultation requests"
    on public.consultation_requests for all to authenticated
    using (requester_id = auth.uid())
    with check (requester_id = auth.uid());
