# Database

Supabase PostgreSQL 16 + `pgvector` with Row Level Security (RLS). Schema and additive migrations live under `database/`. (FastAPI/Alembic was retired and removed; see `DECISIONS.md`.)

## Migration Apply Order

Apply SQL files in order against a fresh database (verified in `.github/workflows/ci.yml` on `pgvector/pgvector:pg16`):

1. `database/schema.sql` — authoritative corpus tables (`legal_sources`, `legal_source_versions`, `legal_sections`, `document_chunks`), assistant tables (`conversations`, `messages`, `citations`), `rate_limit_events`, base RLS policies, and `match_document_chunks` / `search_verified_document_chunks`.
2. `database/user_documents_migration.sql` — private `user-documents` Storage bucket, `user_documents`, `user_document_chunks`, `user_document_questions`, `user_document_answer_sources`, quota trigger (`20` documents/user), and `match_user_document_chunks` RPC (idempotent).
3. `database/waitlist_migration.sql` — `lawyer_waitlist` table with write-only authenticated insert RLS.
4. `database/matter_management_migration.sql` — owner-scoped `legal_matters` and `legal_matter_tasks` tables with composite `(id, owner_id)` foreign keys (idempotent).
5. `database/lexical_search_migration.sql` — initial lexical search updates (idempotent).
6. `database/user_consent_migration.sql` — append-only `user_consent_events` log and `grant_consent` / `withdraw_consent` / `has_current_consent` RPCs (idempotent; rollback at `database/rollbacks/user_consent_rollback.sql`).
7. `database/audit_hardening_migration.sql` — revokes direct `INSERT` on `user_documents` from `authenticated`, enforces exact `storage_path` CHECK, bounds `match_document_chunks` (`1..20`, `v.status = 'current'`), restricts `messages` to `SELECT` for users, adds atomic `consume_rate_limit` RPC, adds paginated `search_legal_corpus` and `get_verified_constitution` RPCs, and adds B-Tree, GIN FTS, and HNSW vector indexes (idempotent).
8. `database/ai_provider_hardening_migration.sql` — expands consent purposes with `'legal_qa'`, adds `embedding_model` columns, creates `ai_usage_events` + `check_ai_token_budget` + `record_ai_usage`, and installs `trg_enforce_legal_source_version_audit` trigger (idempotent).
9. `database/audit_hardening_v2_migration.sql` — restricts non-admin corpus `SELECT` policies on `legal_source_versions`, `legal_sections`, and `document_chunks` to `verified = true AND status = 'current'`, requires `auth.uid()` in `search_verified_document_chunks`, adds `user_documents.processing_started_at` for stale-processing recovery, and extends `ai_usage_events` / `record_ai_usage` with `latency_ms` and `estimated_cost_usd` (idempotent).
10. `database/platform_expansion_migration.sql` — extends `conversations` (`is_saved`, `language`), enables scanned PNG/JPEG documents in `user-documents` / `user_documents.mime_type`, expands `consume_rate_limit` (`analyze_document`, `run_agent`, `legal_research`) and `record_ai_usage`, and adds 14 RLS-protected tables (`saved_searches`, `research_history`, `document_analyses`, `generated_documents`, `legal_matter_notes`, `legal_matter_timeline`, `legal_matter_documents`, `agent_runs`, `compliance_assessments`, `compliance_checklist_items`, `legal_professionals`, `consultation_requests`, `user_notifications`, `notification_preferences`) (idempotent).

## Core Design Invariants

### Authoritative sources vs. user documents are structurally separate
`legal_sources` / `legal_source_versions` / `legal_sections` / `document_chunks` is one table family. `user_documents` / `user_document_chunks` is a completely separate table family. It is structurally impossible for a query bug to cite a user's private upload as authoritative Nigerian law.

### Citations always point to a real chunk
`citations.chunk_id` enforces `NOT NULL` referencing `public.document_chunks(id)` via `ck_citation_has_source`, and `user_document_answer_sources` uses composite foreign keys `(question_id, document_id, owner_id)` and `(chunk_id, document_id, owner_id)` so citations stay strictly attached to chunks from the same owner and document.

### Legal source versioning, not in-place edits
`legal_sources` holds the stable identity (e.g., `"Police Act 2020"`). `legal_source_versions` holds immutable version rows with `status` (`current` / `amended` / `repealed` / `superseded` / `unverified` / `rejected`) and `verified` (`boolean`). Non-admin users and retrieval RPCs can read **only** rows where `verified = true AND status = 'current'`.

### Automated SQL Test Suites
- `database/tests/user_consent_test.sql` — two-user + `anon` authorization and consent revocation tests.
- `database/tests/security_hardening_test.sql` — multi-table RLS isolation, non-admin visibility of repealed/unverified rows across `legal_sources`, `legal_source_versions`, `legal_sections`, `document_chunks`, `match_document_chunks`, `search_verified_document_chunks`, `storage_path` traversal CHECK, `messages` write denial, `consume_rate_limit`, and `ai_usage_events` / `check_ai_token_budget` / `record_ai_usage` tests.
- `database/tests/platform_expansion_test.sql` — two-user (`chidi` vs `tolu`), cross-owner composite FK isolation, `service_role`, `legal_professionals` verified/admin visibility, `consultation_requests`, and `user_notifications` unique `source_ref` tests across all 14 expansion tables.
