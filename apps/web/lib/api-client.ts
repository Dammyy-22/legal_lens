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

const EDGE_CLIENT_TIMEOUT_MS = 60_000
const SESSION_EXPIRY_LEEWAY_SEC = 60

async function getAccessToken(forceRefresh = false): Promise<string> {
  const supabase = createClient()
  if (!forceRefresh) {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession()

    if (error) throw new Error('Your session could not be verified. Please sign in again.')

    const nowSec = Math.floor(Date.now() / 1000)
    const expiresAt = session?.expires_at ?? 0
    if (session?.access_token && (!expiresAt || expiresAt - nowSec > SESSION_EXPIRY_LEEWAY_SEC)) {
      return session.access_token
    }
  }

  const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
  if (refreshError || !refreshed.session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.')
  }
  return refreshed.session.access_token
}

function edgeProxyUrl(fn: string, params?: URLSearchParams): string {
  const query = params && params.toString() ? `?${params.toString()}` : ''
  return `/api/edge/${fn}${query}`
}

export async function callEdgeFunction<T>(
  fn: string,
  options: {
    method?: 'GET' | 'POST'
    params?: URLSearchParams
    body?: Record<string, unknown>
    fallbackError: string
    notFoundMessage?: string
  },
): Promise<T> {
  const method = options.method ?? 'POST'
  const url = edgeProxyUrl(fn, options.params)

  async function execute(token: string): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), EDGE_CLIENT_TIMEOUT_MS)
    try {
      return await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
        cache: 'no-store',
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  let response: Response
  try {
    let token = await getAccessToken(false)
    response = await execute(token)

    if (response.status === 401) {
      token = await getAccessToken(true)
      response = await execute(token)
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('The request timed out. Please try again.')
    }
    if (err instanceof TypeError || (err instanceof Error && /Failed to fetch|Load failed|NetworkError/i.test(err.message))) {
      throw new Error('Could not reach LegaLens right now. Check your internet connection and tap Retry.')
    }
    throw err
  }

  const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    if (response.status === 404 && options.notFoundMessage) {
      throw new Error(options.notFoundMessage)
    }
    const serverError = typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error : null
    throw new Error(serverError || `${options.fallbackError} (${response.status})`)
  }

  return parsed as T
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
  const params = new URLSearchParams({ mode: 'search', q: query, limit: String(limit) })
  if (filters.jurisdiction) params.set('jurisdiction', filters.jurisdiction)
  if (filters.documentType) params.set('document_type', filters.documentType)
  if (filters.authorityLevel) params.set('authority_level', filters.authorityLevel)
  if (options.includeExternal) params.set('include_external', 'true')
  return await callEdgeFunction('legal', {
    method: 'GET',
    params,
    fallbackError: 'Legal search failed',
  })
}

export async function searchCaseLaw(query = '', limit = 20): Promise<LegalSearchResult[]> {
  const params = new URLSearchParams({ mode: 'case_law', limit: String(limit) })
  if (query.trim()) params.set('q', query.trim())
  const body = await callEdgeFunction<{ results: LegalSearchResult[] }>('legal', {
    method: 'GET',
    params,
    fallbackError: 'Case-law search failed',
  })
  return body.results
}

export async function getAmendmentsHistory(): Promise<LegalAmendmentEntry[]> {
  const params = new URLSearchParams({ mode: 'amendments' })
  const body = await callEdgeFunction<{ amendments: LegalAmendmentEntry[] }>('legal', {
    method: 'GET',
    params,
    fallbackError: 'Amendments lookup failed',
  })
  return body.amendments
}

export async function getIntegrationStatuses(): Promise<Record<string, IntegrationStatusItem>> {
  const params = new URLSearchParams({ mode: 'integrations' })
  const body = await callEdgeFunction<{ integrations: Record<string, IntegrationStatusItem> }>('legal', {
    method: 'GET',
    params,
    fallbackError: 'Integration status failed',
  })
  return body.integrations
}

export async function getConstitution(): Promise<LegalSearchResult[]> {
  const params = new URLSearchParams({ mode: 'constitution' })
  return await callEdgeFunction<LegalSearchResult[]>('legal', {
    method: 'GET',
    params,
    fallbackError: 'Constitution load failed',
  })
}

export async function askLegalQuestion(
  question: string,
  conversationId?: string,
  options: { language?: SupportedLanguage; mode?: 'assistant' | 'issue_analysis'; plainLanguage?: boolean } = {},
): Promise<AskResponse> {
  return await callEdgeFunction<AskResponse>('ask', {
    method: 'POST',
    body: {
      question,
      conversation_id: conversationId,
      language: options.language ?? 'en',
      mode: options.mode ?? 'assistant',
      plain_language: Boolean(options.plainLanguage),
    },
    fallbackError: 'Question failed',
  })
}

export async function askAboutUserDocument(
  documentId: string,
  question: string,
): Promise<UserDocumentAnswer> {
  return await callEdgeFunction<UserDocumentAnswer>('ask-user-document', {
    method: 'POST',
    body: { document_id: documentId, question },
    fallbackError: 'Document question failed',
  })
}

export async function analyzeUserDocument(
  documentId: string,
  analysisType: DocumentAnalysisType,
  comparedDocumentId?: string,
): Promise<DocumentAnalysisResponse> {
  return await callEdgeFunction<DocumentAnalysisResponse>('analyze-document', {
    method: 'POST',
    body: {
      document_id: documentId,
      analysis_type: analysisType,
      ...(comparedDocumentId ? { compared_document_id: comparedDocumentId } : {}),
    },
    fallbackError: 'Document analysis failed',
    notFoundMessage:
      'The analyze-document Edge Function is not deployed on this Supabase project yet (HTTP 404). Deploy it with `supabase functions deploy analyze-document`.',
  })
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
  return await callEdgeFunction<DraftDocumentResponse>('draft-document', {
    method: 'POST',
    body: payload,
    fallbackError: 'Draft generation failed',
  })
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
  return await callEdgeFunction<AgentRunResponse>('run-agent', {
    method: 'POST',
    body: {
      agent_type: agentType,
      ...inputPayload,
    },
    fallbackError: 'Agent execution failed',
    notFoundMessage:
      'The run-agent Edge Function is not deployed on this Supabase project yet (HTTP 404). Deploy it with `supabase functions deploy run-agent`.',
  })
}

export async function deleteAccount(confirmText: string): Promise<{ deleted: boolean }> {
  const data = await callEdgeFunction<{ deleted?: boolean }>('delete-account', {
    method: 'POST',
    body: { confirm: confirmText },
    fallbackError: 'Account deletion failed',
  })
  return { deleted: data.deleted ?? true }
}
