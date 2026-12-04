# LegalLens — Platform Feature Register

**Updated:** 2026-12-04  
**Scope:** End-to-end feature map aligning every core workspace and supporting module to verified code, database tables, Edge Functions, and UI routes.

| Workspace / Module | Status | UI Route(s) | Edge Function(s) / APIs | Database Table(s) / RPCs |
|---|---|---|---|---|
| **1. Home Workspace** | Implemented | `/dashboard` (`page.tsx`, `DashboardOverview.tsx`) | Supabase Server Client (`Promise.allSettled`) | `conversations`, `user_documents`, `legal_matters`, `legal_matter_tasks`, `saved_searches`, `agent_runs`, `user_notifications` |
| **2. AI Legal Assistant** | Implemented | `/dashboard/ask` | `ask` Edge Function, OpenRouter/Groq/Gemini ZDR adapters, browser Web Speech (`@/lib/speech`) | `conversations` (`is_saved`, `language`), `messages`, `citations`, `user_consent_events` |
| **3. Legal Research Intelligence** | Implemented | `/dashboard/search`, `/dashboard/cases`, `/dashboard/constitution` | `legal` Edge Function (`search`, `case_law`, `amendments`, `constitution`, `integrations`), Laws.Africa Content API v3 (`laws-africa.ts`) | `legal_sources`, `legal_source_versions`, `legal_sections`, `document_chunks`, `saved_searches`, `research_history`, `search_legal_corpus`, `search_verified_document_chunks`, `match_document_chunks` |
| **4. Document Intelligence Workspace** | Implemented | `/dashboard/documents` | `create-user-document-upload`, `process-user-document`, `ask-user-document`, `analyze-document`, Unlimited-OCR Gateway (`/v1/ocr/pdf`, `/v1/ocr/image`) | `user_documents`, `user_document_chunks`, `user_document_questions`, `user_document_answer_sources`, `document_analyses`, `user-documents` private Storage bucket |
| **5. Case & Matter Management** | Implemented | `/dashboard/matters` | `run-agent` (`case_analysis`) | `legal_matters`, `legal_matter_tasks`, `legal_matter_notes`, `legal_matter_timeline`, `legal_matter_documents` |
| **6. AI Legal Agents (10 Agents)** | Implemented | `/dashboard/agents` | `run-agent` Edge Function (10 scoped multi-step agents, max 3 steps) | `agent_runs`, `legal_matters`, `user_documents`, `ai_usage_events` |
| **7. Legal Document Generator (16 Templates)** | Implemented | `/dashboard/drafting` | `draft-document` Edge Function | `generated_documents`, `user_consent_events`, `ai_usage_events` |
| **8. Legal Rights Centre (9 Guides)** | Implemented | `/dashboard/rights` | `legal` Edge Function + `/dashboard/agents?agent=legal_rights` handoff | `document_chunks` (verified statutory excerpts) |
| **9. Business Compliance (NDPA 2023)** | Implemented | `/dashboard/compliance` | `run-agent` (`legal_compliance`), links to `privacy_policy` & `data_processing_agreement` | `compliance_assessments`, `compliance_checklist_items` |
| **10. Legal Professional Directory** | Implemented | `/dashboard/lawyers` | Verified directory + NBA lookup/licence verification links | `legal_professionals` (admin-verified, empty state when 0 onboarded), `consultation_requests` |
| **11. Notifications & Alerts** | Implemented | `/dashboard/notifications` + sidebar badge in `DashboardShell` | Deterministic due-date reminder sync (`task:*`, `compliance:*`) | `user_notifications` (unique `user_id,source_ref`), `notification_preferences`, `legal_matter_tasks`, `compliance_checklist_items` |
