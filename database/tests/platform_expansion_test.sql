-- Multi-table RLS & ownership regression tests for platform_expansion_migration.sql.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'chidi@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'tolu@example.test');

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, true);
end $$;

create or replace function pg_temp.expect_error(stmt text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    return;
  end;
  raise exception 'EXPECTED ERROR BUT SUCCEEDED: %', label;
end $$;

create or replace function pg_temp.assert_true(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERTION FAILED: %', label; end if;
end $$;

-- Seed service_role fixtures for Chidi and unverified/verified professionals
set local role service_role;

insert into public.user_documents (id, owner_id, original_filename, storage_path, mime_type, file_size_bytes, processing_status)
values (
  '70000000-0000-0000-0000-0000000000c1',
  '00000000-0000-0000-0000-0000000000c1',
  'scan.png',
  '00000000-0000-0000-0000-0000000000c1/70000000-0000-0000-0000-0000000000c1.png',
  'image/png',
  2048,
  'ready'
);

insert into public.document_analyses (id, document_id, owner_id, analysis_type, summary_text)
values (
  '71000000-0000-0000-0000-0000000000c1',
  '70000000-0000-0000-0000-0000000000c1',
  '00000000-0000-0000-0000-0000000000c1',
  'summary',
  'Verified image OCR summary'
);

insert into public.agent_runs (id, user_id, agent_type, title, output_text)
values (
  '72000000-0000-0000-0000-0000000000c1',
  '00000000-0000-0000-0000-0000000000c1',
  'legal_research',
  'Fair hearing research',
  'Grounded response'
);

insert into public.legal_professionals (id, full_name, state, verified, active) values
  ('73000000-0000-0000-0000-000000000001', 'Unverified Candidate', 'Lagos', false, true),
  ('73000000-0000-0000-0000-000000000002', 'Verified Counsel', 'Lagos', true, true);

-- Chidi creates private records as authenticated user
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');

insert into public.saved_searches (user_id, title, query)
values ('00000000-0000-0000-0000-0000000000c1', 'Bail rules', 'personal liberty bail');

insert into public.research_history (user_id, query, mode, result_count)
values ('00000000-0000-0000-0000-0000000000c1', 'fair hearing', 'search', 3);

insert into public.generated_documents (owner_id, template_type, title, content)
values ('00000000-0000-0000-0000-0000000000c1', 'nda', 'Vendor NDA', 'Draft NDA body');

insert into public.legal_matters (id, owner_id, title, practice_area)
values ('74000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'Tenancy dispute', 'Housing and tenancy');

insert into public.legal_matter_notes (matter_id, owner_id, title, content)
values ('74000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'Initial note', 'Kept rent receipts.');

insert into public.legal_matter_timeline (matter_id, owner_id, event_date, title, event_type)
values ('74000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', '2026-12-01', 'Quit notice received', 'correspondence');

insert into public.legal_matter_documents (matter_id, document_id, owner_id, role)
values ('74000000-0000-0000-0000-0000000000c1', '70000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'evidence');

insert into public.compliance_assessments (owner_id, organization_name, sector, score, risk_tier)
values ('00000000-0000-0000-0000-0000000000c1', 'Acme NG Ltd', 'Technology', 75, 'moderate');

insert into public.compliance_checklist_items (owner_id, category, title)
values ('00000000-0000-0000-0000-0000000000c1', 'Governance', 'Publish NDPA privacy notice');

insert into public.user_notifications (user_id, category, title, body, source_ref)
values ('00000000-0000-0000-0000-0000000000c1', 'deadline', 'Upcoming task', 'Check filing deadline', 'task:1');

insert into public.notification_preferences (user_id, deadline_reminders)
values ('00000000-0000-0000-0000-0000000000c1', true);

insert into public.consultation_requests (requester_id, professional_id, preferred_date, summary)
values ('00000000-0000-0000-0000-0000000000c1', '73000000-0000-0000-0000-000000000002', '2026-12-15', 'Need advice on commercial tenancy notice.');

-- Direct writes to server-only tables must fail for authenticated users
select pg_temp.expect_error($$
  insert into public.agent_runs (user_id, agent_type, title, output_text)
  values ('00000000-0000-0000-0000-0000000000c1', 'legal_research', 'Spoofed', 'Spoofed')
$$, 'authenticated direct insert into agent_runs blocked');

select pg_temp.expect_error($$
  insert into public.document_analyses (document_id, owner_id, analysis_type, summary_text)
  values ('70000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'summary', 'Spoofed')
$$, 'authenticated direct insert into document_analyses blocked');

select pg_temp.assert_true(
  (select count(*) from public.legal_professionals) = 1,
  'non-admin sees only verified active legal_professionals'
);

-- Tolu isolation tests: cannot read Chidi's data or attach Chidi's document to Tolu's matter
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.assert_true((select count(*) from public.saved_searches) = 0, 'tolu cannot see chidi saved_searches');
select pg_temp.assert_true((select count(*) from public.research_history) = 0, 'tolu cannot see chidi research_history');
select pg_temp.assert_true((select count(*) from public.document_analyses) = 0, 'tolu cannot see chidi document_analyses');
select pg_temp.assert_true((select count(*) from public.generated_documents) = 0, 'tolu cannot see chidi generated_documents');
select pg_temp.assert_true((select count(*) from public.legal_matter_notes) = 0, 'tolu cannot see chidi matter notes');
select pg_temp.assert_true((select count(*) from public.legal_matter_timeline) = 0, 'tolu cannot see chidi matter timeline');
select pg_temp.assert_true((select count(*) from public.legal_matter_documents) = 0, 'tolu cannot see chidi matter documents');
select pg_temp.assert_true((select count(*) from public.agent_runs) = 0, 'tolu cannot see chidi agent_runs');
select pg_temp.assert_true((select count(*) from public.compliance_assessments) = 0, 'tolu cannot see chidi compliance_assessments');
select pg_temp.assert_true((select count(*) from public.compliance_checklist_items) = 0, 'tolu cannot see chidi compliance_checklist_items');
select pg_temp.assert_true((select count(*) from public.consultation_requests) = 0, 'tolu cannot see chidi consultation_requests');
select pg_temp.assert_true((select count(*) from public.user_notifications) = 0, 'tolu cannot see chidi user_notifications');
select pg_temp.assert_true((select count(*) from public.notification_preferences) = 0, 'tolu cannot see chidi notification_preferences');

insert into public.legal_matters (id, owner_id, title, practice_area)
values ('74000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d2', 'Tolu matter', 'General');

select pg_temp.expect_error($$
  insert into public.legal_matter_documents (matter_id, document_id, owner_id, role)
  values ('74000000-0000-0000-0000-0000000000d2', '70000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d2', 'evidence')
$$, 'tolu cannot link chidi document via composite fk');

-- LL-HIGH-05: Tolu cannot attach Chidi's matter to a consultation request or self-confirm
select pg_temp.expect_error($$
  insert into public.consultation_requests (requester_id, professional_id, matter_id, preferred_date, summary)
  values ('00000000-0000-0000-0000-0000000000d2', '73000000-0000-0000-0000-000000000002', '74000000-0000-0000-0000-0000000000c1', '2026-12-20', 'Attempting foreign matter link.')
$$, 'tolu cannot link chidi matter to consultation_request');

select pg_temp.expect_error($$
  insert into public.consultation_requests (requester_id, professional_id, preferred_date, summary, status)
  values ('00000000-0000-0000-0000-0000000000d2', '73000000-0000-0000-0000-000000000002', '2026-12-20', 'Attempting self confirmation.', 'confirmed')
$$, 'requester cannot insert confirmed consultation_request');

-- LL-MED-09: Unsafe notification link_href rejected
select pg_temp.expect_error($$
  insert into public.user_notifications (user_id, category, title, body, link_href)
  values ('00000000-0000-0000-0000-0000000000d2', 'system', 'Bad link', 'External link attempt', 'https://evil.example')
$$, 'external link_href rejected by check constraint');

-- LL-HIGH-04: Deleting compared document sets compared_document_id to null cleanly
reset role;
set local role service_role;
insert into public.user_documents (id, owner_id, original_filename, storage_path, mime_type, file_size_bytes, processing_status)
values (
  '70000000-0000-0000-0000-0000000000c2',
  '00000000-0000-0000-0000-0000000000c1',
  'compare.pdf',
  '00000000-0000-0000-0000-0000000000c1/70000000-0000-0000-0000-0000000000c2.pdf',
  'application/pdf',
  1024,
  'ready'
);
insert into public.document_analyses (id, document_id, owner_id, analysis_type, compared_document_id, summary_text)
values (
  '71000000-0000-0000-0000-0000000000c2',
  '70000000-0000-0000-0000-0000000000c1',
  '00000000-0000-0000-0000-0000000000c1',
  'comparison',
  '70000000-0000-0000-0000-0000000000c2',
  'Comparison summary'
);
delete from public.user_documents where id = '70000000-0000-0000-0000-0000000000c2';
select pg_temp.assert_true(
  (select compared_document_id is null from public.document_analyses where id = '71000000-0000-0000-0000-0000000000c2'),
  'deleting compared document nulls only compared_document_id'
);

rollback;
\echo platform_expansion_test: all assertions passed
