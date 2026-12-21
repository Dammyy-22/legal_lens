# LegalLens — Privacy, Legal Terms & Data Governance Report (NDPA 2023)

**Categories Covered:** **AK** (Privacy Policy), **AL** (Terms of Service), **AM** (Account Deletion) + Consent Governance & Cross-Border Transfers  
**Assessment Date:** 2026-12-21  
**Legal Review Notice:** This technical audit evaluates compliance gaps against the **Nigeria Data Protection Act (NDPA) 2023** as a design reference. It does **not** constitute legal advice or a formal compliance certification. LegalLens's Privacy Policy, Terms of Service, and Data Processing Agreements **must be reviewed and approved by a qualified Nigerian legal practitioner**.

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **AK. Privacy Policy** | **FAIL** | **0.5** | **`/privacy` returns HTTP `404`**, `docs/legal/` is empty (`0` files), zero NDPA 2023 disclosures, consent policy `'2026-11-v1'` points to no readable document (`LL-HIGH-14`) |
| **AL. Terms of Service** | **FAIL** | **0.5** | **`/terms` returns HTTP `404`**, zero Terms acceptance checkbox on `/auth/register`, only brief inline "not legal advice" disclaimers (`LL-HIGH-14`) |
| **AM. Account Deletion** | **NOT IMPLEMENTED** | **0.0** | Zero self-service account deletion UI, zero `delete-account` Edge Function, zero `auth.admin.deleteUser`, zero Storage object cleanup (`ON DELETE CASCADE` leaves `user-documents` orphaned!), zero DSAR export (`LL-HIGH-13`) |

---

## 2. Detailed Findings (15-Field Format)

### `LL-HIGH-13` — Complete Absence of Self-Service Account Deletion, Storage Erasure & DSAR Export
1. **Finding ID:** `LL-HIGH-13`
2. **Category:** AM (Account Deletion) / NDPA 2023 Data Subject Rights
3. **Test name:** Complete account erasure, orphan object cleanup, and data portability
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Settings Privacy tab, Backend Edge Functions, Supabase Storage
7. **Affected file or endpoint:** `apps/web/app/dashboard/settings/page.tsx:772-803`, `supabase/functions/`, `database/`
8. **Description:** LegalLens provides no "Delete account" button, no account-deletion Edge Function, no `auth.admin.deleteUser` call, and no full data export ("Download my data"). Crucially, while most Postgres user tables specify `ON DELETE CASCADE` on `auth.users(id)`, **Supabase Storage objects in `user-documents` are NOT deleted by SQL `ON DELETE CASCADE`**, leaving private uploaded legal PDFs/DOCX/images permanently orphaned unless explicitly removed via Storage API. Users also cannot delete `user_consent_events`, `ai_usage_events`, or `lawyer_waitlist` records.
9. **Technical evidence:** Repo-wide search returned `0` matches for `deleteUser` or account deletion routes/UI.
10. **Reproduction steps:** Sign in -> Settings -> Privacy & AI consent tab; observe only links to manually manage documents/matters/drafts.
11. **Expected behavior:** Re-authenticated self-service account deletion that purges Storage objects (`${user.id}/*`), deletes/anonymizes non-cascading tables per documented retention policy, revokes sessions, and calls `auth.admin.deleteUser()`; plus machine-readable DSAR export.
12. **Actual behavior:** Completely absent (`NOT IMPLEMENTED`).
13. **Security or business impact:** Direct non-compliance with NDPA 2023 right to erasure (Section 34) and data portability, plus retained sensitive legal files after user requests deletion.
14. **Recommended remediation:** Build authenticated `delete-account` Edge Function (requiring recent password/reauth check) cleaning Storage objects first, handling audit retention exceptions transparently, revoking sessions, and deleting the `auth.users` record; add a "Download my data" JSON/ZIP export endpoint and Settings UI.
15. **Verification criteria:** Synthetic test user uploads a PDF, creates a matter/conversation, invokes Delete Account -> verify zero DB rows, zero Storage objects under `${user.id}/`, and rejected login/refresh token.

