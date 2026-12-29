# Administrator Operations Guide

## Daily Routine

1. Check `/admin/dashboard` for failed documents, failed AI requests, open security events, and pending legal source reviews.
2. Review `/admin/security` for `high` or `critical` events (`unauthorized_admin_action`, `admin_private_document_inspection`).
3. Verify `/admin/legal-knowledge` for unverified legislation versions before publishing.

## Assigning & Revoking Roles

- Only a `super_admin` may assign or revoke `super_admin`.
- Every assignment requires a written justification stored permanently in `admin_audit_events`.
- To protect continuity, always maintain **at least two** verified `super_admin` accounts (the DB blocks revoking the last active one).
- Prefer least-privilege roles (`support_admin`, `legal_content_admin`, `ai_admin`, `security_auditor`) over granting `super_admin`.

## High-Risk Operations (Two-Person Approval)

Submit requests under `/admin/approvals` for deleting a Super Admin, changing root permissions, disabling critical security controls, bulk operations, or emergency access. A **different** authorized administrator must approve or reject the request.

## Inspecting User Accounts & Private Data

- User metadata and usage counts are visible under `/admin/users`.
- Private uploaded documents and chat transcripts are **never** shown in list views.
- Accessing private chunks (`documents.inspect`) requires the `documents.inspect` permission, a 10+ character investigation reason, and automatically creates both an audit log entry and a `security_events` alert.

## Emergency Owner Recovery

If all active admin sessions are lost, the platform owner must authenticate directly to Supabase Dashboard (with project MFA) and execute a scoped recovery assignment via SQL Editor, then rotate credentials and log an incident under `/admin/privacy-compliance`.
