import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  embedWithOpenRouterResult,
  generateWithOpenRouterResult,
} from '../_shared/openrouter.ts'
import { checkConsent, CONSENT_PURPOSES } from '../_shared/consent.mjs'
import {
  classifyQuestionDataClass,
  DATA_CLASSES,
  DEFAULT_GROQ_GUARD_MODEL,
  escapePromptXml,
  resolveModelRoute,
} from '../_shared/ai/policy.mjs'
import {
  checkDailyTokenBudget,
  recordAiUsage,
  rewriteQueryWithHistory,
  screenPromptWithGroq,
} from '../_shared/ai/providers.ts'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import {
  evaluateFeatureGuard,
  evaluateMaintenanceGuard,
  resolveAgentPolicy,
  resolveProviderPolicy,
} from '../_shared/runtime-config.mjs'
import { isActiveAdminUser, loadRuntimeConfig } from '../_shared/runtime-config.ts'
import {
  enforceRateLimit,
  rateLimitHeaders,
  readBoundedJson,
} from '../_shared/rate-limit.mjs'
import {
  buildSourceExtract,
  detectHighRiskSituation,
  detectSystemPromptLeakage,
  extractCitationIds,
  finalizeGroundedAnswer,
  inferSourceJurisdiction,
  mergeHybridChunks,
  verifyStatutoryCitationsAgainstSources,
} from '../ask/logic.mjs'
import { analyzeDraftInputs, DRAFT_TEMPLATES, validateDraftOutput } from '../draft-document/logic.mjs'
import { buildBoundedDocumentContext } from '../analyze-document/logic.mjs'
import {
  AGENT_REGISTRY,
  buildCitationVerificationMatrix,
  evaluateCompliancePosture,
  extractLegalReferences,
} from './logic.mjs'

const RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()
const AGENT_RATE_LIMIT = { maxRequests: 10, windowSeconds: 60 }

interface CorpusChunk {
  id: string
  text: string
  similarity: number
  section_label: string
  section_heading: string | null
  source_title: string
  source_url: string
}

