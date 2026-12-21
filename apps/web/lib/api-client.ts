import { createClient } from '@/lib/supabase/client'

// Calls Supabase Edge Functions directly — FastAPI has been retired (see DECISIONS.md).

export type SupportedLanguage = 'en' | 'pcm' | 'yo' | 'ig' | 'ha'

export type LegalSearchResult = {
  chunk_id: string
  source_id: string
  version_id: string
  source_title: string
  source_url: string
  jurisdiction: string
  document_type: string
  authority_level: string
  version_label: string
  section_label: string
  section_heading: string | null
  status: string
  effective_date: string | null
  text: string
}

export type ExternalLegalReference = {
  external_id: string
  source_title: string
  issuing_authority: string
  jurisdiction: string
  document_type: 'legislation'
  effective_date: string | null
  source_url: string
  excerpt: string
  provenance: 'laws_africa_api_v3'
}

export type LegalSearchFilters = {
  jurisdiction?: string
  documentType?: string
  authorityLevel?: string
}

export type LegalAmendmentEntry = {
  version_id: string
  source_id: string
  source_title: string
  jurisdiction: string
  issuing_authority: string
  document_type: string
  authority_level: string
  source_url: string
  version_label: string
  status: string
  publication_date: string | null
  effective_date: string | null
  amendment_date: string | null
  verified_at: string | null
}

export type IntegrationStatusItem = {
  id: string
  providerName: string
  category: string
  servicePurpose: string
  configured: boolean
  zdrPolicy: string
}

export type AskCitation = {
  chunk_id: string
  source_title: string
  section_label: string
  section_heading: string | null
  source_url: string
}

export type AskResponse = {
  conversation_id: string
  answer: string
  citations: AskCitation[]
  uncertain: boolean
  risk_level: 'standard' | 'high_risk'
  answer_mode?: 'generated' | 'source_extract'
  pii_redacted_count?: number
}

export type UserDocumentAnswer = {
  question_id: string
  document_id: string
  document_name: string
  answer: string
  uncertain: boolean
  citations: Array<{
    chunk_id: string
    label: string
    page_number: number | null
    chunk_index: number
  }>
}

export type DocumentAnalysisType =
  | 'summary'
  | 'contract_review'
  | 'clauses'
  | 'risks'
  | 'missing_clauses'
  | 'comparison'

export type DocumentAnalysisResponse = {
  analysis_id: string | null
  document_id: string
  compared_document_id: string | null
  analysis_type: DocumentAnalysisType
  label: string
  summary_text: string
  citations: Array<{
    chunk_id: string
    label: string
    page_number: number | null
    chunk_index: number
  }>
  uncertain: boolean
  created_at: string
}

export type DraftType =
  | 'information_request'
  | 'repair_request'
  | 'consumer_complaint'
  | 'workplace_records'
  | 'meeting_follow_up'
  | 'demand_letter'
  | 'complaint_letter'
  | 'employment_agreement'
  | 'tenancy_agreement'
  | 'service_agreement'
  | 'consultancy_agreement'
  | 'nda'
  | 'privacy_policy'
  | 'terms_and_conditions'
  | 'data_processing_agreement'
  | 'mou'

export type DraftDocumentResponse = {
  draft: string
  draft_type: DraftType
  title?: string
  missing_fields?: Array<{ field: string; label: string }>
  clause_notes?: string[]
  provider: 'OpenRouter'
  saved: boolean
  document_id?: string | null
  disclaimer: string
}

export type AgentType =
  | 'legal_research'
  | 'legal_assistant'
  | 'document_intelligence'
  | 'contract_review'
  | 'legal_rights'
  | 'scenario_analysis'
  | 'case_analysis'
  | 'legal_drafting'
  | 'citation_verification'
  | 'legal_compliance'

export type AgentRunResponse = {
  run_id: string | null
  agent_type: AgentType
  title: string
  steps: Array<{ step: number; tool: string; status: string; summary: string }>
  output_text: string
  structured_output: Record<string, unknown>
  citations: Array<{
    chunk_id?: string
    source_title: string
    section_label: string
    section_heading?: string | null
    source_url?: string
  }>
  status: 'completed' | 'failed' | 'blocked' | 'uncertain'
  latency_ms: number
}

