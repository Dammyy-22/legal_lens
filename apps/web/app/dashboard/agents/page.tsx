'use client'

import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  CheckCircle2,
  Clock,
  Download,
  LoaderCircle,
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  runLegalAgent,
  type AgentRunResponse,
  type AgentType,
  type DraftType,
} from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent, type ConsentPurpose } from '@/lib/consent'
import { createClient } from '@/lib/supabase/client'

type AgentMeta = {
  id: AgentType
  name: string
  category:
    | 'research'
    | 'assistance'
    | 'documents'
    | 'rights'
    | 'analysis'
    | 'matters'
    | 'drafting'
    | 'verification'
    | 'compliance'
  consentPurpose: ConsentPurpose
  consentLabel: string
  description: string
  allowedTools: string[]
  maxSteps: number
  requiresDocument?: boolean
  requiresMatter?: boolean
  supportsDraftType?: boolean
  supportsCompliance?: boolean
  placeholder: string
}

const TOOL_LABELS: Record<string, string> = {
  hybrid_corpus_search: 'Statute search',
  citation_verifier: 'Citation verification',
  grounded_synthesis: 'Cited summary',
  safety_triage: 'Safety triage',
  owner_document_chunks: 'Document reader',
  document_citation_guard: 'Passage citation guard',
  owner_matter_reader: 'Matter records',
  template_validator: 'Template checklist',
  draft_leakage_guard: 'Draft safety filter',
  reference_extractor: 'Reference extraction',
  deterministic_citation_matrix: 'Corpus verification matrix',
  compliance_rule_evaluator: 'NDPA rule evaluator',
}

function humanToolLabel(tool: string): string {
  return TOOL_LABELS[tool] ?? tool.replace(/_/g, ' ')
}