Deno.serve(async (request: Request) => {
  const corsHeaders = buildCorsHeaders(request, 'POST, OPTIONS')
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const openRouterKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Agent workspace is not configured' }, 503, corsHeaders)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization) return jsonResponse({ error: 'Missing Authorization header' }, 401, corsHeaders)

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  })
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders)

  const runtimeConfig = await loadRuntimeConfig(service)
  const isAdmin = await isActiveAdminUser(service, user.id, user.app_metadata?.role)
  const maintenanceCheck = evaluateMaintenanceGuard({ config: runtimeConfig, isAdmin })
  if (!maintenanceCheck.allowed) {
    return jsonResponse({ error: maintenanceCheck.error, code: maintenanceCheck.code }, maintenanceCheck.status, corsHeaders)
  }
  const agentsFlagCheck = evaluateFeatureGuard({ config: runtimeConfig, flagKey: 'ai_agents' })
  if (!agentsFlagCheck.allowed) {
    return jsonResponse({ error: agentsFlagCheck.error, code: agentsFlagCheck.code, flag: agentsFlagCheck.flag }, agentsFlagCheck.status, corsHeaders)
  }

  const parsedBody = await readBoundedJson(request, 20_000)
  if (!parsedBody.ok) return jsonResponse({ error: parsedBody.error }, parsedBody.status, corsHeaders)

  const body = parsedBody.data as {
    agent_type?: unknown
    query?: unknown
    document_id?: unknown
    matter_id?: unknown
    draft_type?: unknown
    structured_inputs?: unknown
    compliance_profile?: unknown
  }

  if (typeof body.agent_type !== 'string' || !Object.hasOwn(AGENT_REGISTRY, body.agent_type)) {
    return jsonResponse({ error: 'Unsupported agent_type' }, 400, corsHeaders)
  }
  const agentType = body.agent_type as keyof typeof AGENT_REGISTRY
  const agent = AGENT_REGISTRY[agentType]
  const agentPolicy = resolveAgentPolicy({ config: runtimeConfig, agentType, staticSpec: agent })
  if (!agentPolicy.allowed) {
    return jsonResponse({ error: agentPolicy.error, code: agentPolicy.code, agent_type: agentType }, 503, corsHeaders)
  }
  const openRouterPolicy = resolveProviderPolicy({ config: runtimeConfig, providerId: 'openrouter', env: Deno.env.toObject() })
  if (!openRouterPolicy.allowed) {
    return jsonResponse(
      { error: 'Primary AI provider is temporarily disabled by platform administrators.', code: 'provider_disabled' },
      503,
      corsHeaders,
    )
  }

  const consentPurpose = CONSENT_PURPOSES[agent.consentKey as keyof typeof CONSENT_PURPOSES]
  const consent = await checkConsent(supabase, consentPurpose)
  if (!consent.ok) return jsonResponse(consent.body, consent.status, corsHeaders)

  const rateLimit = await enforceRateLimit(
    service,
    user.id,
    'run_agent',
    AGENT_RATE_LIMIT,
    RATE_BUCKETS,
  )
  if (!rateLimit.allowed) {
    return jsonResponse(
      { error: 'Agent execution limit reached. Please wait a minute before trying again.' },
      429,
      corsHeaders,
      rateLimitHeaders(rateLimit),
    )
  }

  const tokenBudget = await checkDailyTokenBudget(supabase)
  if (!tokenBudget.allowed) {
    return jsonResponse(
      { error: 'Daily AI token limit reached. Please try again tomorrow.', code: 'token_budget_exceeded' },
      429,
      corsHeaders,
    )
  }

  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 3000) : ''
  const startedAt = Date.now()
  const steps: Array<{ step: number; tool: string; status: string; summary: string }> = []
  let totalTokens = 0
  let providerUsed = 'openrouter'
  let modelUsed = 'deterministic'
  let status: 'completed' | 'failed' | 'blocked' | 'uncertain' = 'completed'
  let outputText = ''
  let structuredOutput: Record<string, unknown> = {}
  let citationsOut: Array<Record<string, unknown>> = []
  let runTitle = `${agent.name}${query ? `: ${query.slice(0, 70)}` : ''}`

  if (query && ['legal_assistant', 'legal_rights', 'scenario_analysis'].includes(agentType) && detectHighRiskSituation(query)) {
    steps.push({
      step: 1,
      tool: 'safety_triage',
      status: 'triggered',
      summary: 'High-risk personal emergency detected; returned safety-first emergency guidance.',
    })
    outputText =
      'This sounds like an urgent or high-risk situation. Prioritize your immediate safety right now: ' +
      'contact the Nigeria Police Force (112), the nearest hospital, or DSVRT / state emergency support. ' +
      'Once you are safe, consult a qualified Nigerian lawyer or legal-aid service.'
    status = 'uncertain'
    modelUsed = 'safety_triage'
    providerUsed = 'deterministic'
    const runId = await persistAgentRun(service, {
      userId: user.id,
      agentType,
      title: runTitle,
      inputPayload: { query },
      steps,
      outputText,
      structuredOutput: { high_risk_triage: true },
      citations: [],
      status,
      provider: providerUsed,
      model: modelUsed,
      totalTokens: 0,
      latencyMs: Date.now() - startedAt,
    })
    return jsonResponse({
      run_id: runId,
      agent_type: agentType,
      title: runTitle,
      steps,
      output_text: outputText,
      structured_output: { high_risk_triage: true },
      citations: [],
      status,
      latency_ms: Date.now() - startedAt,
    }, 200, corsHeaders)
  }

  const dataClass = agent.requiresDocument
    ? DATA_CLASSES.B_PRIVATE_DOC
    : agentType === 'legal_drafting'
      ? DATA_CLASSES.C_USER_PII
      : classifyQuestionDataClass(query)

  if (query) {
    const guard = await screenPromptWithGroq(query, dataClass)
    if (guard.checked && guard.usage.totalTokens > 0) {
      totalTokens += guard.usage.totalTokens
      await recordAiUsage(service, {
        userId: user.id,
        feature: 'run_agent',
        provider: guard.provider ?? 'openrouter',
        model: guard.model || Deno.env.get('GROQ_GUARD_MODEL')?.trim() || DEFAULT_GROQ_GUARD_MODEL,
        promptTokens: guard.usage.promptTokens,
        completionTokens: guard.usage.completionTokens,
        totalTokens: guard.usage.totalTokens,
        status: guard.blocked ? 'blocked' : 'ok',
      })
    }
    if (guard.blocked) {
      return jsonResponse(
        { error: 'Your input could not be processed safely by this agent. Please rephrase with plain facts.' },
        400,
        corsHeaders,
      )
    }
  }

  try {
    if (agentType === 'citation_verification') {
      if (query.length < 5) {
        return jsonResponse({ error: 'Provide legal text or citations (at least 5 characters) to verify.' }, 400, corsHeaders)
      }
      const refs = extractLegalReferences(query, 5)
      steps.push({
        step: 1,
        tool: 'reference_extractor',
        status: 'ok',
        summary: `Extracted ${refs.length} statutory or section reference(s) for verification.`,
      })

      const searchTerms = refs.length > 0 ? refs.join(' ') : query.slice(0, 200)
      const retrieved = await hybridCorpusLookup(supabase, openRouterKey, searchTerms, 6, service, user.id)
      totalTokens += retrieved.tokens
      steps.push({
        step: 2,
        tool: 'hybrid_corpus_search',
        status: 'ok',
        summary: `Retrieved ${retrieved.chunks.length} verified current corpus passage(s).`,
      })

      const matrix = buildCitationVerificationMatrix(refs, retrieved.chunks)
      steps.push({
        step: 3,
        tool: 'deterministic_citation_matrix',
        status: 'ok',
        summary: `Evaluated ${matrix.length} reference(s) deterministically against retrieved corpus.`,
      })

      citationsOut = retrieved.chunks.map((c) => ({
        chunk_id: c.id,
        source_title: c.source_title,
        section_label: c.section_label,
        section_heading: c.section_heading,
        source_url: c.source_url,
      }))
      structuredOutput = { references: matrix }
      outputText = matrix.length > 0
        ? matrix.map((m) => `• ${m.reference} — ${m.status}: ${m.note}`).join('\n')
        : 'No explicit statutory section or Act reference was detected in your text. Include section numbers or Act names (e.g., "Section 35 of the Constitution" or "Police Act 2020") to verify against the corpus.'
      status = matrix.some((m) => m.status !== 'VERIFIED_IN_CORPUS') ? 'uncertain' : 'completed'
      providerUsed = 'deterministic'
      modelUsed = 'citation_matrix_v1'
    } else if (agentType === 'document_intelligence' || agentType === 'contract_review') {
      if (typeof body.document_id !== 'string' || !isUuid(body.document_id)) {
        return jsonResponse({ error: 'Select a ready uploaded document for this agent.' }, 400, corsHeaders)
      }
      if (!openRouterKey) return jsonResponse({ error: 'OpenRouter is not configured' }, 503, corsHeaders)

      const { data: doc } = await supabase
        .from('user_documents')
        .select('id, original_filename, processing_status')
        .eq('id', body.document_id)
        .eq('owner_id', user.id)
        .maybeSingle()
      if (!doc || doc.processing_status !== 'ready') {
        return jsonResponse({ error: 'Selected document was not found or is not ready.' }, 404, corsHeaders)
      }
      runTitle = `${agent.name}: ${doc.original_filename}`.slice(0, 180)

      const { data: docChunks } = await supabase
        .from('user_document_chunks')
        .select('id, text, page_number, chunk_index')
        .eq('document_id', doc.id)
        .eq('owner_id', user.id)
        .order('chunk_index', { ascending: true })
        .limit(30)
      const safeDocChunks = docChunks ?? []
      if (safeDocChunks.length === 0) {
        return jsonResponse({ error: 'No indexed text found for this document.' }, 422, corsHeaders)
      }
      steps.push({
        step: 1,
        tool: 'owner_document_chunks',
        status: 'ok',
        summary: `Loaded ${safeDocChunks.length} indexed passage(s) from ${doc.original_filename}.`,
      })

      let corpusChunks: CorpusChunk[] = []
      if (agentType === 'contract_review') {
        const lookup = await hybridCorpusLookup(supabase, openRouterKey, query || 'consumer protection labour contract terms', 4, service, user.id)
        corpusChunks = lookup.chunks
        totalTokens += lookup.tokens
        steps.push({
          step: 2,
          tool: 'hybrid_corpus_search',
          status: 'ok',
          summary: `Cross-referenced ${corpusChunks.length} verified Nigerian statutory passage(s).`,
        })
      }

      const docContext = buildBoundedDocumentContext(safeDocChunks, 18_000, doc.original_filename)
      const lawContext = corpusChunks.length > 0
        ? `\n\nVERIFIED NIGERIAN STATUTORY CONTEXT:\n${buildCorpusContext(corpusChunks, 8_000)}`
        : ''
      const route = resolveModelRoute('private_doc_qa', DATA_CLASSES.B_PRIVATE_DOC, Deno.env.toObject())
      const result = await generateWithOpenRouterResult(openRouterKey, {
        maxTokens: 1600,
        temperature: 0.1,
        model: agentPolicy.modelOverride ?? openRouterPolicy.model ?? route.model ?? undefined,
        fallbackModel: openRouterPolicy.fallbackModel ?? route.fallbackModel ?? undefined,
        messages: [
          {
            role: 'system',
            content: `You are the LegaLens ${agent.name}. Provide informational analysis only, not legal advice. Cite every factual claim about the uploaded document or Nigerian law using [[cite:REF]] with exact ref="..." IDs below. Never invent terms.\n\nUPLOADED DOCUMENT:\n${docContext}${lawContext}`,
          },
          {
            role: 'user',
            content: query || (agentType === 'contract_review'
              ? 'Review key obligations, payment/termination terms, risk areas, and questions for a Nigerian lawyer.'
              : 'Extract key terms, dates, parties, obligations, and risks from this document.'),
          },
        ],
      })
      totalTokens += result.usage.totalTokens
      providerUsed = result.provider
      modelUsed = result.model
      await recordAiUsage(service, {
        userId: user.id,
        feature: 'run_agent',
        provider: result.provider,
        model: result.model,
        promptTokens: result.usage.promptTokens,
        completionTokens: result.usage.completionTokens,
        totalTokens: result.usage.totalTokens,
        status: 'ok',
        fallbackUsed: result.fallbackUsed,
        latencyMs: result.latencyMs,
      })

      const citedIds = extractCitationIds(result.content)
      const validDocIds = new Set(safeDocChunks.map((c: { id: string }) => c.id))
      const validCorpusIds = new Set(corpusChunks.map((c) => c.id))
      const surviving = citedIds.filter((id) => validDocIds.has(id) || validCorpusIds.has(id))
      outputText = result.content.replace(/\[\[cite:[a-zA-Z0-9-]+\]\]/g, '').trim()
      if (detectSystemPromptLeakage(outputText)) {
        status = 'uncertain'
        outputText = 'Could not generate a safe analysis without risking prompt leakage. Try asking a more specific question.'
        citationsOut = []
      } else if (surviving.length === 0) {
        status = 'uncertain'
        outputText = 'I could not verify citations to the uploaded document passages for this response, so I cannot safely present unverified claims. Please ask a more specific question about the document.'
        citationsOut = []
      } else {
        citationsOut = [
          ...safeDocChunks
            .filter((c: { id: string }) => surviving.includes(c.id))
            .map((c: { id: string; page_number: number | null; chunk_index: number }) => ({
              chunk_id: c.id,
              source_title: doc.original_filename,
              section_label: c.page_number ? `Page ${c.page_number}` : `Text section ${c.chunk_index + 1}`,
            })),
          ...corpusChunks
            .filter((c) => surviving.includes(c.id))
            .map((c) => ({
              chunk_id: c.id,
              source_title: c.source_title,
              section_label: c.section_label,
              source_url: c.source_url,
            })),
        ]
      }
      steps.push({
        step: steps.length + 1,
        tool: 'document_citation_guard',
        status: 'ok',
        summary: `Verified ${citationsOut.length} grounded citation(s).`,
      })
    } else if (agentType === 'case_analysis') {
      if (typeof body.matter_id !== 'string' || !isUuid(body.matter_id)) {
        return jsonResponse({ error: 'Select a valid Matter for case analysis.' }, 400, corsHeaders)
      }
      if (!openRouterKey) return jsonResponse({ error: 'OpenRouter is not configured' }, 503, corsHeaders)

      const { data: matter } = await supabase
        .from('legal_matters')
        .select('id, title, practice_area, jurisdiction, status, created_at')
        .eq('id', body.matter_id)
        .eq('owner_id', user.id)
        .maybeSingle()
      if (!matter) return jsonResponse({ error: 'Matter not found' }, 404, corsHeaders)
      runTitle = `${agent.name}: ${matter.title}`.slice(0, 180)

      const [tasksRes, notesRes, timelineRes, linksRes] = await Promise.all([
        supabase.from('legal_matter_tasks').select('title, due_date, completed_at').eq('matter_id', matter.id).eq('owner_id', user.id),
        supabase.from('legal_matter_notes').select('title, content, created_at').eq('matter_id', matter.id).eq('owner_id', user.id).limit(15),
        supabase.from('legal_matter_timeline').select('event_date, title, description, event_type').eq('matter_id', matter.id).eq('owner_id', user.id).order('event_date', { ascending: true }).limit(25),
        supabase.from('legal_matter_documents').select('document_id, role').eq('matter_id', matter.id).eq('owner_id', user.id).limit(10),
      ])

      const linkedIds = (linksRes.data ?? []).map((r: { document_id: string }) => r.document_id)
      const { data: linkedChunks } = linkedIds.length > 0
        ? await supabase
          .from('user_document_chunks')
          .select('id, document_id, text, page_number, chunk_index')
          .in('document_id', linkedIds)
          .eq('owner_id', user.id)
          .limit(15)
        : { data: [] }

      steps.push({
        step: 1,
        tool: 'owner_matter_reader',
        status: 'ok',
        summary: `Loaded ${(tasksRes.data ?? []).length} tasks, ${(notesRes.data ?? []).length} notes, ${(timelineRes.data ?? []).length} timeline events, and ${linkedIds.length} linked documents.`,
      })

      const matterSnapshot = JSON.stringify({
        matter,
        tasks: tasksRes.data ?? [],
        notes: notesRes.data ?? [],
        timeline: timelineRes.data ?? [],
        linked_excerpts: (linkedChunks ?? []).map((c: { text: string; page_number: number | null }) => ({
          page: c.page_number,
          excerpt: c.text.slice(0, 600),
        })),
      }).slice(0, 22_000)

      const route = resolveModelRoute('private_doc_qa', DATA_CLASSES.B_PRIVATE_DOC, Deno.env.toObject())
      const result = await generateWithOpenRouterResult(openRouterKey, {
        maxTokens: 1500,
        temperature: 0.1,
        model: agentPolicy.modelOverride ?? openRouterPolicy.model ?? route.model ?? undefined,
        fallbackModel: openRouterPolicy.fallbackModel ?? route.fallbackModel ?? undefined,
        messages: [
          {
            role: 'system',
            content: 'You are the LegaLens Case Analysis Agent. Summarize the user-entered matter records objectively using headings: (1) Case Overview & Status, (2) Chronology Summary, (3) Open Tasks & User-Entered Dates (note these are not calculated statutory limitation deadlines), (4) Evidence & Information Gaps, and (5) Questions for a Qualified Nigerian Lawyer. Use only the provided matter JSON.',
          },
          {
            role: 'user',
            content: `MATTER RECORDS:\n${matterSnapshot}\n\nFocus: ${query || 'Full case summary and readiness check'}`,
          },
        ],
      })
      totalTokens += result.usage.totalTokens
      providerUsed = result.provider
      modelUsed = result.model
      outputText = result.content.trim()
      if (detectSystemPromptLeakage(outputText)) {
        status = 'uncertain'
        outputText = 'Could not generate a safe case analysis without risking prompt leakage. Try asking a more specific question.'
        citationsOut = []
      }
      structuredOutput = {
        task_count: (tasksRes.data ?? []).length,
        note_count: (notesRes.data ?? []).length,
        timeline_count: (timelineRes.data ?? []).length,
        linked_document_count: linkedIds.length,
      }
      await recordAiUsage(service, {
        userId: user.id,
        feature: 'run_agent',
        provider: result.provider,
        model: result.model,
        promptTokens: result.usage.promptTokens,
        completionTokens: result.usage.completionTokens,
        totalTokens: result.usage.totalTokens,
        status: status === 'uncertain' ? 'blocked' : 'ok',
        fallbackUsed: result.fallbackUsed,
        latencyMs: result.latencyMs,
      })
      steps.push({
        step: 2,
        tool: 'grounded_synthesis',
        status: 'ok',
        summary: 'Generated owner-scoped case chronology and gap summary.',
      })
    } else if (agentType === 'legal_drafting') {
      if (!openRouterKey) return jsonResponse({ error: 'OpenRouter is not configured' }, 503, corsHeaders)
      const draftType = typeof body.draft_type === 'string' && Object.hasOwn(DRAFT_TEMPLATES, body.draft_type)
        ? (body.draft_type as keyof typeof DRAFT_TEMPLATES)
        : 'information_request'
      const structured = body.structured_inputs && typeof body.structured_inputs === 'object'
        ? (body.structured_inputs as Record<string, string>)
        : {}
      const inputAnalysis = analyzeDraftInputs(draftType, structured, query)
      if (inputAnalysis.formattedFacts.length < 20) {
        return jsonResponse({ error: 'Provide at least 20 characters of facts or structured inputs to draft.' }, 400, corsHeaders)
      }
      if (inputAnalysis.formattedFacts.length > 8000) {
        return jsonResponse({ error: 'Facts and structured inputs exceed the 8,000-character limit.' }, 400, corsHeaders)
      }
      const factsGuard = await screenPromptWithGroq(inputAnalysis.formattedFacts, DATA_CLASSES.C_USER_PII)
      if (factsGuard.blocked) {
        return jsonResponse({ error: 'Your drafting inputs could not be processed safely.' }, 400, corsHeaders)
      }
      steps.push({
        step: 1,
        tool: 'template_validator',
        status: 'ok',
        summary: `Checked ${DRAFT_TEMPLATES[draftType].label}; ${inputAnalysis.missingFields.length} missing input(s) flagged as placeholders.`,
      })

      const corpus = await hybridCorpusLookup(supabase, openRouterKey, `${DRAFT_TEMPLATES[draftType].label} ${query.slice(0, 200)}`, 3, service, user.id)
      totalTokens += corpus.tokens
      steps.push({
        step: 2,
        tool: 'hybrid_corpus_search',
        status: 'ok',
        summary: `Checked ${corpus.chunks.length} verified corpus reference(s) for background framing.`,
      })

      const route = resolveModelRoute('drafting', DATA_CLASSES.C_USER_PII, Deno.env.toObject())
      const result = await generateWithOpenRouterResult(openRouterKey, {
        maxTokens: 2000,
        temperature: 0.2,
        model: agentPolicy.modelOverride ?? openRouterPolicy.model ?? route.model ?? undefined,
        fallbackModel: openRouterPolicy.fallbackModel ?? route.fallbackModel ?? undefined,
        messages: [
          {
            role: 'system',
            content: `You are the LegaLens Drafting Agent (${DRAFT_TEMPLATES[draftType].label}). Produce a preliminary plain-language draft using ONLY the user facts provided, inserting clear [bracketed placeholders] for missing fields. Do not invent facts or claim the draft is lawyer-approved.`,
          },
          {
            role: 'user',
            content: inputAnalysis.formattedFacts,
          },
        ],
      })
      totalTokens += result.usage.totalTokens
      providerUsed = result.provider
      modelUsed = result.model
      const draftValidation = validateDraftOutput(result.content.trim())
      outputText = draftValidation.ok
        ? draftValidation.draft
        : 'Unable to safely finalize this draft. Please rephrase your facts and try again.'
      if (!draftValidation.ok) status = 'uncertain'
      structuredOutput = {
        draft_type: draftType,
        missing_fields: inputAnalysis.missingFields,
        clause_explanations: inputAnalysis.clauseExplanations,
      }
      await recordAiUsage(service, {
        userId: user.id,
        feature: 'run_agent',
        provider: result.provider,
        model: result.model,
        promptTokens: result.usage.promptTokens,
        completionTokens: result.usage.completionTokens,
        totalTokens: result.usage.totalTokens,
        status: draftValidation.ok ? 'ok' : 'blocked',
        fallbackUsed: result.fallbackUsed,
        latencyMs: result.latencyMs,
      })
      steps.push({
        step: 3,
        tool: 'draft_leakage_guard',
        status: draftValidation.ok ? 'ok' : 'blocked',
        summary: draftValidation.ok
          ? 'Validated draft output for emptiness, bounds, and prompt leakage.'
          : 'Blocked draft output due to leakage/validation policy.',
      })
    } else {
      // Corpus-backed agents: legal_research, legal_assistant, legal_rights, scenario_analysis, legal_compliance
      let effectiveQuery = query
      let complianceAudit: Record<string, unknown> | null = null

      if (agentType === 'legal_compliance') {
        const profile = body.compliance_profile && typeof body.compliance_profile === 'object'
          ? (body.compliance_profile as Record<string, unknown>)
          : {}
        complianceAudit = evaluateCompliancePosture(profile)
        steps.push({
          step: 1,
          tool: 'compliance_rule_evaluator',
          status: 'ok',
          summary: `Computed deterministic NDPA posture score ${complianceAudit.score}/100 (${complianceAudit.riskTier} risk).`,
        })
        if (!effectiveQuery) {
          const safeSector = String(profile.sector ?? 'organization').slice(0, 80)
          const sectorGuard = await screenPromptWithGroq(safeSector, dataClass)
          if (sectorGuard.blocked) {
            return jsonResponse({ error: 'Invalid sector description provided.' }, 400, corsHeaders)
          }
          effectiveQuery = `Nigerian business compliance and data protection obligations for ${escapePromptXml(safeSector)}`
        }
      } else {
        if (effectiveQuery.length < 3) {
          return jsonResponse({ error: 'Provide a legal question, scenario, or topic (at least 3 characters).' }, 400, corsHeaders)
        }
        const rewrite = await rewriteQueryWithHistory(effectiveQuery, [], dataClass)
        effectiveQuery = rewrite.query
        totalTokens += rewrite.usage.totalTokens
        steps.push({
          step: 1,
          tool: 'query_contextualizer',
          status: 'ok',
          summary: `Prepared search query (${effectiveQuery.slice(0, 90)}).`,
        })
      }

      const corpus = await hybridCorpusLookup(supabase, openRouterKey, effectiveQuery, 6, service, user.id)
      totalTokens += corpus.tokens
      steps.push({
        step: 2,
        tool: 'hybrid_corpus_search',
        status: 'ok',
        summary: `Retrieved ${corpus.chunks.length} verified current Nigerian source passage(s).`,
      })

      if (corpus.chunks.length === 0) {
        status = 'uncertain'
        providerUsed = 'deterministic'
        modelUsed = 'corpus_refusal'
        outputText = complianceAudit
          ? `Deterministic NDPA Compliance Score: ${complianceAudit.score}/100 (${complianceAudit.riskTier} risk).\n\nKey Findings:\n${(complianceAudit.findings as string[]).map((f) => `• ${f}`).join('\n') || '• Baseline controls confirmed.'}\n\nNote: NDPA 2023 statutory text is not yet indexed in LegaLens's verified corpus; consult qualified Nigerian privacy counsel to confirm sector-specific NDPC filing thresholds.`
          : "I couldn't find verified sources in LegaLens's current corpus to answer this query without guessing. Please check the missing statutes list or consult a qualified Nigerian lawyer."
        structuredOutput = complianceAudit ?? { corpus_coverage: 'none' }
      } else if (!openRouterKey) {
        const extract = buildSourceExtract(effectiveQuery, corpus.chunks)
        outputText = extract.answer
        status = 'uncertain'
        providerUsed = 'deterministic'
        modelUsed = 'source_extract'
        citationsOut = corpus.chunks
          .filter((c) => extract.citedChunkIds.includes(c.id))
          .map((c) => ({
            chunk_id: c.id,
            source_title: c.source_title,
            section_label: c.section_label,
            section_heading: c.section_heading,
            source_url: c.source_url,
          }))
      } else {
        const corpusContext = buildCorpusContext(corpus.chunks, 24_000)
        const route = resolveModelRoute('legal_qa_complex', dataClass, Deno.env.toObject())
        const effectiveModel = agentPolicy.modelOverride ?? openRouterPolicy.model ?? route.model ?? undefined
        const effectiveFallback = openRouterPolicy.fallbackModel ?? route.fallbackModel ?? undefined
        const roleDirective: Record<string, string> = {
          legal_research: 'Structure findings with headings: Research Findings, Verified Provisions, Cross-Source Notes, and Unresolved Gaps.',
          legal_assistant: 'Explain the applicable law in plain language, identify issues, and suggest practical next steps.',
          legal_rights: 'Explain the user rights clearly, practical self-protection steps, and official complaint channels.',
          scenario_analysis: 'Structure with headings: Legal Issues Identified, Potentially Applicable Provisions, Possible Interpretations, Missing Facts & Uncertainty, and Recommended Next Steps.',
          legal_compliance: `Integrate this deterministic posture assessment (${JSON.stringify(complianceAudit)}) with any relevant verified Nigerian statutory provisions without inventing unindexed NDPA text.`,
        }
        const gen = await generateWithOpenRouterResult(openRouterKey, {
          maxTokens: 1500,
          temperature: 0.1,
          model: effectiveModel,
          fallbackModel: effectiveFallback,
          messages: [
            {
              role: 'system',
              content: `You are the LegaLens ${agent.name} for Nigerian legal information (not legal advice). ${roleDirective[agentType] ?? ''}
CRITICAL RULES:
1. Rely ONLY on the <source> blocks below (plus the deterministic compliance checklist if provided).
2. Cite every claim from a source using [[cite:REF]] with exact ref="..." values.
3. Explicitly qualify Lagos State laws as Lagos-only.
4. Never invent statutes or sections.\n\nSOURCES:\n${corpusContext}`,
            },
            { role: 'user', content: `<user_question>${escapePromptXml(query || effectiveQuery)}</user_question>` },
          ],
        })
        totalTokens += gen.usage.totalTokens
        providerUsed = gen.provider
        modelUsed = gen.model
        await recordAiUsage(service, {
          userId: user.id,
          feature: 'run_agent',
          provider: gen.provider,
          model: gen.model,
          promptTokens: gen.usage.promptTokens,
          completionTokens: gen.usage.completionTokens,
          totalTokens: gen.usage.totalTokens,
          status: 'ok',
          fallbackUsed: gen.fallbackUsed,
          latencyMs: gen.latencyMs,
        })

        const citedIds = extractCitationIds(gen.content)
        const clean = gen.content.replace(/\[\[cite:[a-zA-Z0-9-]+\]\]/g, '').trim()
        const finalized = finalizeGroundedAnswer(effectiveQuery, clean, citedIds, corpus.chunks)
        outputText = finalized.answer
        let finalCitedIds = finalized.citedChunkIds
        const leaked = detectSystemPromptLeakage(outputText)
        status = finalized.uncertain || leaked ? 'uncertain' : 'completed'
        if (leaked) {
          const safe = buildSourceExtract(effectiveQuery, corpus.chunks)
          outputText = safe.answer
          finalCitedIds = safe.citedChunkIds
        }
        const citedChunks = corpus.chunks.filter((c) => finalCitedIds.includes(c.id))
        const check = verifyStatutoryCitationsAgainstSources(outputText, citedChunks)
        if (check.hasUnverifiedStatutes && finalized.answerMode === 'generated') {
          status = 'uncertain'
          outputText = `${outputText}\n\nVerification note: Verify ${check.unverifiedMentions.join(', ')} directly against the primary text.`
        }
        citationsOut = citedChunks.map((c) => ({
          chunk_id: c.id,
          source_title: c.source_title,
          section_label: c.section_label,
          section_heading: c.section_heading,
          source_url: c.source_url,
        }))
        if (complianceAudit) structuredOutput = complianceAudit
        steps.push({
          step: 3,
          tool: 'citation_verifier',
          status: 'ok',
          summary: `Verified ${citationsOut.length} grounded citation(s).`,
        })
      }
    }

    const latencyMs = Date.now() - startedAt
    const runId = await persistAgentRun(service, {
      userId: user.id,
      agentType,
      title: runTitle,
      inputPayload: { query, document_id: body.document_id ?? null, matter_id: body.matter_id ?? null },
      steps,
      outputText,
      structuredOutput,
      citations: citationsOut,
      status,
      provider: providerUsed,
      model: modelUsed,
      totalTokens,
      latencyMs,
    })

    return jsonResponse({
      run_id: runId,
      agent_type: agentType,
      title: runTitle,
      steps,
      output_text: outputText,
      structured_output: structuredOutput,
      citations: citationsOut,
      status,
      latency_ms: latencyMs,
    }, 200, corsHeaders)
  } catch (error) {
    console.error('Agent run failed:', error)
    return jsonResponse({ error: 'Agent execution failed. Please try again later.' }, 502, corsHeaders)
  }
})

