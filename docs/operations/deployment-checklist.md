# Staging and production deployment checklist

This runbook deploys the Next.js app and Supabase Edge Functions, then validates
the live ask and legal-search endpoints. Use a staging Supabase project first.
Do not run the admin review helper as written: it uses the service-role key to
approve the first pending corpus version it finds, rather than exercising the
admin user's RLS permissions or testing rejection.

## 1. Required values and where they belong

| Variable | Used by | Where to configure it |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Next.js browser client | Vercel project environment, for Preview and Production separately |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Next.js browser client | Vercel project environment; this is the publishable/anon key, not the service-role key |
| `SUPABASE_URL` | Supabase CLI smoke test | Set in the shell running the smoke test; Edge Functions receive it from Supabase |
| `SUPABASE_ANON_KEY` | Supabase CLI smoke test | Set in the shell running the smoke test; Edge Functions receive it from Supabase |
| `OPENROUTER_API_KEY` | Chat generation and embeddings for `ask`, document processing, document Q&A, and drafting | Supabase Edge Function secret |
| `OPENROUTER_MODEL` | Optional OpenRouter chat model slug; defaults to `openai/gpt-4.1-mini` | Supabase Edge Function secret |
| `OPENROUTER_EMBEDDING_MODEL` | Optional OpenRouter embedding model; must return 1536 dimensions; defaults to `openai/text-embedding-3-small` | Supabase Edge Function secret |
| `OPENAI_API_KEY` | Corpus ingestion scripts, if used | Ingestion environment/secret store; not required by user-facing Edge Functions |
| `UNLIMITED_OCR_GATEWAY_URL` | Scanned PDF processing Edge Function | Supabase Edge Function secret; private HTTPS URL of the OCR gateway |
| `UNLIMITED_OCR_GATEWAY_KEY` | Scanned PDF processing Edge Function | Supabase Edge Function secret; shared bearer key for the OCR gateway |
| `OCR_GATEWAY_API_KEY` | OCR gateway | Gateway deployment secret; must match `UNLIMITED_OCR_GATEWAY_KEY` |
| `VLLM_API_BASE_URL` | OCR gateway | Gateway deployment variable; OpenAI-compatible vLLM `/v1` endpoint |
| `VLLM_API_KEY` | OCR gateway | Gateway deployment secret, only if the vLLM endpoint requires a key |
| `ALLOWED_ORIGINS` | Exact CORS allowlist (required in staging/production; fails closed if unset) | Supabase Edge Function secret (comma-separated origins) |
| `RATE_LIMIT_BACKEND` | Distributed rate limiting (`supabase` uses atomic Postgres `consume_rate_limit_for_user` RPC) | Supabase Edge Function secret; set to `supabase` in staging/production |
| `AI_DAILY_TOKEN_BUDGET` | Optional daily per-user AI token ceiling (default `100000`) | Supabase Edge Function secret |
| `GROQ_API_KEY` | Optional prompt-injection screening & fast Class A rewriting | Supabase Edge Function secret |
| `GROQ_ZDR_CONFIRMED` | Set `true` only after contractual Groq ZDR confirmation | Supabase Edge Function secret |
| `GEMINI_API_KEY` | Optional Gemini fallback (public Class A queries only) | Supabase Edge Function secret |
| `LAWS_AFRICA_API_TOKEN` | Optional Laws.Africa Content API v3 public legislation search | Supabase Edge Function secret |
| `SUPABASE_AUTH_EMAIL` | Live smoke-test login | Staging-only test user credentials in the shell/CI secret store |
| `SUPABASE_AUTH_PASSWORD` | Live smoke-test login | Staging-only test user credentials in the shell/CI secret store |
| `SUPABASE_PROJECT_REF` | Supabase CLI target | Deployment shell or CI secret/variable; project ref is not a credential |

Never add `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`,
`OPENAI_API_KEY`, `UNLIMITED_OCR_GATEWAY_KEY`, or `VLLM_API_KEY` to a
`NEXT_PUBLIC_*` variable or the web app's `.env` file.
The `SUPABASE_SERVICE_ROLE_KEY` must not be needed for the user-facing
smoke-test script.

## 2. Prepare the project

Install and authenticate the Supabase CLI, then link the intended staging
project. Check the project ref carefully before applying SQL or deploying:

```powershell
npm install --global supabase
supabase login
$env:SUPABASE_PROJECT_REF = "your-staging-project-ref"
supabase link --project-ref $env:SUPABASE_PROJECT_REF
```

The database setup currently lives in root-level SQL scripts, not in
`supabase/migrations/`. Apply all 11 SQL files in the exact order below in the
linked project's Supabase Dashboard SQL Editor (do not run `database/ci/` or
`database/tests/` on a hosted project):

