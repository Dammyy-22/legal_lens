# LegalLens — Functional Test Report (Feature Reality Matrix)

**Assessment Date:** 2026-12-21  
**Scope:** Reality check of all 16 `/dashboard/*` modules, landing page, and auth flows — distinguishing real DB/Edge-backed functionality from broken, inert, unseeded, or static UI.  
**Note:** Authenticated live browser execution is **BLOCKED** (no staging accounts/Playwright). Statuses reflect verified static code + Edge/SQL compatibility + unauthenticated live HTTP probes.

---

## 1. Functional Reality Matrix (All 16 Dashboard Modules)

| Route | Backing | Real Persistence / APIs | Confirmed Defects / Inert / Unseeded Reality | Status |
|---|---|---|---|---|
| `/` (`app/page.tsx`) | Static SSG | Renders live (`200`, `55.8 KB`, `100.2 rps` at `c=25`) | `<header>`/`<footer>` inside `<main>`; no `/privacy` or `/terms` links; no OG/canonical metadata | **PARTIAL** |
| `/auth/*` (5 routes) | Real (Supabase Auth) | Login, Register, Forgot, Reset, PKCE `/auth/callback` | Missing `emailRedirectTo` on register; no password hint on reset; whitespace password bypass (`LL-MED-01`); swallowed forgot-password errors (`LL-LOW-01`); no MFA (`LL-HIGH-12`) | **PARTIAL** |
| `/dashboard` | Real (DB SSR) | Reads 6 tables (`conversations`, `user_documents`, `legal_matters`, `legal_matter_tasks`, `saved_searches`, `user_notifications`); inline rename | Executes `UPDATE conversations` during SSR GET (`page.tsx:92-99`, `LL-MED-18`); `LegalFactOfTheDay` hardcoded 8-fact array (`hydration` date mismatch risk); unvalidated `link_href` (`LL-MED-09`) | **PARTIAL** |
| `/dashboard/ask` | Real (DB + EF) | `ask` Edge Function, `conversations`/`messages`/`citations`, consent RPCs | **Voice dictation BROKEN** by `Permissions-Policy: microphone=()` (`LL-HIGH-15`); **ignores Settings `preferred_language` & `default_plain_language`** (`LL-MED-17`); hard caps 15 threads / 40 msgs; high-risk titling bypasses budget (`LL-HIGH-11`) | **PARTIAL** |
| `/dashboard/search` | Real (DB + EF) | `legal` EF (`search`, `amendments`, `integrations`, Laws.Africa); `saved_searches` & `research_history` | **`alert_enabled` toggle is INERT** (no backend/cron/trigger reads it, `LL-MED-17`); `include_external=true` leaks raw `q` without consent (`LL-HIGH-11`); hard caps 20/30/30 | **PARTIAL** |
| `/dashboard/constitution` | Real (EF) | `legal?mode=constitution` | Loads full constitution at once (no pagination); search `<input>` has no label (`LL-HIGH-16`) | **PARTIAL** |
| `/dashboard/cases` | Real (EF), **unseeded** | `legal?mode=case_law` + `run-agent` (`legal_research`) | **Zero `case_law` seed SQL or PDFs** in repo; empty `q` loads 10k chunks into RAM (`LL-MED-05`) | **PARTIAL** |
| `/dashboard/documents` | Real (DB + Storage + 4 EFs) | Signed upload, OCR, Q&A, 6 analyses, chunks | **Uploads BROKEN by `LL-CRIT-01`** (`enforce_user_document_quota` `42501`); **compared doc delete crashes `23502`** (`LL-HIGH-04`); **PII bypass** (`LL-CRIT-02`); **DOCX bomb** (`LL-HIGH-09`); HNSW recall collapse (`LL-HIGH-07`) | **FAIL** |
| `/dashboard/drafting` | Real (DB + EF) | `draft-document` EF (16 templates), `generated_documents` CRUD | Client `maxLength={300}` vs server `160` (`LL-MED-17`); template switch keeps stale inputs; flashes empty state on mount (`LL-MED-20`); 5,600-char guard cutoff (`LL-HIGH-08`) | **PARTIAL** |
| `/dashboard/agents` | Real (DB + EF) | `run-agent` EF (10 agents), `agent_runs` CRUD | **Fake `draft_leakage_guard`**, XML breakout, uncited hallucination return (`LL-HIGH-08`); false citation verification (`LL-MED-04`); flashes empty state & bare empty `<select>` (`LL-MED-20`) | **FAIL** |
| `/dashboard/matters` | Real (DB + EF) | Full CRUD across 5 tables + `run-agent` (`case_analysis`) | Unbounded queries (no `.limit()`); 10 unlabelled inputs (`LL-HIGH-16`); blank empty tabs on closed matters (`LL-MED-20`) | **PARTIAL** |
| `/dashboard/intake` | Real (DB) + Client Wizard | Saves intake brief to 5 `legal_matters*` tables; Lawyers handoff | Guided brief compilation is client-side deterministic template (transparent) | **PASS** *(static review; live E2E blocked)* |
| `/dashboard/rights` | Hybrid | 9 static guides + live `legal?mode=search` | Static situations/agency links (no DB versioning) | **PARTIAL** |
| `/dashboard/compliance` | Real (DB + EF) | `compliance_assessments` & `compliance_checklist_items` CRUD + `run-agent` | Weighted score is client-side; NDPA 2023 statute PDF missing from corpus (`LL-MED-16`); 3 unlabelled inputs (`LL-HIGH-16`); missing duplicate-submit guard | **PARTIAL** |
| `/dashboard/lawyers` | Real (DB), **unseeded / no admin UI** | `legal_professionals` & `consultation_requests` | **No seed SQL & admin CRUD blocked by `GRANT SELECT`-only** (`LL-HIGH-06`); cross-tenant `matter_id` FK & status forgery (`LL-HIGH-05`); 4 unlabelled inputs; past dates allowed | **FAIL** |
| `/dashboard/notifications` | Real (DB), **manual & prefs ignored** | `user_notifications` & `notification_preferences`; manual "Sync reminders" | **4 of 6 alert categories never produced anywhere**; `handleSyncReminders` ignores `deadline_reminders` / `compliance_reminders` toggles (`LL-MED-17`); unvalidated `link_href` (`LL-MED-09`) | **PARTIAL** |
| `/dashboard/settings` | Real (Auth + DB), **partially dead** | Profile, password, sessions, prefs, consent | **No Delete Account / Export Data** (`LL-HIGH-13`); **`preferred_language`/`default_plain_language` never read** (`LL-MED-17`); no current-password check (`LL-MED-02`); consent fallback leaks SQL (`LL-MED-10`) | **PARTIAL** |
| `/dashboard/admin` | Real (DB + RLS) | `app_metadata.role === 'admin'` corpus review | No MFA/`aal2` (`LL-HIGH-12`); unconstrained `legal_source_versions` `UPDATE` (`LL-MED-11`); race between Verify & Reject buttons (`LL-MED-17`); no `legal_professionals` admin tab | **PARTIAL** |