async function hybridCorpusLookup(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  openRouterKey: string | undefined,
  query: string,
  maxChunks = 6,
  // deno-lint-ignore no-explicit-any
  usageClient?: any,
  userId?: string,
): Promise<{ chunks: CorpusChunk[]; tokens: number }> {
  let embedding: number[] | null = null
  let tokens = 0
  if (openRouterKey) {
    try {
      const embed = await embedWithOpenRouterResult(openRouterKey, query)
      embedding = embed.vectors[0]
      tokens += embed.usage.totalTokens
      if (embed.usage.totalTokens > 0) {
        await recordAiUsage(usageClient ?? supabase, {
          userId,
          feature: 'run_agent',
          provider: embed.provider,
          model: embed.model,
          promptTokens: embed.usage.promptTokens,
          completionTokens: embed.usage.completionTokens,
          totalTokens: embed.usage.totalTokens,
          status: 'ok',
          latencyMs: embed.latencyMs,
        })
      }
    } catch {
      embedding = null
    }
  }

  if (embedding) {
    const [vecRes, lexRes] = await Promise.all([
      supabase.rpc('match_document_chunks', {
        query_embedding: embedding,
        match_threshold: 0.68,
        match_count: maxChunks,
      }),
      supabase.rpc('search_verified_document_chunks', {
        query_text: query,
        match_count: maxChunks,
      }),
    ])
    const fused = mergeHybridChunks(
      vecRes.error ? [] : (vecRes.data ?? []),
      lexRes.error ? [] : (lexRes.data ?? []),
      query,
      maxChunks,
    ) as CorpusChunk[]
    return { chunks: fused, tokens }
  }

  const { data } = await supabase.rpc('search_verified_document_chunks', {
    query_text: query,
    match_count: maxChunks,
  })
  return { chunks: (data ?? []) as CorpusChunk[], tokens }
}

