# LEGALLENS
**Company Blueprint, Business Opportunity & Strategic Partnership Profile**  
*Proposed Positioning: Making Legal Knowledge More Accessible Through Technology.*  
**Classification:** Confidential Business Information · **Date:** December 2026

> This editable Markdown manuscript mirrors the 24-page PDF (`LegalLens_Company_Blueprint_Investor_and_Partnership_Profile.pdf`). All facts distinguish strictly between **Verified**, **Implemented / Staging-Pending**, **Market Estimates**, **Assumptions**, and **Planned** items.

---

## 1. Executive Summary
LegalLens is an AI-powered legal information, research, and rights-assistance platform initially focused on Nigeria. Its core architectural principle is **"the law remains the source of truth"** — AI acts strictly as a plain-language assistance and explanation layer grounded in verified statutory passages with explicit citations, refusing to fabricate answers when evidence is insufficient.

The platform is substantially built on **Next.js 16 (App Router)**, **TypeScript**, **Supabase** (PostgreSQL + `pgvector`, Auth, Storage, 9 Deno Edge Functions), **OpenRouter ZDR** orchestration (with Class-A gated Groq/Gemini fallbacks), and a **Python PyMuPDF OCR Gateway**. Following a rigorous internal technical & security audit (53 findings; 15 verified locally, 32 fixed awaiting CI/staging re-test, 4 open external items, 2 deferred), LegalLens is transitioning from build completion to staging validation, legal counsel sign-off, and closed pilot launch. Traction, revenue, and signed institutional partnerships are **not yet disclosed / pre-commercial**.

## 2. About LegalLens
- **Who we are:** An emerging Nigerian LegalTech product initiative focused on making public legal knowledge accessible, readable, and actionable.
- **What we are building:** A unified workspace combining conversational legal Q&A (in English, Pidgin, Yoruba, Igbo, and Hausa), statutory search, private document intelligence, guided drafting, matter tracking, and rights education.
- **Non-lawyer boundary:** LegalLens is **not** a law firm, court, lawyer, or substitute for qualified legal advice.
- **Mission (proposed):** Lower the barrier to understanding Nigerian law by pairing verified primary sources with responsible, plain-language AI.
- **Vision (proposed):** Become a trusted legal-information and digital research companion across Africa's common-law jurisdictions.
- **Core values:** Grounded accuracy over fluency · Radical transparency · Privacy by design (NDPA 2023) · Inclusive local-language access · Respect for the legal profession.

## 3. The Problem We Are Solving
Nigeria's Rule of Law metrics highlight persistent structural barriers to civil justice and everyday legal clarity:
- **World Justice Project (WJP) Rule of Law Index:** Ranked **120 / 142** (2024, score `0.40`) and **120 / 143** (2025, `~0.40–0.41`); **Civil Justice (Factor 7)** ranked **106 / 142** in 2024 (score `0.44`), reflecting high legal costs, procedural delays, and enforcement bottlenecks.
- **Ten affected stakeholder segments:** Students, young professionals, salaried employees, business owners, entrepreneurs, MSMEs (39.65M per SMEDAN/NBS 2021), consumers, tenants & landlords, road users, and everyday citizens seeking rights awareness.