### `LL-HIGH-14` — Missing `/privacy` (404) & `/terms` (404), Empty `docs/legal/`, No Registration Acceptance & Unlinked Consent Version
1. **Finding ID:** `LL-HIGH-14`
2. **Category:** AK (Privacy Policy) / AL (Terms of Service) / K (Informed Consent)
3. **Test name:** Existence, accuracy, accessibility, and linkage of legal policies
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Public web routes, `docs/legal/`, `/auth/register`, `ConsentSettings`
7. **Affected file or endpoint:** `apps/web/app/privacy` (missing), `apps/web/app/terms` (missing), `docs/legal/` (empty), `apps/web/app/auth/register/page.tsx:116-242`, `apps/web/lib/consent.ts:6`, `apps/web/components/ConsentSettings.tsx:76-80`
8. **Description:** Both `/privacy` and `/terms` return live HTTP `404`, and `docs/legal/` contains 0 files. Registration creates accounts with zero Terms/Privacy acknowledgment. Consent version `'2026-11-v1'` is stored in `user_consent_events` without linking to any full policy text explaining subprocessors, retention, rights, cross-border transfers, or DPO contact — despite LegalLens's own NDPA 2023 compliance module advising businesses to publish these exact disclosures.
9. **Technical evidence:** Live `next start` probe returned `status: 404` for both `/privacy` and `/terms`; `Get-ChildItem docs/legal` returned empty.
10. **Reproduction steps:** Request `GET /privacy` and `GET /terms`; inspect `/auth/register` form.
11. **Expected behavior:** Public, versioned, lawyer-reviewed Privacy Policy (`/privacy`) and Terms of Service (`/terms`), linked from footer, auth pages, Settings, and every consent checkbox; explicit Terms acceptance recorded server-side at registration.
12. **Actual behavior:** Both pages 404; no legal documents exist anywhere in the repo.
13. **Security or business impact:** Violates NDPA 2023 transparency/informed-consent obligations (Sections 26–27); leaves platform exposed to liability without binding AI disclaimers, acceptable-use terms, limitation of liability, or governing-law clauses.
14. **Recommended remediation:** Engage a qualified Nigerian legal practitioner to draft/review Privacy Policy (covering controller identity, DPO email, lawful bases, cross-border transfers to subprocessors below, retention, cookies/localStorage, NDPC complaint rights) and Terms of Service (platform limits, AI error disclaimers, no lawyer-client relationship, IP, termination, liability caps, Nigerian dispute resolution). Publish at `/privacy` and `/terms` and link from `ConsentSettings`, footer, and signup.
15. **Verification criteria:** `/privacy` and `/terms` return `200` with version `'2026-11-v1'` matching `consent.ts`; registration requires and persists Terms acceptance.

---

## 3. Actual Subprocessor & Cross-Border Data Flow Inventory (For Privacy Policy Accuracy)

Any published Privacy Policy MUST accurately disclose these real external recipients discovered in code:

| Recipient / Subprocessor | Data Sent | Redaction / Safeguards | Current Gap |
|---|---|---|---|
| **Supabase (EU Central — `eu-central-1` pooler)** | Auth data, profile, conversations, matters, drafts, private uploaded documents (`user-documents`) | TLS, RLS, private bucket | No app-level encryption; hosted PITR unverified |
| **OpenRouter (ZDR-locked routing)** | Prompts, legal Q&A, private doc chunks, drafting facts, scanned images (Vision fallback) | `{ zdr: true, data_collection: 'deny' }` | **`LL-CRIT-02` bypasses PII redaction for ALL private docs** |
| **Groq (optional)** | Prompt guard slices, fast query rewrite, Class A fallback, titling | `GROQ_ZDR_CONFIRMED` gate for B/C | **`LL-HIGH-11`**: `ask:344` drops `effectiveDataClass` on empty retrieval |
| **Laws.Africa Content API v3 (optional)** | Search query string `q` when `include_external=true` | Intended for Class A public search | **`LL-HIGH-11`**: raw `q` sent without redaction or consent |
| **Self-hosted OCR Gateway / vLLM (optional)** | Full PDF/image bytes (≤15 MiB) | Bearer key ≥32 chars | Runs as `root` on `ThreadingHTTPServer` (`LL-HIGH-18`) |
| **Fontshare (`api.fontshare.com` / `cdn.fontshare.com`)** | Visitor IP / browser headers for display font | External `<link>` | Not disclosed; removable by using bundled `Space Grotesk` |
| **Unsplash (`images.unsplash.com`)** | Visitor IP / browser headers for 6 editorial images | `next/image` proxy | Not disclosed; self-host recommended |