1. `database/schema.sql` (apply once to a fresh database)
2. `database/user_documents_migration.sql`
3. `database/waitlist_migration.sql`
4. `database/matter_management_migration.sql`
5. `database/lexical_search_migration.sql`
6. `database/user_consent_migration.sql`
7. `database/audit_hardening_migration.sql`
8. `database/ai_provider_hardening_migration.sql`
9. `database/audit_hardening_v2_migration.sql`
10. `database/platform_expansion_migration.sql`
11. `database/security_remediation_v3_migration.sql` (rollback available at `database/rollbacks/security_remediation_v3_rollback.sql`)

Do not run `supabase db push` until the project has versioned migrations; it will not
apply these root-level SQL files.

After schema application, verify in the SQL Editor that:

- `public.rate_limit_events` exists and has RLS enabled.
- `public.match_document_chunks(vector, float, int)` exists and execute is
  restricted to `authenticated`.
- `public.search_verified_document_chunks(text, integer)` exists and execute is
  restricted to `authenticated`.
- an ordinary test user cannot read unverified versions or their sections.
- the staged admin account has `app_metadata.role = "admin"` and can read the
  review queue.
- there is at least one correctly reviewed, verified, current version with
  embedded chunks for the ask-path test.

In Supabase Auth project settings, review the access-token expiry, inactivity
and maximum session lifetime policies, refresh-token reuse detection, email
confirmation and password policy. Require MFA for administrator accounts.
Test expiry, refresh, local logout, and global logout using dedicated staging
accounts before production.

The web dashboard signs out after one hour without local user activity. Configure
the matching server-side policy in **Authentication → Sessions → Inactivity
timeout** to `1 hour`; set **JWT expiry** to `15 minutes` so an already-issued
access token has a bounded validity window after a session expires. The
`supabase/config.toml` values apply to local Supabase development only and do
not update a hosted project's dashboard settings.