const AGENTS: AgentMeta[] = [
  {
    id: 'legal_research',
    name: 'Legal Research Agent',
    category: 'research',
    consentPurpose: CONSENT_PURPOSES.legalQa,
    consentLabel: 'Legal Q&A zero-data-retention AI consent',
    description: 'Searches verified statutes for your question, writes a cited summary, and notes any gaps.',
    allowedTools: ['hybrid_corpus_search', 'citation_verifier', 'grounded_synthesis'],
    maxSteps: 3,
    placeholder: 'e.g. Compare constitutional fair hearing protections under Section 36 with arrest rights',
  },
  {
    id: 'legal_assistant',
    name: 'Legal Assistant Agent',
    category: 'assistance',
    consentPurpose: CONSENT_PURPOSES.legalQa,
    consentLabel: 'Legal Q&A zero-data-retention AI consent',
    description: 'Identifies legal issues, explains applicable Nigerian provisions, and outlines practical next steps.',
    allowedTools: ['safety_triage', 'hybrid_corpus_search', 'grounded_synthesis'],
    maxSteps: 3,
    placeholder: 'e.g. My employer withheld two months salary without notice. What Nigerian protections apply?',
  },
  {
    id: 'document_intelligence',
    name: 'Document Intelligence Agent',
    category: 'documents',
    consentPurpose: CONSENT_PURPOSES.privateDocuments,
    consentLabel: 'Private documents zero-data-retention AI consent',
    description: 'Extracts obligations, dates, risk signals, and exact passage citations from an uploaded file.',
    allowedTools: ['owner_document_chunks', 'document_citation_guard'],
    maxSteps: 3,
    requiresDocument: true,
    placeholder: 'Optional focus (e.g. Extract notice periods, indemnities, and payment schedules)',
  },
  {
    id: 'contract_review',
    name: 'Contract Review Agent',
    category: 'documents',
    consentPurpose: CONSENT_PURPOSES.privateDocuments,
    consentLabel: 'Private documents zero-data-retention AI consent',
    description: 'Reviews contract clauses against uploaded passages and cross-references statutory safeguards.',
    allowedTools: ['owner_document_chunks', 'hybrid_corpus_search', 'document_citation_guard'],
    maxSteps: 3,
    requiresDocument: true,
    placeholder: 'Optional focus (e.g. Review termination, dispute resolution, and liability caps)',
  },
  {
    id: 'legal_rights',
    name: 'Legal Rights Agent',
    category: 'rights',
    consentPurpose: CONSENT_PURPOSES.legalQa,
    consentLabel: 'Legal Q&A zero-data-retention AI consent',
    description: 'Explains constitutional, arrest, workplace, tenant, consumer, or data rights from verified texts.',
    allowedTools: ['safety_triage', 'hybrid_corpus_search', 'citation_verifier'],
    maxSteps: 3,
    placeholder: 'e.g. Police officers stopped me without stating an allegation and requested to inspect my phone',
  },
  {
    id: 'scenario_analysis',
    name: 'Scenario Analysis Agent',
    category: 'analysis',
    consentPurpose: CONSENT_PURPOSES.legalQa,
    consentLabel: 'Legal Q&A zero-data-retention AI consent',
    description: 'Checks the sequence of events and explains legal issues, rules, and points of uncertainty.',
    allowedTools: ['safety_triage', 'hybrid_corpus_search', 'citation_verifier'],
    maxSteps: 3,
    placeholder: 'Describe the events and decisions you want reviewed',
  },
  {
    id: 'case_analysis',
    name: 'Case Analysis Agent',
    category: 'matters',
    consentPurpose: CONSENT_PURPOSES.privateDocuments,
    consentLabel: 'Private documents zero-data-retention AI consent',
    description: 'Builds a private matter timeline, summarizes notes and evidence, and flags missing records.',
    allowedTools: ['owner_matter_reader', 'owner_document_chunks', 'grounded_synthesis'],
    maxSteps: 3,
    requiresMatter: true,
    placeholder: 'Optional question about this matter (e.g. Summarize open risks and missing evidence)',
  },
  {
    id: 'legal_drafting',
    name: 'Legal Drafting Agent',
    category: 'drafting',
    consentPurpose: CONSENT_PURPOSES.drafting,
    consentLabel: 'Drafting zero-data-retention AI consent',
    description: 'Checks required template fields, adds statutory context, and prepares an annotated first draft.',
    allowedTools: ['template_validator', 'hybrid_corpus_search', 'draft_leakage_guard'],
    maxSteps: 3,
    supportsDraftType: true,
    placeholder: 'List the parties, key facts, amounts or dates, and clauses you need',
  },
  {
    id: 'citation_verification',
    name: 'Citation Verification Agent',
    category: 'verification',
    consentPurpose: CONSENT_PURPOSES.legalQa,
    consentLabel: 'Legal Q&A zero-data-retention AI consent',
    description: 'Extracts section references and checks them against verified statutes in LegalLens.',
    allowedTools: ['reference_extractor', 'hybrid_corpus_search', 'deterministic_citation_matrix'],
    maxSteps: 3,
    placeholder: 'Paste legal text or citations (e.g. Section 36 Constitution, NDPA 2023, Police Act 2020)',
  },
  {
    id: 'legal_compliance',
    name: 'Legal Compliance Agent',
    category: 'compliance',
    consentPurpose: CONSENT_PURPOSES.legalQa,
    consentLabel: 'Legal Q&A zero-data-retention AI consent',
    description: 'Reviews NDPA 2023 and Nigerian regulatory obligations and suggests practical next steps.',
    allowedTools: ['compliance_rule_evaluator', 'hybrid_corpus_search', 'grounded_synthesis'],
    maxSteps: 3,
    supportsCompliance: true,
    placeholder: 'Describe your business activities, data flows, or compliance questions',
  },
]

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'research', label: 'Research' },
  { id: 'assistance', label: 'Assistant' },
  { id: 'documents', label: 'Documents' },
  { id: 'matters', label: 'Matters' },
  { id: 'drafting', label: 'Drafting' },
  { id: 'rights', label: 'Rights' },
  { id: 'verification', label: 'Verification' },
  { id: 'compliance', label: 'Compliance' },
] as const

