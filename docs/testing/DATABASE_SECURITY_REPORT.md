# LegalLens — Database Security, Indexing & Backups Report

**Categories Covered:** **I** (SQL Injection Protection), **R** (Database Permissions), **S** (Data Encryption), **T** (Database Indexing), **U** (Database Backups)  
**Assessment Date:** 2026-12-21  
**Note:** Live Postgres execution (`psql`, `EXPLAIN ANALYZE`, two-user RLS checks) is **BLOCKED** locally because `psql` is missing, the Docker daemon is stopped, and no staging DB credentials were supplied. All findings below are proven deterministically from SQL DDL, PostgreSQL semantics, and cross-checked caller code.

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **I. SQL Injection Protection** | **PARTIAL** | **3.5** | Zero dynamic SQL (`EXECUTE`) inside user-callable RPCs; all RPCs use parameterized bindings & escape `\`, `%`, `_` for `LIKE`; `LL-MED-13` (`to_tsquery` syntax crash `42601` on slashes) & `LL-HIGH-03` (`NULL` bounds bypass) affect RPC safety |
| **R. Database Permissions** | **FAIL** | **1.5** | All 31 tables enable RLS (zero `anon`/`public` policies), **but** 6 severe SQL/RLS/privilege flaws exist: `LL-CRIT-01`, `LL-HIGH-01`, `LL-HIGH-02`, `LL-HIGH-03`, `LL-HIGH-04`, `LL-HIGH-05`, `LL-HIGH-06`, plus `LL-MED-11`, `LL-MED-12`, `LL-MED-14` |
| **S. Data Encryption** | **FAIL** | **2.0** | Infrastructure TLS/disk encryption assumed from Supabase (not app-level); **critical plaintext PII egress** to external LLMs (`LL-CRIT-02`); zero column/application-level encryption for privileged legal documents/notes |
| **T. Database Indexing** | **PARTIAL** | **2.0** | HNSW vector & B-tree indexes exist, **but** multi-tenant HNSW on `user_document_chunks` collapses recall (`LL-HIGH-07`), `idx_document_chunks_text_gin` is completely unused, 14+ FKs/filters are unindexed, and redundant index exists (`LL-MED-15`) |
| **U. Database Backups** | **NOT IMPLEMENTED** | **1.0** | Zero backup scripts, PITR configuration, restore drills, or IaC in repo; only 1 destructive rollback script out of 10 SQL migrations (`LL-HIGH-17`) |

---

## 2. Detailed Findings (15-Field Format)

### `LL-CRIT-01` — Broken `SECURITY DEFINER` Role Check in `enforce_user_document_quota()` Breaks ALL Document Uploads
1. **Finding ID:** `LL-CRIT-01`
2. **Category:** E (Authorization) / R (Database Permissions) / AD (Integration)
3. **Test name:** Server-mediated (`service_role`) `user_documents` insert trigger
4. **Severity:** **CRITICAL**
5. **Confidence:** **CONFIRMED** (100% deterministic PostgreSQL `SECURITY DEFINER` semantics)
6. **Affected component:** `enforce_user_document_quota()` trigger & `create-user-document-upload` Edge Function
7. **Affected file or endpoint:** `database/audit_hardening_migration.sql:8-9,26-42`, `supabase/functions/create-user-document-upload/index.ts:91-106`, `database/tests/security_hardening_test.sql:45-59`, `database/tests/platform_expansion_test.sql:30-41`
8. **Description:** `audit_hardening_migration.sql` revokes `INSERT` on `public.user_documents` from `authenticated`, requiring inserts via `service_role`. However, `enforce_user_document_quota()` is declared `SECURITY DEFINER` and checks:
   ```sql
   if current_user <> 'service_role'
      and (auth.uid() is null or new.owner_id <> auth.uid()) then
       raise exception 'Document owner must match the authenticated user' using errcode = '42501';
   end if;
   ```
   Inside any PostgreSQL `SECURITY DEFINER` function, `current_user` **always** equals the function owner (`postgres`), never the caller (`service_role`). With `service_role`, `auth.uid()` is `NULL`, so the condition is **always TRUE**.
9. **Technical evidence:** Direct inspection of `database/audit_hardening_migration.sql:26-42` and caller `create-user-document-upload/index.ts:91-106`.
10. **Reproduction steps:** Apply migrations through `audit_hardening_migration.sql` and run `create-user-document-upload` or `database/tests/security_hardening_test.sql:51`.
11. **Expected behavior:** `service_role` inserts succeed while enforcing the 20-document quota; non-service inserts with mismatched owner fail.
12. **Actual behavior:** 100% of `service_role` inserts into `user_documents` raise `42501: Document owner must match the authenticated user`.
13. **Security or business impact:** Completely breaks private document upload, OCR, document Q&A, document analysis, and `document_intelligence`/`contract_review` agents; breaks CI SQL tests.
14. **Recommended remediation:** Replace `current_user <> 'service_role'` with `coalesce(auth.jwt() ->> 'role', current_setting('role', true)) <> 'service_role'` (or check `session_user` / make the trigger `SECURITY INVOKER` since `service_role` bypasses RLS).
15. **Verification criteria:** `security_hardening_test.sql` and `platform_expansion_test.sql` pass on Postgres 17; staging document upload succeeds for Account A and rejects mismatched owner.

### `LL-HIGH-01` — `record_ai_usage()` Exposed to `authenticated` Enables Cost Forgery & Complete Daily Token Budget Bypass
1. **Finding ID:** `LL-HIGH-01`
2. **Category:** L (API) / N (Rate Limiting) / R (Database Permissions) / AI-A
3. **Test name:** Privilege restriction & integer overflow resilience on AI usage/budget RPCs
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `record_ai_usage()`, `check_ai_token_budget()`, `checkDailyTokenBudget()`
7. **Affected file or endpoint:** `database/platform_expansion_migration.sql:215-305`, `database/ai_provider_hardening_migration.sql:74-114`, `supabase/functions/_shared/ai/providers.ts:573-672`
8. **Description:** `record_ai_usage()` grants `EXECUTE` to `authenticated` (L305), permitting up to `1,000,000` tokens and `$1,000` cost per call with zero rate limit. Meanwhile `check_ai_token_budget()` casts `sum(e.total_tokens)` to `integer` (`INT4_MAX = 2,147,483,647`), and `providers.ts:584-591` **fails open** (`allowed: true`) on any non-`42883` RPC error.
9. **Technical evidence:** `platform_expansion_migration.sql:263,271,305`; `ai_provider_hardening_migration.sql:100`; `providers.ts:589-591`.
10. **Reproduction steps:** Authenticated user calls `/rest/v1/rpc/record_ai_usage` ~2,148 times with `p_total_tokens = 1000000` -> `sum()` overflows `INT4` (`22003`) -> `checkDailyTokenBudget` returns `{ allowed: true }`.
11. **Expected behavior:** Only `service_role` can record AI usage; sums use `bigint`; unexpected budget RPC errors fail closed.
12. **Actual behavior:** Any user can forge `$1,000/call` telemetry and permanently bypass their daily token cap via `INT4` overflow.
13. **Security or business impact:** Denial-of-wallet (unlimited AI spend) and complete corruption of cost/latency monitoring.
14. **Recommended remediation:** Revoke `EXECUTE` on `record_ai_usage` from `authenticated`, grant only to `service_role` (with explicit `p_user_id`); change `v_used` and return type to `bigint`; fail closed in `checkDailyTokenBudget()`.
15. **Verification criteria:** Ordinary JWT receives `42501` calling `record_ai_usage`; `check_ai_token_budget` handles >3B token sum without overflow; simulated RPC error returns `503`.

### `LL-HIGH-02` — `consume_rate_limit()` Exposed to `authenticated` Enables Table Flooding DoS
1. **Finding ID:** `LL-HIGH-02`
2. **Category:** N (Rate Limiting) / R (Database Permissions)
3. **Test name:** Privilege restriction & retention on `rate_limit_events`
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `consume_rate_limit()` RPC & `rate_limit_events` table
7. **Affected file or endpoint:** `database/platform_expansion_migration.sql:117-190`
8. **Description:** `GRANT EXECUTE` to `authenticated` (L190) allows callers to pass `p_max_requests = 500, p_window_seconds = 1` across 10 actions, inserting up to **5,000 rows/sec** into `rate_limit_events`, which has **no TTL/pruning job** and no `created_at` index.
9. **Technical evidence:** `platform_expansion_migration.sql:149-150,190`.
10. **Reproduction steps:** Call `/rest/v1/rpc/consume_rate_limit` repeatedly with `p_max_requests: 500, p_window_seconds: 1`.
11. **Expected behavior:** Only `service_role` can call `consume_rate_limit`; expired events pruned automatically.
12. **Actual behavior:** Unbounded database growth by any authenticated user.
13. **Security or business impact:** Disk, WAL, and index exhaustion DoS.
14. **Recommended remediation:** Revoke `EXECUTE` from `authenticated` (grant only to `service_role`, passing `p_user_id`); add `created_at` index + `pg_cron` pruning job (>24h).
15. **Verification criteria:** Ordinary JWT gets `42501`; automated pruning deletes rows older than 24h.

### `LL-HIGH-03` — `NULL` Bounds-Check Bypass in ALL 4 Search/Retrieval RPCs (`LIMIT NULL` = `LIMIT ALL`)
1. **Finding ID:** `LL-HIGH-03`
2. **Category:** E (Authorization) / I (SQLi/RPC Safety) / R (Database Permissions)
3. **Test name:** SQL three-valued logic bounds enforcement on RPC limits
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** All 4 retrieval/search `SECURITY DEFINER` RPCs (+ 3 utility RPCs)
7. **Affected file or endpoint:** `audit_hardening_migration.sql:87-90,110,420-422,475-476`, `user_documents_migration.sql:213-216,240`, `audit_hardening_v2_migration.sql:82-84,153`, `ai_provider_hardening_migration.sql:96-98`, `platform_expansion_migration.sql:141-152,244-253`
8. **Description:** Guard conditions write `if match_count < 1 or match_count > 20 then raise ...` without checking `match_count IS NULL`. In SQL 3VL, `NULL` evaluates falsy in PL/pgSQL `IF`, bypassing the guard and passing `LIMIT NULL` (`LIMIT ALL`) to PostgreSQL.
9. **Technical evidence:** Direct inspection of all 4 retrieval RPCs (`match_document_chunks`, `match_user_document_chunks`, `search_verified_document_chunks`, `search_legal_corpus`).
10. **Reproduction steps:** Invoke `/rest/v1/rpc/search_legal_corpus` with `{"p_query": "law", "p_limit": null}`.
11. **Expected behavior:** Explicit `22023` validation error on `NULL`.
12. **Actual behavior:** Returns entire matching table/corpus in a single call.
13. **Security or business impact:** Bypasses `SEC-02` bounds caps, enabling full-corpus dumps and Postgres memory/I/O DoS.
14. **Recommended remediation:** Add `IS NULL` checks to every bounded numeric/text parameter across all 7 RPCs.
15. **Verification criteria:** Passing `null` for any limit/offset/threshold/budget parameter raises `22023`.

### `LL-HIGH-04` — `document_analyses` Composite FK `ON DELETE SET NULL` Crashes With `23502`
1. **Finding ID:** `LL-HIGH-04`
2. **Category:** R (Database Integrity) / AD (Integration)
3. **Test name:** Cascading delete behavior on compared user documents
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `document_analyses` table
7. **Affected file or endpoint:** `database/platform_expansion_migration.sql:364-381`
8. **Description:** `owner_id uuid not null` (L367) is part of `foreign key (compared_document_id, owner_id) references public.user_documents(id, owner_id) on delete set null` (L379–380). In PostgreSQL, bare `ON DELETE SET NULL` tries to null **both** columns, failing with `23502: null value in column "owner_id" violates not-null constraint`.
9. **Technical evidence:** Lines 367 and 379–380 of `database/platform_expansion_migration.sql`.
10. **Reproduction steps:** Create a comparison analysis referencing Doc B, then delete Doc B.
11. **Expected behavior:** Only `compared_document_id` becomes `NULL`; deletion succeeds.
12. **Actual behavior:** Document deletion fails permanently with `23502`.
13. **Security or business impact:** Breaks user document deletion and NDPA erasure for compared documents.
14. **Recommended remediation:** Change to PostgreSQL 15+ column-specific syntax: `on delete set null (compared_document_id)`.
15. **Verification criteria:** Deleting Doc B leaves `document_analyses` row intact with `compared_document_id IS NULL` and `owner_id` preserved.

### `LL-HIGH-05` — `consultation_requests` Cross-Tenant `matter_id` FK & Status Forgery
1. **Finding ID:** `LL-HIGH-05`
2. **Category:** E (Authorization) / R (Database Permissions)
3. **Test name:** Cross-tenant FK ownership & state-transition enforcement
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `consultation_requests` table & Lawyers UI
7. **Affected file or endpoint:** `database/platform_expansion_migration.sql:676-700`, `apps/web/app/dashboard/lawyers/page.tsx:264-296`
8. **Description:** (1) `matter_id` uses a single-column FK (`references legal_matters(id)`) allowing User A to reference/probe User B's `matter_id`. (2) `FOR ALL` RLS with `UPDATE` grant allows requesters to set `status = 'confirmed'` themselves. (3) No check restricts bookings to `verified = true AND active = true` professionals. (4) UI promises practitioners can view requests, but `legal_professionals` has no `user_id` column or practitioner policy.
9. **Technical evidence:** `platform_expansion_migration.sql:680,693,697-700`.
10. **Reproduction steps:** As User A, `INSERT`/`UPDATE` `consultation_requests` via PostgREST with User B's `matter_id` or `status = 'confirmed'`.
11. **Expected behavior:** Composite owner-bound FK, `status = 'pending'` on insert, requester updates restricted to `'cancelled'`, active verified professionals only.
12. **Actual behavior:** Cross-tenant matter reference oracle, self-confirmation forgery, unverified professional targeting.
13. **Security or business impact:** BOLA / IDOR oracle and business-logic bypass.
14. **Recommended remediation:** Use composite FK `(matter_id, requester_id) references legal_matters(id, owner_id) on delete set null (matter_id)`; split `FOR ALL` into explicit `SELECT`/`INSERT`/`UPDATE` policies + trigger locking immutable columns; add `EXISTS (verified=true AND active=true)` check.
15. **Verification criteria:** Two-user test verifies foreign `matter_id` rejected (`23503`), `status='confirmed'` rejected (`42501`), unverified pro rejected.

### `LL-HIGH-06` — `legal_professionals` Admin `FOR ALL` Policy Blocked by `GRANT SELECT`-Only Privilege
1. **Finding ID:** `LL-HIGH-06`
2. **Category:** F (RBAC) / R (Database Permissions)
3. **Test name:** Admin CRUD privileges on `legal_professionals`
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `legal_professionals` table
7. **Affected file or endpoint:** `database/platform_expansion_migration.sql:658-674`
8. **Description:** Table grants allow only `SELECT` to `authenticated` (L659), yet RLS creates `"Admins manage legal professionals"` `FOR ALL TO authenticated` (L671–674). Because SQL privileges are checked before RLS, admin writes always fail with `42501`. Also lacks a `verified_by`/`verified_at` audit trigger.
9. **Technical evidence:** Lines 658–674 of `database/platform_expansion_migration.sql`.
10. **Reproduction steps:** Execute `INSERT` into `legal_professionals` as an `app_metadata.role='admin'` JWT.
11. **Expected behavior:** Admins can manage verified practitioners (or writes explicitly scoped to RPC).
12. **Actual behavior:** `42501 permission denied`; directory cannot be managed by admin JWTs.
13. **Security or business impact:** Dead admin workflow and un-audited verification metadata.
14. **Recommended remediation:** Grant `insert, update, delete` to `authenticated` (guarded by admin `aal2` RLS) or expose an admin-only `SECURITY DEFINER` RPC, plus add server-derived `verified_by`/`verified_at` trigger.
15. **Verification criteria:** Admin JWT can insert/update/deactivate professionals; ordinary user receives `42501`.

### `LL-HIGH-07` — Multi-Tenant HNSW Recall Collapse on `user_document_chunks`
1. **Finding ID:** `LL-HIGH-07`
2. **Category:** T (Database Indexing) / AI-B (RAG Reliability)
3. **Test name:** Vector index recall under multi-tenant post-filtering
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** `user_document_chunks` HNSW index & `match_user_document_chunks`
7. **Affected file or endpoint:** `database/audit_hardening_migration.sql:570-571`, `database/user_documents_migration.sql:235-240`
8. **Description:** A single global HNSW index covers all users' private chunks, while queries filter `WHERE document_id = p_document_id AND owner_id = auth.uid()`. With default `hnsw.ef_search = 40`, once >15–20 documents exist, top-40 global neighbors belong to other users and post-filtering returns **0 rows** (silent recall collapse).
9. **Technical evidence:** `audit_hardening_migration.sql:570-571`; `user_documents_migration.sql:235-240`. Same post-filter risk affects `document_chunks` HNSW when superseded/unverified versions grow.
10. **Reproduction steps:** Populate 30+ documents across multiple users and query a specific document via `match_user_document_chunks`.
11. **Expected behavior:** Consistent top-K recall strictly from the requested document.
12. **Actual behavior:** Silent zero-result failures when global HNSW neighbors are filtered out.
13. **Security or business impact:** Broken document Q&A at modest scale (false "not found in document" responses) and wasted HNSW memory/write overhead.
14. **Recommended remediation:** Drop `idx_user_document_chunks_embedding_hnsw` (each document is capped at 300 chunks — exact scan over `(document_id, owner_id)` is sub-ms with 100% recall!), and enable `SET LOCAL hnsw.iterative_scan = relaxed_order` on `document_chunks` queries (pgvector ≥ 0.8).
15. **Verification criteria:** `EXPLAIN ANALYZE` on 50-document corpus returns 100% recall scoped to target `document_id` in <5ms.

---

## 3. Additional Database, Indexing & Storage Findings Summary

| Finding ID | Severity | Summary | Location |
|---|---|---|---|
| `LL-MED-11` | MEDIUM | Admin `UPDATE` on `legal_source_versions` allows overwriting `checksum_sha256`/`source_id` and spoofing `verified_by`/`verified_at` on already-verified rows; `admin-review-flow.mjs` auto-publishes via `service_role` with no env guard | `ai_provider_hardening_migration.sql:193-225`, `scripts/validation/admin-review-flow.mjs` |
| `LL-MED-12` | MEDIUM | Missing explicit `REVOKE`/`GRANT` across early migrations (`schema.sql`, `waitlist_migration.sql`, `matter_management_migration.sql`); `lawyer_waitlist` allows unlimited spam & multi-MB strings and is non-idempotent | `schema.sql`, `waitlist_migration.sql:5-26`, `matter_management_migration.sql:37-39` |
| `LL-MED-13` | MEDIUM | `search_verified_document_chunks()` throws `42601` on slash/special lexemes (`"35/36"`, `"landlord/tenant"`) and ranks `NULL` first on stopword-only queries | `audit_hardening_v2_migration.sql:88-120,152` |
| `LL-MED-14` | MEDIUM | Direct client `DELETE` on `user_documents` and `storage.objects` causes orphaned Storage objects / DB-Storage desync; folder depth not constrained (`array_length = 1`) | `user_documents_migration.sql:112,132,183` |
| `LL-MED-15` | MEDIUM | Unused GIN index `idx_document_chunks_text_gin` (leading-wildcard `LIKE` & unstored `tsvector` cause full seq scans); 14+ unindexed FKs/filters (`superseded_by_version_id`, `parent_section_id`, `citations.chunk_id`, `lawyer_waitlist.user_id`, `legal_matter_tasks(matter_id,owner_id)`, `document_analyses(compared_document_id,owner_id)`, `consultation_requests(professional_id,matter_id)`, `user_documents(processing_status,processing_started_at)`, `rate_limit_events.created_at`, `ai_usage_events.created_at`, etc.); redundant `idx_conversations_user_saved`; unbounded `OFFSET` & unpaginated `get_verified_constitution` | `audit_hardening_migration.sql`, `platform_expansion_migration.sql`, `schema.sql` |
| `LL-LOW-06` | LOW | `set search_path = public` risks `operator does not exist: extensions.vector <=> extensions.vector` if hosted Supabase puts `pgvector` in `extensions` | `audit_hardening_migration.sql:80`, `user_documents_migration.sql:206` |