async function getAccessToken(): Promise<string> {
  const supabase = createClient()
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession()

  if (error) throw error
  if (!session?.access_token) throw new Error('No authenticated Supabase session')
  return session.access_token
}

function functionsUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set')
  return `${base}/functions/v1/${path}`
}

export async function searchLegalSources(
  query: string,
  limit = 20,
  filters: LegalSearchFilters = {},
): Promise<LegalSearchResult[]> {
  const response = await searchLegalSourcesDetailed(query, limit, filters, { includeExternal: false })
  return response.results
}

export async function searchLegalSourcesDetailed(
  query: string,
  limit = 20,
  filters: LegalSearchFilters = {},
  options: { includeExternal?: boolean } = {},
): Promise<{
  results: LegalSearchResult[]
  external_configured?: boolean
  external_results?: ExternalLegalReference[]
  external_error?: string
}> {
  const token = await getAccessToken()
  const params = new URLSearchParams({ mode: 'search', q: query, limit: String(limit) })
  if (filters.jurisdiction) params.set('jurisdiction', filters.jurisdiction)
  if (filters.documentType) params.set('document_type', filters.documentType)
  if (filters.authorityLevel) params.set('authority_level', filters.authorityLevel)
  if (options.includeExternal) params.set('include_external', 'true')
  const response = await fetch(`${functionsUrl('legal')}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `Legal search failed (${response.status})`)
  }

  return (await response.json()) as {
    results: LegalSearchResult[]
    external_configured?: boolean
    external_results?: ExternalLegalReference[]
    external_error?: string
  }
}

export async function searchCaseLaw(query = '', limit = 20): Promise<LegalSearchResult[]> {
  const token = await getAccessToken()
  const params = new URLSearchParams({ mode: 'case_law', limit: String(limit) })
  if (query.trim()) params.set('q', query.trim())
  const response = await fetch(`${functionsUrl('legal')}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `Case-law search failed (${response.status})`)
  }
  const body = (await response.json()) as { results: LegalSearchResult[] }
  return body.results
}

export async function getAmendmentsHistory(): Promise<LegalAmendmentEntry[]> {
  const token = await getAccessToken()
  const params = new URLSearchParams({ mode: 'amendments' })
  const response = await fetch(`${functionsUrl('legal')}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `Amendments lookup failed (${response.status})`)
  }
  const body = (await response.json()) as { amendments: LegalAmendmentEntry[] }
  return body.amendments
}

export async function getIntegrationStatuses(): Promise<Record<string, IntegrationStatusItem>> {
  const token = await getAccessToken()
  const params = new URLSearchParams({ mode: 'integrations' })
  const response = await fetch(`${functionsUrl('legal')}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `Integration status failed (${response.status})`)
  }
  const body = (await response.json()) as { integrations: Record<string, IntegrationStatusItem> }
  return body.integrations
}