## 4. The LegalLens Solution (6 Core Product Areas)
1. **AI Legal Assistant (`/dashboard/ask`)** — *Implemented; staging-pending redeploy.* WhatsApp × ChatGPT style chat, 5 languages (EN/PCM/YO/IG/HA), voice dictation & TTS, intent deciphering, hybrid RAG, citation verification + 1-shot repair, high-risk emergency triage.
2. **Legal Research & Statutory Retrieval (`/dashboard/search`, `/constitution`, `/cases`)** — *Implemented.* Full-text + vector retrieval across verified/current corpus, jurisdiction/authority filters, Constitution browser, outbound NigeriaLII case-law links, optional Laws.Africa API v3 hook.
3. **Legal Document Intelligence (`/dashboard/documents`)** — *Implemented; OCR GPU host pending.* Private PDF/DOCX/TXT/PNG/JPEG upload (15 MiB max, 20 docs/account), owner-scoped Q&A, 6 analysis modes (summary, contract review, clauses, risks, missing clauses, comparison), PyMuPDF OCR adapter (up to 10 scanned pages).
4. **Legal Rights & Information (`/dashboard/rights`, `/compliance`, `/lawyers`)** — *Implemented.* Rights centre guides, NDPA 2023 readiness checklist & posture scorer, Nigerian Bar directory verification links (no real onboarded lawyers claimed yet).
5. **Legal Scenarios, Drafting & Matters (`/dashboard/drafting`, `/intake`, `/matters`, `/agents`)** — *Implemented.* 16 plain-language correspondence/agreement templates, lawyer-brief intake, matter/task/timeline organizer, and 10 scoped AI agents (`run-agent`).
6. **Verified Legal Knowledge Base (`/dashboard/admin`)** — *Implemented; corpus expansion ongoing.* Strict RLS ensures ordinary users only read `verified = true AND status = 'current'` content. Human-in-the-loop review required before publication.

## 5. Technology & Product Architecture
4-layer stack:
- **Layer 1 (Client & UI):** Next.js 16.4.6, React, TypeScript, Tailwind CSS (`#14261E` ink, `#F5F1E7` paper, `#B08D3E` brass, `#8C3B2E` seal), Space Grotesk / Plus Jakarta Sans / IBM Plex Mono.
- **Layer 2 (Identity & Edge Gates):** Supabase Auth SSR + JWT, Google OAuth, TOTP MFA enrollment UI, `proxy.ts`, exact-origin CORS allowlist, atomic rate limiting, NDPA consent (`2026-11-v1`).
- **Layer 3 (Compute & OCR):** 9 Deno Edge Functions (`ask`, `legal`, `draft-document`, `create-user-document-upload`, `process-user-document`, `ask-user-document`, `analyze-document`, `run-agent`, `delete-account`) + non-root Docker Python PyMuPDF OCR gateway.
- **Layer 4 (Data & ZDR AI):** Supabase PostgreSQL + `pgvector(1536)` + GIN lexical search (31+ RLS-protected tables, 11 SQL migrations), private `user-documents` bucket, OpenRouter ZDR (`zdr: true`, `data_collection: 'deny'`), pre-transmission PII redaction (NIN, BVN, NUBAN, phone, email, cards).

## 6. Value Proposition & Competitive Advantage
Serves **Individuals**, **Businesses / SMEs**, **Educational Institutions**, and **Legal Professionals** without replacing licensed counsel. Existing technical differentiators include verified-only retrieval, honest refusal over hallucination, 5-language support (code implemented), and integrated private document Q&A. Future opportunities include deeper Nigerian state laws, case-law indexing, and cross-border expansion.

## 7. Market Opportunity
- **Primary — Nigeria:** Population ~234–237M (2025 est.), 148.17M active internet subscriptions (NCC Dec 2025; 51.97% broadband), 39.65M MSMEs (SMEDAN/NBS 2021; 96.9% micro/nano, ~46.3% GDP), 210,000+ lawyers cumulatively called to the Bar. Illustrative sizing (assumptions, not forecasts): TAM ~USD 85M–160M/yr, SAM ~USD 18M–42M/yr, 3–5 yr SOM ~USD 0.4M–1.5M/yr.
- **Secondary — Africa (Future):** Ghana (~8k active / 11–12k called), Kenya (23k–27k+ advocates), South Africa (22k+ attorneys / 80k+ LPC profiles), Rwanda (1.5k–1.8k+ advocates). Requires fresh corpus ingestion, local legal review, and regulatory alignment per country.
- **International (Long-term):** UK and other common-law jurisdictions; global LegalTech market estimated at USD 28.7B (2025) → USD 69.7B (2033, 12.2% CAGR) and Legal AI at USD 1.4B (2024) → USD 3.9B (2030, 17.3% CAGR) per Grand View Research.

