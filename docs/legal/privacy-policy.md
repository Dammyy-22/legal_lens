# LegaLens Privacy & AI Processing Policy

**Policy Version:** `2026-11-v1`  
**Effective Date:** 2026-12-21  
**Status:** Draft for review and formal sign-off by a qualified Nigerian legal practitioner before public production launch.

## 1. Who We Are & Contact
LegaLens is an AI-powered Nigerian legal information platform.  
**Privacy & Data Protection Contact / DPO:** Replace with appointed DPO email before public launch (e.g., `privacy@legallens.ng`).

## 2. Personal Data We Collect
- **Account & Profile Data:** Full name, email address, Nigerian state/city (optional), phone number (optional), authentication identifiers, and UI preferences.
- **User Content:** Legal questions, conversation history, private uploaded documents (PDF, DOCX, UTF-8 TXT, PNG, JPEG), generated drafts, legal matter notes/timelines/tasks, saved searches, and compliance checklists.
- **Operational & Audit Data:** Append-only AI consent records (`user_consent_events`), rate-limit events, and AI token/latency/cost telemetry (`ai_usage_events`).

## 3. Lawful Bases Under the Nigeria Data Protection Act (NDPA) 2023
- **Contract / Service Delivery:** Account creation, authentication, storage, research, and matter organization.
- **Explicit, Withdrawable Consent:** Processing your questions (`legal_qa`), private uploaded documents (`private_document_processing`), and drafting facts (`drafting_assistance`) through external AI providers. You can withdraw consent at any time in **Settings → Privacy & AI consent**.
- **Legitimate Interests / Security:** Fraud prevention, rate limiting, and audit integrity.

## 4. Subprocessors & Cross-Border Data Transfers
To deliver the service, LegaLens relies on the following processors (located outside Nigeria where noted):
- **Supabase (`eu-central-1`):** Authentication, PostgreSQL database, and private Storage (`user-documents`).
- **OpenRouter (Zero Data Retention locked):** Primary AI inference, embeddings, and Vision OCR fallback with `{ zdr: true, data_collection: "deny" }` enforced on every request. LegaLens redacts detected NIN, BVN, NUBAN account numbers, payment cards, Nigerian phone numbers, and personal emails before sending prompts.
- **Groq (Optional):** Prompt-injection screening and fast Class-A public query rewriting (blocked for private documents / PII unless Zero Data Retention is contractually confirmed).
- **Laws.Africa Content API v3 (Optional):** Public legislation lookup when you explicitly enable external results (queries are PII-redacted before transmission).
- **Self-Hosted OCR Gateway (Optional):** Optical character recognition for scanned PDFs/images over authenticated HTTPS.
- **Paystack (When paid billing is enabled):** Subscription checkout, webhook verification, and refund processing. LegaLens never stores full card PAN, CVV, PIN, or Paystack authorization tokens.
- **Sentry (Optional, when configured):** Error telemetry with strict scrubbing of emails, NIN/BVN, phone numbers, card numbers, tokens, and document contents prior to transmission.
- **Fontshare / Unsplash:** Display font and editorial imagery delivery (receives standard HTTP request metadata such as IP address).

## 5. Cookies & Local Storage
LegaLens uses strictly necessary authentication session cookies (`SameSite=Lax`, `Secure` in production) managed by Supabase Auth, plus local browser storage strictly for idle-timeout activity tracking. We do not use advertising or third-party tracking cookies.

## 6. Retention & Deletion
Account data, conversations, uploaded documents, drafts, and matters are retained while your account is active. You may delete individual documents, drafts, or conversations at any time, or permanently erase your account and all stored files via **Settings → Privacy & AI consent → Delete account**. Minimal security/audit logs may be retained only as required by law or dispute prevention.

## 7. Your Rights Under NDPA 2023
You have the right to: access your data (**Settings → Download my data**), rectify inaccurate profile data, erase your account and stored files, withdraw AI processing consent, restrict or object to certain processing, and lodge a complaint with the **Nigeria Data Protection Commission (NDPC)** at https://ndpc.gov.ng.