function buildCorpusContext(chunks: CorpusChunk[], maxChars = 24_000): string {
  const blocks: string[] = []
  let used = 0
  for (const c of chunks) {
    const jurisdiction = inferSourceJurisdiction(c.source_title)
    const escapedText = c.text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const block = `<source scope="public" ref="${c.id}" jurisdiction="${escapePromptXml(jurisdiction)}">\n<title>${escapePromptXml(c.source_title)} — ${escapePromptXml(c.section_label)}${c.section_heading ? `: ${escapePromptXml(c.section_heading)}` : ''}</title>\n<content>\n${escapedText}\n</content>\n</source>`
    if (used + block.length > maxChars && blocks.length > 0) break
    blocks.push(block.slice(0, maxChars))
    used += block.length
  }
  return blocks.join('\n\n')
}

async function persistAgentRun(
  // deno-lint-ignore no-explicit-any
  service: any,
  entry: {
    userId: string
    agentType: string
    title: string
    inputPayload: Record<string, unknown>
    steps: unknown[]
    outputText: string
    structuredOutput: Record<string, unknown>
    citations: unknown[]
    status: string
    provider: string
    model: string
    totalTokens: number
    latencyMs: number
  },
): Promise<string | null> {
  const { data, error } = await service
    .from('agent_runs')
    .insert({
      user_id: entry.userId,
      agent_type: entry.agentType,
      title: entry.title,
      input_payload: entry.inputPayload,
      steps: entry.steps,
      output_text: entry.outputText,
      structured_output: entry.structuredOutput,
      citations: entry.citations,
      status: entry.status,
      provider: entry.provider,
      model: entry.model,
      total_tokens: entry.totalTokens,
      latency_ms: entry.latencyMs,
    })
    .select('id')
    .single()
  if (error) {
    console.warn('Could not persist agent_runs row:', error.code ?? error.message)
    return null
  }
  return data?.id ?? null
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function jsonResponse(
  body: unknown,
  status = 200,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, 'Content-Type': 'application/json' },
  })
}