## 8. Business Model (Proposed — Not Live Billing)
No live payment gateway (e.g., Paystack) is currently integrated. Proposed 5-tier structure subject to willingness-to-pay validation:
1. **Free (`₦0/mo`)** — acquisition funnel
2. **Individual (`₦3,500–₦6,000/mo*`)** — citizens, students, tenants
3. **Professional (`₦10,000–₦20,000/mo*`)** — practitioners, researchers
4. **SME / Business (`₦35,000–₦85,000/mo*`)** — teams, NDPA kit, document vault
5. **Institutional / Enterprise (`Custom annual`)** — universities, law firms, NGOs, API (future)

## 9. Competitive Landscape
Compares **LawPavilion** (PrimSol ₦40k–₦110k/yr; NBA discounted ₦35k/yr), **Legalpedia** (AI Counsel), **Judy Legal** (~$20–$50/mo, BriefBot, LAWSAN partner), **NigeriaLII / Laws.Africa / AfricanLII** (free open access), and global titans (**CoCounsel**, **Harvey AI**, **Lexis+ AI**). LegalLens differentiates by targeting accessible plain-language Nigerian legal information + verified citations + multilingual chat + document Q&A.

## 10. Current Status: What We Have on Ground
- **9 local PDFs in `legal corpus/`:** Constitution 1999 (Updated), Police Act 2020 (2 files incl. PLAC copy), Labour Act, FCCPA 2018, Lagos State Road Traffic Law, DCRMA Compendium 2022, RC Compendium 2024, Roles/Rights Under New Police Act.
- **Engineering verification baseline:** 89/89 Node unit tests PASS, 50/50 offline AI eval PASS, 12/12 Python OCR tests PASS, Next.js `tsc` & `eslint` 0 errors/0 warnings, `next build` 30/30 routes PASS.
- **Pending before production launch:** Hosted DB v3 migration, deploying all 9 Edge Functions, key rotation & OpenRouter spend cap, GPU OCR host, counsel sign-off on `/privacy` & `/terms`, live 2-account staging E2E, and APM/PITR backups.

## 11. Team & Organisational Structure
No confirmed full-time team roster or external legal advisory roster is present in the repository. Blueprint presents functional role templates distinguishing **Current Founder/Owner [Placeholder]**, **Active Contributors [Confirm]**, **External Advisers [To Appoint]**, and **Proposed Hires**.

## 12. Phased Growth & Product Roadmap
Gate-driven 4-phase plan: **Phase 1** Foundation & Validation → **Phase 2** Product Maturity → **Phase 3** Commercialisation → **Phase 4** Regional & Enterprise Expansion.

## 13. Partnership & Investment Opportunities
Covers Financial Investment, Technology Partnerships, Legal & Institutional Partnerships, Market Access Partnerships, and Research/Innovation collaboration. Zero signed partnerships are claimed.

## 14. Funding & Resource Requirements
Details capital allocation categories (Engineering, AI/Cloud Infra, Legal Data & Verification, Security/Compliance, UX & Growth, Talent, Legal Review, Operations) without inventing a funding target, valuation, or equity ask.

## 15. Risk Management & Responsible AI
Covers AI hallucinations, citation errors, outdated legislation, jurisdictional confusion, OCR errors, NDPA 2023 privacy, document confidentiality, security vulnerabilities, content copyright/licensing, regulatory/UPL boundaries, and user overreliance.

## 16. Founder Profile
Placeholder template pending founder-supplied name, photo, biography, education, leadership history, and motivation.

## 17. Conclusion & References
Summarizes the investment/partnership thesis and links to the verified institutional bibliography in `RESEARCH_REFERENCES.md`.