The document feature uses a private Storage bucket named `user-documents`,
limits each upload to 15 MiB, and limits each account to 20 file reservations
(at most 300 MiB using the bucket's per-file limit). It
supports PDF, DOCX, and UTF-8 TXT. Scanned/image PDFs without selectable text
are OCR'd on up to 10 scanned pages per PDF by the separately deployed
Unlimited-OCR gateway. The gateway rasterizes PDF pages with PyMuPDF and
forwards them to Baidu's Unlimited-OCR model over its OpenAI-compatible
vLLM/SGLang API. Expose the gateway only over private HTTPS, require a strong
shared bearer key, and keep it network-restricted to the model endpoint. Its
Docker build is in `services/unlimited-ocr-gateway/`; configure
`OCR_GATEWAY_API_KEY`, `VLLM_API_BASE_URL`, and (if required) `VLLM_API_KEY`.
Set `UNLIMITED_OCR_GATEWAY_URL` and the same key as
`UNLIMITED_OCR_GATEWAY_KEY` in Supabase Edge Function secrets. Extracted text is
sent to OpenRouter for embeddings and relevant retrieved passages are sent to
OpenRouter for document Q&A. The Documents page requires user acknowledgement
before upload. Drafting separately requires explicit consent before user-provided
descriptions are sent to OpenRouter.

## 3. Set Edge Function secrets and deploy

Supply key values from a password manager or CI secret store; do not commit
them or paste them into a tracked file. In PowerShell, use the following
command shape with values supplied by your secret manager:

```powershell
supabase secrets set --project-ref $env:SUPABASE_PROJECT_REF `
  ALLOWED_ORIGINS="https://app.example.com,https://preview.example.com" `
  OPENROUTER_API_KEY="your-openrouter-api-key" `
  OPENROUTER_MODEL="openai/gpt-4.1-mini" `
  OPENROUTER_EMBEDDING_MODEL="openai/text-embedding-3-small" `
  UNLIMITED_OCR_GATEWAY_URL="https://private-ocr-gateway.example.com" `
  UNLIMITED_OCR_GATEWAY_KEY="your-shared-ocr-gateway-key" `
  RATE_LIMIT_BACKEND="supabase"

supabase functions deploy ask --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy draft-document --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy legal --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy create-user-document-upload --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy process-user-document --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy ask-user-document --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy analyze-document --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy run-agent --project-ref $env:SUPABASE_PROJECT_REF
supabase functions deploy delete-account --project-ref $env:SUPABASE_PROJECT_REF
supabase functions list --project-ref $env:SUPABASE_PROJECT_REF
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are supplied
by the Supabase Edge Function runtime; do not set them as secrets manually. Deploy
without disabling JWT verification. See `supabase/functions/.env.example` for the
complete template.

With `security_remediation_v3_migration.sql` applied, `RATE_LIMIT_BACKEND=supabase`
enforces atomic, shared quotas across Edge Function instances via the
`service_role`-only `consume_rate_limit_for_user` RPC, and usage accounting uses
`record_ai_usage_for_user`. Direct `EXECUTE` grants on `consume_rate_limit` and
`record_ai_usage` are revoked from `authenticated`.

### Backup, recovery & rollback targets

- **Recommended targets:** RPO ≤ 24 hours (daily automated backup; enable PITR before general availability for RPO ≤ 5 minutes) and RTO ≤ 2 hours.
- **Database rollback (v3):** run `database/rollbacks/security_remediation_v3_rollback.sql` only after rolling back Edge Functions that depend on `consume_rate_limit_for_user` / `record_ai_usage_for_user`.
- **Web app rollback:** redeploy/promote the prior verified Vercel deployment.

## 4. Configure and build the web app

In the Vercel project, set `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` for the matching Preview/Production environment.
Do not set server secrets as `NEXT_PUBLIC_*` values.

Build locally before promoting:

```powershell
Push-Location apps/web
npm ci
npm run build
Pop-Location
```

Deploy a Preview/staging build first. Confirm sign-in, dashboard access, and
the protected admin route against the staging Supabase project before promoting
the same commit to Production.

## 5. Run live endpoint smoke tests

Use a dedicated staging test account. It must be an ordinary authenticated
user, not an admin or service-role token. In PowerShell, set the URL, anon key,
and test credentials from the staging secret store, then run:

```powershell
$env:SUPABASE_URL = "https://your-staging-project-ref.supabase.co"
$env:SUPABASE_ANON_KEY = "your-staging-anon-key"
$env:SUPABASE_AUTH_EMAIL = "staging-smoke-user@example.test"
$env:SUPABASE_AUTH_PASSWORD = "staging-test-user-password"
node .\scripts\validation\supabase-e2e-smoke.mjs
```

The script signs in through Supabase Auth, calls `/functions/v1/ask`, then
calls `/functions/v1/legal?mode=search`. Both endpoints must return success;
inspect the answer and citations, not only the HTTP status. A passing response
does not establish answer quality by itself.

Clear the credentials from the current PowerShell process when finished:

```powershell
Remove-Item Env:SUPABASE_URL, Env:SUPABASE_ANON_KEY, Env:SUPABASE_AUTH_EMAIL, Env:SUPABASE_AUTH_PASSWORD
```

The script exits non-zero (code `1`) when required variables are absent so a
skipped smoke test in CI cannot be mistaken for a passing release gate.

After applying `database/user_documents_migration.sql`, deploying all three
document functions, and configuring the private OCR gateway,
test document processing in staging with a non-sensitive text-based PDF,
DOCX, and TXT, plus a scanned PDF that must be recognized and indexed.
Also confirm PDFs with more than 10 scanned pages fail with a clear limit message.
Verify a second ordinary account cannot list, download, question, or cite the
first account's document. Check that retrying processing does not leave duplicate
chunks, the per-account quotas reject excess records, and deleting a document
removes its private object, chunks, questions, and citations.

## 6. Exercise admin approval and rejection in staging

Perform this through the deployed admin UI with the staging admin account and
a disposable, unverified corpus version:

1. Confirm an ordinary user cannot see the test version or its sections.
2. Sign in as the admin, open the corpus review page, expand the test version,
   and inspect the source text and attribution.
3. Verify the test version with reviewer notes. Confirm the database records
   `verified`, `verified_by`, `verified_at`, `review_notes`, `reviewed_by`, and
   `reviewed_at`, and that an ordinary user can now retrieve it.
4. In a separate disposable version, reject it with notes. Confirm it remains
   unverified, has `status = 'rejected'`, and stays invisible to ordinary users
   and retrieval.
5. Confirm a non-admin cannot perform either review action.

Do not run `scripts/validation/admin-review-flow.mjs` against production or
staging as currently implemented. It selects the first pending version and
updates it with a service-role key; it neither tests admin RLS nor tests both
decisions. Replace it with a controlled fixture-based test before automating
admin review mutations.

## 7. Assistant and retrieval release checks

- Ask a question with a known verified source. Check the answer against that
  source and confirm every returned citation identifies a retrieved chunk.
- Ask a question outside the corpus and confirm the assistant declines to
  speculate.
- Test a high-risk prompt and confirm the safety-first response is returned.
- Confirm the source URL and section label shown for citations match the
  verified version.
- Review a small, documented legal-question benchmark set before changing
  similarity thresholds or promoting a new retrieval-ranking version.
- Check Edge Function logs for provider, retrieval, persistence, and rate-limit
  failures after the smoke tests.

## Release gate

Do not promote to production until staging checks pass, a human reviewer has
exercised both approval and rejection, a verified source is searchable, the
assistant's answers and citations have been reviewed, and the production
rate-limiter has shared atomic enforcement. The live smoke test is not a
substitute for these checks.