const DRAFT_OPTIONS: { value: DraftType; label: string }[] = [
  { value: 'demand_letter', label: 'Formal Demand Letter' },
  { value: 'complaint_letter', label: 'Formal Complaint Letter' },
  { value: 'employment_agreement', label: 'Employment Agreement' },
  { value: 'tenancy_agreement', label: 'Residential Tenancy Agreement' },
  { value: 'service_agreement', label: 'Service Agreement' },
  { value: 'nda', label: 'Non-Disclosure Agreement (NDA)' },
  { value: 'privacy_policy', label: 'NDPA Privacy Policy' },
  { value: 'data_processing_agreement', label: 'Data Processing Agreement (DPA)' },
  { value: 'mou', label: 'Memorandum of Understanding (MoU)' },
]

type StoredAgentRun = {
  id: string
  agent_type: AgentType
  title: string
  status: string
  output_text: string
  steps: AgentRunResponse['steps']
  structured_output: Record<string, unknown>
  citations: AgentRunResponse['citations']
  latency_ms: number | null
  created_at: string
}

type DocOption = { id: string; original_filename: string }
type MatterOption = { id: string; title: string }

function AgentsPageContent() {
  const searchParams = useSearchParams()
  const paramAgent = searchParams.get('agent') as AgentType | null
  const paramTopic = searchParams.get('topic') ?? ''

  const initialAgent =
    paramAgent && AGENTS.some((a) => a.id === paramAgent) ? paramAgent : 'legal_research'

  const [selectedAgentId, setSelectedAgentId] = useState<AgentType>(initialAgent)
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [query, setQuery] = useState(paramTopic)

  const [readyDocs, setReadyDocs] = useState<DocOption[]>([])
  const [selectedDocId, setSelectedDocId] = useState('')
  const [matters, setMatters] = useState<MatterOption[]>([])
  const [selectedMatterId, setSelectedMatterId] = useState('')
  const [draftType, setDraftType] = useState<DraftType>('demand_letter')

  const [orgSector, setOrgSector] = useState('Technology / FinTech')
  const [handlesSensitiveData, setHandlesSensitiveData] = useState(true)
  const [processesCrossBorder, setProcessesCrossBorder] = useState(false)

  const [consentMap, setConsentMap] = useState<Record<string, boolean>>({})
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [activeRun, setActiveRun] = useState<AgentRunResponse | null>(null)
  const [recentRuns, setRecentRuns] = useState<StoredAgentRun[]>([])

  const selectedAgent = useMemo(
    () => AGENTS.find((a) => a.id === selectedAgentId) ?? AGENTS[0],
    [selectedAgentId],
  )

  const loadWorkspaceData = useCallback(async () => {
    const supabase = createClient()
    const [docsRes, mattersRes, runsRes] = await Promise.allSettled([
      supabase
        .from('user_documents')
        .select('id, original_filename')
        .eq('processing_status', 'ready')
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('legal_matters')
        .select('id, title')
        .order('updated_at', { ascending: false })
        .limit(20),
      supabase
        .from('agent_runs')
        .select('id, agent_type, title, status, output_text, steps, structured_output, citations, latency_ms, created_at')
        .order('created_at', { ascending: false })
        .limit(12),
    ])

    if (docsRes.status === 'fulfilled' && !docsRes.value.error && Array.isArray(docsRes.value.data)) {
      const list = docsRes.value.data as DocOption[]
      setReadyDocs(list)
      setSelectedDocId((curr) => curr || list[0]?.id || '')
    }
    if (mattersRes.status === 'fulfilled' && !mattersRes.value.error && Array.isArray(mattersRes.value.data)) {
      const list = mattersRes.value.data as MatterOption[]
      setMatters(list)
      setSelectedMatterId((curr) => curr || list[0]?.id || '')
    }
    if (runsRes.status === 'fulfilled' && !runsRes.value.error && Array.isArray(runsRes.value.data)) {
      setRecentRuns(runsRes.value.data as StoredAgentRun[])
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(async () => {
      if (!active) return
      void loadWorkspaceData()
      const [qa, docs, drafting] = await Promise.all([
        hasCurrentConsent(CONSENT_PURPOSES.legalQa),
        hasCurrentConsent(CONSENT_PURPOSES.privateDocuments),
        hasCurrentConsent(CONSENT_PURPOSES.drafting),
      ])
      if (active) {
        setConsentMap({
          [CONSENT_PURPOSES.legalQa]: qa,
          [CONSENT_PURPOSES.privateDocuments]: docs,
          [CONSENT_PURPOSES.drafting]: drafting,
        })
      }
    })
    return () => {
      active = false
    }
  }, [loadWorkspaceData])

  const currentConsentGranted = Boolean(consentMap[selectedAgent.consentPurpose])

  async function handleRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!currentConsentGranted) {
      setError(`Confirm ${selectedAgent.consentLabel} before running ${selectedAgent.name}.`)
      return
    }
    if (selectedAgent.requiresDocument && !selectedDocId) {
      setError('Select a processed ready document for this agent.')
      return
    }
    if (selectedAgent.requiresMatter && !selectedMatterId) {
      setError('Select a legal matter for this agent.')
      return
    }
    if (!selectedAgent.requiresDocument && !selectedAgent.requiresMatter && query.trim().length < 3) {
      setError('Enter a clear prompt or legal text (at least 3 characters).')
      return
    }

    setRunning(true)
    try {
      await ensureConsent(selectedAgent.consentPurpose)
      const res = await runLegalAgent(selectedAgent.id, {
        query: query.trim() || undefined,
        document_id: selectedAgent.requiresDocument ? selectedDocId : undefined,
        matter_id: selectedAgent.requiresMatter ? selectedMatterId : undefined,
        draft_type: selectedAgent.supportsDraftType ? draftType : undefined,
        compliance_profile: selectedAgent.supportsCompliance
          ? {
              sector: orgSector,
              handles_sensitive_data: handlesSensitiveData,
              processes_cross_border: processesCrossBorder,
            }
          : undefined,
      })
      setActiveRun(res)
      void loadWorkspaceData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent execution failed.')
    } finally {
      setRunning(false)
    }
  }

  async function handleDeleteRun(runId: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase.from('agent_runs').delete().eq('id', runId)
    if (delErr) {
      setError(delErr.message)
      return
    }
    setRecentRuns((prev) => prev.filter((r) => r.id !== runId))
  }

  function handleExportRun(run: AgentRunResponse) {
    const lines = [
      `# ${run.title}`,
      `Agent: ${run.agent_type} | Status: ${run.status} | Latency: ${run.latency_ms}ms`,
      ``,
      `## Execution Steps`,
      ...run.steps.map((s) => `- Step ${s.step} (${humanToolLabel(s.tool)}): [${s.status}] ${s.summary}`),
      ``,
      `## Output`,
      run.output_text,
    ]
    if (run.citations.length > 0) {
      lines.push(``, `## Citations`)
      for (const c of run.citations) {
        lines.push(`- ${c.source_title}, ${c.section_label}`)
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `legallens-${run.agent_type}-${Date.now()}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  const visibleAgents =
    categoryFilter === 'all' ? AGENTS : AGENTS.filter((a) => a.category === categoryFilter)

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
          AI agents studio
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Choose the right tool for your legal task.
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">
          Pick a focused agent to research statutes, review a contract, verify citations, or check NDPA compliance.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[270px_minmax(0,1fr)]">
        {/* Master Agent Directory */}
        <aside className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-1.5 border-b border-ink/10 pb-2.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`rounded px-2 py-1 text-[11px] transition-colors ${
                  categoryFilter === cat.id
                    ? 'bg-ink font-medium text-white'
                    : 'text-ink-400 hover:bg-white hover:text-ink'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <ul className="max-h-60 divide-y divide-ink/10 overflow-y-auto rounded-lg border border-ink/10 bg-white xl:max-h-none">
            {visibleAgents.map((agent) => {
              const active = agent.id === selectedAgent.id
              return (
                <li key={agent.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAgentId(agent.id)
                      setActiveRun(null)
                      setError('')
                    }}
                    className={`block w-full border-l-2 px-4 py-3 text-left transition-colors ${
                      active
                        ? 'border-l-brass bg-paper/50'
                        : 'border-l-transparent hover:bg-paper/30'
                    }`}
                  >
                    <p className="font-mono text-[10px] uppercase tracking-wide text-brass-600">
                      {agent.category}
                    </p>
                    <p className={`mt-0.5 text-sm ${active ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>
                      {agent.name}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-400">
                      {agent.description}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>
        </aside>

        {/* Detail Runner & History */}
        <div className="min-w-0 space-y-6">
          <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                  Selected agent, max {selectedAgent.maxSteps} steps
                </p>
                <h2 className="mt-0.5 font-display text-xl font-medium text-ink">{selectedAgent.name}</h2>
                <p className="mt-1 text-xs text-ink-400">{selectedAgent.description}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedAgent.allowedTools.map((tool) => (
                  <span
                    key={tool}
                    className="inline-flex items-center gap-1 rounded border border-ink/10 bg-[#F8F7F4] px-2 py-0.5 text-[11px] text-ink-400"
                  >
                    <ShieldCheck size={11} className="text-brass-600" />
                    {humanToolLabel(tool)}
                  </span>
                ))}
              </div>
            </div>

            {error && (
              <p role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
                {error}
              </p>
            )}

            <form onSubmit={handleRun} className="space-y-4">
              {selectedAgent.requiresDocument && (
                <label className="block text-xs font-medium text-ink">
                  Ready uploaded document
                  <select
                    value={selectedDocId}
                    onChange={(event) => setSelectedDocId(event.target.value)}
                    className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-3 text-sm text-ink focus:border-brass focus:outline-none"
                  >
                    <option value="">Choose a ready document</option>
                    {readyDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.original_filename}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {selectedAgent.requiresMatter && (
                <label className="block text-xs font-medium text-ink">
                  Legal matter
                  <select
                    value={selectedMatterId}
                    onChange={(event) => setSelectedMatterId(event.target.value)}
                    className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-3 text-sm text-ink focus:border-brass focus:outline-none"
                  >
                    <option value="">Choose a matter</option>
                    {matters.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {selectedAgent.supportsDraftType && (
                <label className="block text-xs font-medium text-ink">
                  Template type
                  <select
                    value={draftType}
                    onChange={(event) => setDraftType(event.target.value as DraftType)}
                    className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-3 text-sm text-ink focus:border-brass focus:outline-none"
                  >
                    {DRAFT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {selectedAgent.supportsCompliance && (
                <div className="grid grid-cols-1 gap-3 rounded-md border border-ink/10 bg-[#F8F7F4] p-3.5 md:grid-cols-3">
                  <label className="text-xs font-medium text-ink">
                    Sector
                    <input
                      value={orgSector}
                      onChange={(event) => setOrgSector(event.target.value)}
                      className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-white px-2.5 text-xs text-ink focus:border-brass focus:outline-none"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={handlesSensitiveData}
                      onChange={(event) => setHandlesSensitiveData(event.target.checked)}
                    />
                    Processes sensitive personal data
                  </label>
                  <label className="flex items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={processesCrossBorder}
                      onChange={(event) => setProcessesCrossBorder(event.target.checked)}
                    />
                    Cross-border data transfers
                  </label>
                </div>
              )}

              <div>
                <label htmlFor="agent-prompt" className="mb-1 block text-xs font-medium text-ink">
                  Instructions or prompt
                </label>
                <textarea
                  id="agent-prompt"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  rows={4}
                  maxLength={4000}
                  placeholder={selectedAgent.placeholder}
                  className="w-full rounded-md border border-ink/15 p-3 text-sm leading-relaxed text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs leading-relaxed text-ink-400">
                <input
                  type="checkbox"
                  checked={currentConsentGranted}
                  onChange={(event) =>
                    setConsentMap((prev) => ({
                      ...prev,
                      [selectedAgent.consentPurpose]: event.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
                />
                <span>
                  I confirm <strong className="text-ink">{selectedAgent.consentLabel}</strong> for running this agent via zero-data-retention AI providers.
                </span>
              </label>

              <button
                type="submit"
                disabled={running || !currentConsentGranted}
                className="inline-flex min-h-10 items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-40"
              >
                {running ? <LoaderCircle size={15} className="animate-spin" /> : <Play size={15} />}
                {running ? 'Running workflow...' : `Start ${selectedAgent.name}`}
              </button>
            </form>

            {activeRun && (
              <div className="mt-6 space-y-4 border-t border-ink/10 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wide text-brass-600">
                      {activeRun.status}, {activeRun.latency_ms} ms
                    </p>
                    <h3 className="font-display text-lg font-medium text-ink">{activeRun.title}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleExportRun(activeRun)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                  >
                    <Download size={13} /> Export (.md)
                  </button>
                </div>

                <ol className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  {activeRun.steps.map((step) => (
                    <li key={step.step} className="rounded-md border border-ink/10 bg-[#F8F7F4] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase text-brass-600">
                          {step.step}. {humanToolLabel(step.tool)}
                        </span>
                        <CheckCircle2 size={13} className="text-ink-600" />
                      </div>
                      <p className="mt-1 text-ink">{step.summary}</p>
                    </li>
                  ))}
                </ol>

                <article className="rounded-md border border-ink/10 bg-paper/35 p-4 sm:p-5">
                  <p className="whitespace-pre-line break-words text-sm leading-7 text-ink">{activeRun.output_text}</p>
                </article>

                {activeRun.citations.length > 0 && (
                  <div>
                    <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                      Citations &amp; references
                    </p>
                    <ul className="space-y-1.5 text-xs text-ink-400">
                      {activeRun.citations.map((c, idx) => (
                        <li key={`${c.source_title}-${idx}`} className="border-l-2 border-brass/50 pl-2.5">
                          <span className="text-ink">{c.source_title}</span>, {c.section_label}
                          {c.section_heading ? `: ${c.section_heading}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Recent Runs */}
          <section className="rounded-lg border border-ink/10 bg-white">
            <div className="flex items-center gap-2 border-b border-ink/10 px-5 py-3.5">
              <Clock size={15} className="text-brass-600" />
              <h2 className="font-display text-base font-medium text-ink">Execution history</h2>
            </div>
            {recentRuns.length === 0 ? (
              <p className="px-5 py-5 text-sm text-ink-400">
                No saved agent executions yet. Run an agent above to record its output and verification trace.
              </p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {recentRuns.map((run) => (
                  <li key={run.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{run.title}</p>
                      <p className="mt-0.5 font-mono text-[10px] uppercase text-ink-400">
                        {run.agent_type.replace(/_/g, ' ')}, {run.status},{' '}
                        {new Date(run.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAgentId(run.agent_type)
                          setActiveRun({
                            run_id: run.id,
                            agent_type: run.agent_type,
                            title: run.title,
                            steps: run.steps ?? [],
                            output_text: run.output_text,
                            structured_output: run.structured_output ?? {},
                            citations: run.citations ?? [],
                            status: run.status as AgentRunResponse['status'],
                            latency_ms: run.latency_ms ?? 0,
                          })
                        }}
                        className="rounded border border-ink/15 bg-white px-2.5 py-1 font-medium text-ink hover:bg-paper"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRun(run.id)}
                        aria-label={`Delete run ${run.title}`}
                        className="rounded p-1 text-ink-400 hover:text-seal"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

export default function AgentsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-6 py-12 text-sm text-ink-400">
          Loading AI Agents...
        </div>
      }
    >
      <AgentsPageContent />
    </Suspense>
  )
}