---

## 2. Primary Functional Findings (`LL-MED-17`)

### `LL-MED-17` — Inert Settings/Alerts, Drafting Validation Mismatch & Missing Duplicate-Submit Guards
1. **Finding ID:** `LL-MED-17`
2. **Category:** H (Form Validation) / Functional QA
3. **Test name:** End-to-end UI promise vs. backend/client wiring
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Settings, Ask, Search, Notifications, Drafting, Admin, Compliance, Auth OAuth
7. **Affected file or endpoint:** `apps/web/app/dashboard/{ask,search,notifications,drafting,compliance,documents}/page.tsx`, `apps/web/app/dashboard/admin/AdminCorpusReview.tsx`, `apps/web/app/auth/{login,register}/page.tsx`
8. **Description:** Multiple persisted UI controls do nothing at runtime, validation limits disagree with the server, and mutation buttons lack duplicate-submit locking.
9. **Technical evidence:**
   - `ask/page.tsx:86,88` hardcodes `language='en'` and `plainLanguage=false`, ignoring `user_metadata.preferred_language`/`default_plain_language` saved in `settings/page.tsx:272-277`.
   - `notifications/page.tsx:94-178` (`handleSyncReminders`) never reads `prefs.deadline_reminders` or `prefs.compliance_reminders`; 4/6 alert categories (`legislation`, `regulatory`, `saved_search`, `document`) and `saved_searches.alert_enabled` have zero backend producers.
   - `drafting/page.tsx:612` uses `maxLength={300}` vs server `draft-document/index.ts:111` `>160` HTTP 400; switching templates retains stale `structuredInputs`; client permits 1-char submission while server requires ≥20 chars.
   - No busy/disabled guards on Google OAuth buttons, document Retry button, compliance add-item submit, or mutually exclusive Verify/Reject buttons in `AdminCorpusReview.tsx:245-259`.
10. **Reproduction steps:** Set preferred language in Settings -> open Ask (still `'en'`). Enter 200-char recipient in Drafting -> HTTP 400. Double-click Retry in Documents.
11. **Expected behavior:** Saved preferences honored; client/server validation aligned; async buttons disable while pending; inert alert toggles clearly labeled or implemented.
12. **Actual behavior:** Silent divergence between UI state and behavior.
13. **Security or business impact:** User confusion, failed form submissions, concurrent duplicate processing/OAuth requests, misleading alert expectations.
14. **Recommended remediation:** Wire Settings prefs into `ask/page.tsx`; enforce `notification_preferences` in `handleSyncReminders`; hide or label future alert types; align Drafting limits to 160 / ≥20 chars and scope inputs per template; disable buttons during in-flight mutations.
15. **Verification criteria:** Changing language in Settings updates Ask default; disabling deadline reminders stops reminder creation; Verify disables Reject while pending.