export async function getConstitution(): Promise<LegalSearchResult[]> {
  const token = await getAccessToken()
  const params = new URLSearchParams({ mode: 'constitution' })
  const response = await fetch(`${functionsUrl('legal')}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `Constitution load failed (${response.status})`)
  }

  return (await response.json()) as LegalSearchResult[]
}

export async function askLegalQuestion(
  question: string,
  conversationId?: string,
  options: { language?: SupportedLanguage; mode?: 'assistant' | 'issue_analysis'; plainLanguage?: boolean } = {},
): Promise<AskResponse> {
  const token = await getAccessToken()
  const response = await fetch(functionsUrl('ask'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      question,
      conversation_id: conversationId,
      language: options.language ?? 'en',
      mode: options.mode ?? 'assistant',
      plain_language: Boolean(options.plainLanguage),
    }),
    cache: 'no-store',
  })

  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(body.error || `Question failed (${response.status})`)
  }
  return body as AskResponse
}

export async function askAboutUserDocument(
  documentId: string,
  question: string,
): Promise<UserDocumentAnswer> {
  const supabase = createClient()
  const { data, error } = await supabase.functions.invoke('ask-user-document', {
    body: { document_id: documentId, question },
  })

  if (error) {
    if (error.context instanceof Response) {
      const body = await error.context.json().catch(() => ({}))
      throw new Error(body.error || `Document question failed (${error.context.status})`)
    }
    throw new Error(error.message || 'Document question failed')
  }

  return data as UserDocumentAnswer
}

export async function analyzeUserDocument(
  documentId: string,
  analysisType: DocumentAnalysisType,
  comparedDocumentId?: string,
): Promise<DocumentAnalysisResponse> {
  const supabase = createClient()
  const { data, error } = await supabase.functions.invoke('analyze-document', {
    body: {
      document_id: documentId,
      analysis_type: analysisType,
      ...(comparedDocumentId ? { compared_document_id: comparedDocumentId } : {}),
    },
  })

  if (error) {
    if (error.context instanceof Response) {
      if (error.context.status === 404) {
        throw new Error(
          'The analyze-document Edge Function is not deployed on this Supabase project yet (HTTP 404). Deploy it with `supabase functions deploy analyze-document`.',
        )
      }
      const body = await error.context.json().catch(() => ({}))
      throw new Error(body.error || `Document analysis failed (${error.context.status})`)
    }
    throw new Error(error.message || 'Document analysis failed')
  }

  return data as DocumentAnalysisResponse
}

export async function draftCorrespondence(
  draftType: DraftType,
  recipient: string,
  facts: string,
): Promise<DraftDocumentResponse> {
  return await generateLegalDocument({
    draft_type: draftType,
    recipient,
    facts,
  })
}

export async function generateLegalDocument(payload: {
  draft_type: DraftType
  title?: string
  recipient?: string
  facts?: string
  structured_inputs?: Record<string, string>
  save?: boolean
}): Promise<DraftDocumentResponse> {
  const supabase = createClient()
  const { data, error } = await supabase.functions.invoke('draft-document', {
    body: payload,
  })

  if (error) {
    if (error.context instanceof Response) {
      const body = await error.context.json().catch(() => ({}))
      throw new Error(body.error || `Draft generation failed (${error.context.status})`)
    }
    throw new Error(error.message || 'Draft generation failed')
  }

  return data as DraftDocumentResponse
}

export async function runLegalAgent(
  agentType: AgentType,
  inputPayload: {
    query?: string
    document_id?: string
    matter_id?: string
    draft_type?: DraftType
    structured_inputs?: Record<string, string>
    compliance_profile?: Record<string, unknown>
  },
): Promise<AgentRunResponse> {
  const supabase = createClient()
  const { data, error } = await supabase.functions.invoke('run-agent', {
    body: {
      agent_type: agentType,
      ...inputPayload,
    },
  })

  if (error) {
    if (error.context instanceof Response) {
      if (error.context.status === 404) {
        throw new Error(
          'The run-agent Edge Function is not deployed on this Supabase project yet (HTTP 404). Deploy it with `supabase functions deploy run-agent`.',
        )
      }
      const body = await error.context.json().catch(() => ({}))
      throw new Error(body.error || `Agent execution failed (${error.context.status})`)
    }
    throw new Error(error.message || 'Agent execution failed')
  }

  return data as AgentRunResponse
}

export async function deleteAccount(confirmText: string): Promise<{ deleted: boolean }> {
  const supabase = createClient()
  const { data, error } = await supabase.functions.invoke('delete-account', {
    body: { confirm: confirmText },
  })
  if (error) {
    if (error.context instanceof Response) {
      const body = await error.context.json().catch(() => ({}))
      throw new Error(body.error || `Account deletion failed (${error.context.status})`)
    }
    throw new Error(error.message || 'Account deletion failed')
  }
  return (data ?? { deleted: true }) as { deleted: boolean }
}
