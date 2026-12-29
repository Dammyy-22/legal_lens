# LegaLens — Qualified Nigerian Legal Counsel Review Checklist (P3)

**Status:** `PENDING QUALIFIED NIGERIAN COUNSEL REVIEW`  
**Documents under review:** `/privacy` ([privacy-policy.md](file:///c:/Users/hp/Documents/legal_lens/docs/legal/privacy-policy.md)), `/terms` ([terms-of-service.md](file:///c:/Users/hp/Documents/legal_lens/docs/legal/terms-of-service.md)).  
**Governing framework reference:** Nigeria Data Protection Act (NDPA) 2023 & NDPC General Application and Implementation Directive (confirm current operative requirements with counsel).

> **Important:** Technical controls documented in this codebase do **not** constitute legal compliance certification. Do not remove the counsel-review disclaimer banner until formal written sign-off is received.

| # | Review Area | Current Technical Representation | Counsel Review Status |
|---:|---|---|---|
| 1 | Personal data collection | Account details, queries, conversations, uploaded PDFs/DOCX/TXT/PNG/JPEG, drafts, matters, billing refs, audit telemetry | PENDING |
| 2 | Processing purposes | Legal Q&A, research, document analysis, preliminary drafting, billing, abuse prevention | PENDING |
| 3 | Lawful basis | Service necessity + explicit versioned AI consent (`2026-11-v1`) | PENDING |
| 4 | User rights (NDPA 2023) | Self-service export, profile correction, consent withdrawal, account deletion, NDPC complaint notice | PENDING |
| 5 | Data retention | Active until user deletion; audit/financial ledger retention period requires statutory confirmation | PENDING |
| 6 | Third-party AI providers | OpenRouter (ZDR-locked `zdr: true`, `data_collection: "deny"`), optional Groq/Gemini (gated for Class B/C unless ZDR confirmed) | PENDING |
| 7 | Data sharing & cross-border transfers | Supabase (EU Central), OpenRouter, Paystack, optional Laws.Africa / OCR / Sentry | PENDING |
| 8 | Cookies & local storage | Strictly necessary Supabase auth cookies (`SameSite=Lax`, `Secure` in prod) + idle-timeout `localStorage`; no ad/tracking cookies | PENDING |
| 9 | User-generated legal documents | User retains ownership; limited processing license granted solely to deliver requested features | PENDING |
| 10 | Confidentiality limitations | Explicit warning against uploading unredacted secrets; no lawyer-client privilege applies | PENDING |
| 11 | Payment processing | Paystack server-verified checkout & HMAC-SHA512 webhooks; no raw card PAN/CVV/PIN stored; refund policy terms required | PENDING |
| 12 | Account deletion | Immediate storage/data purge flow; clarify retention exception for immutable tax/payment/audit records | PENDING |
| 13 | Data export | JSON export in Settings covering user-owned workspace records | PENDING |
| 14 | Liability limitations | "As is" warranty disclaimer + exclusion of legal-outcome reliance losses — verify enforceability under Nigerian law | PENDING |
| 15 | Service limitations | Legal information only, not legal advice; AI hallucination/omission disclosure | PENDING |
| 16 | Dispute resolution & DPO | Federal Republic of Nigeria governing law; venue/arbitration clause & appointed DPO name/email required | PENDING |
