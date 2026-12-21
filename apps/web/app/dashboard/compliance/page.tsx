'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FilePenLine,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { runLegalAgent, type AgentRunResponse } from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'

type DataVolume = 'under_1000' | '1000_to_10000' | 'over_10000'
type ChecklistStatus = 'pending' | 'in_progress' | 'completed' | 'not_applicable'

interface ComplianceAssessment {
  id: string
  organization_name: string
  sector: string
  handles_sensitive_data: boolean
  processes_cross_border: boolean
  data_subject_volume: DataVolume
  answers: Record<string, boolean>
  score: number
  risk_tier: 'low' | 'moderate' | 'high'
  findings: string[]
  recommendations: string[]
  created_at: string
}

interface ComplianceChecklistItem {
  id: string
  framework: string
  category: string
  title: string
  description: string | null
  status: ChecklistStatus
  due_date: string | null
  notes: string | null
  created_at: string
}

const GOVERNANCE_CONTROLS: { key: string; label: string; weight: number; guidance: string }[] = [
  { key: 'privacy_notice', label: 'Published NDPA-aligned privacy notice', weight: 15, guidance: 'Publish transparent lawful bases, retention periods, and DPO contact.' },
  { key: 'lawful_basis_register', label: 'Record of processing and lawful bases maintained', weight: 15, guidance: 'Document lawful basis (consent, contract, legal obligation, legitimate interest).' },
  { key: 'dpo_designated', label: 'Data protection officer (DPO) or privacy lead appointed', weight: 15, guidance: 'Mandatory for data controllers of major importance under NDPA 2023.' },
  { key: 'vendor_dpa', label: 'Data processing agreements executed with third-party processors', weight: 15, guidance: 'Execute written DPAs with cloud, payroll, and SaaS vendors.' },
  { key: 'breach_response_plan', label: '72-hour data breach incident response plan tested', weight: 10, guidance: 'Establish escalation flow for NDPC notification and subject notice.' },
  { key: 'dsr_workflow', label: 'Data subject rights request workflow operational', weight: 10, guidance: 'Handle access, correction, erasure, and withdrawal requests within statutory window.' },
  { key: 'cross_border_safeguards', label: 'Cross-border transfer adequacy or contractual safeguards verified', weight: 10, guidance: 'Confirm destination adequacy or standard contractual clauses before exporting Nigerian data.' },
  { key: 'technical_security', label: 'Encryption at rest and in transit, plus MFA enforced on customer data', weight: 10, guidance: 'Protect stored personal records with role-based access and encryption.' },
]

const STARTER_CHECKLIST = [
  { framework: 'NDPA 2023', category: 'Transparency', title: 'Update public privacy policy for NDPA 2023 disclosures', description: 'Include lawful bases, data subject rights, retention schedules, and DPO contact.' },
  { framework: 'NDPA 2023', category: 'Vendors', title: 'Execute data processing agreements with hosting and SaaS vendors', description: 'Verify breach reporting timelines and sub-processor controls.' },
  { framework: 'NDPA 2023', category: 'Governance', title: 'Register or assess data controller of major importance (NDPC) status', description: 'Check current NDPC thresholds based on processed Nigerian data subjects.' },
  { framework: 'NDPA 2023', category: 'Security', title: 'Conduct annual technical and organizational security audit (CAR filing prep)', description: 'Review access logs, encryption, and breach drill readiness.' },
  { framework: 'NDPA 2023', category: 'Data subject rights', title: 'Document intake SOP for access, correction, and deletion requests', description: 'Ensure clear tracking mailbox and verification protocol.' },
]

export default function CompliancePage() {
  const [organizationName, setOrganizationName] = useState('')
  const [sector, setSector] = useState('Technology / FinTech')
  const [handlesSensitiveData, setHandlesSensitiveData] = useState(false)
  const [processesCrossBorder, setProcessesCrossBorder] = useState(false)
  const [volume, setVolume] = useState<DataVolume>('under_1000')
  const [controls, setControls] = useState<Record<string, boolean>>({})

  const [assessments, setAssessments] = useState<ComplianceAssessment[]>([])
  const [checklist, setChecklist] = useState<ComplianceChecklistItem[]>([])
  const [newItemTitle, setNewItemTitle] = useState('')
  const [newItemCategory, setNewItemCategory] = useState('Governance')
  const [newItemDueDate, setNewItemDueDate] = useState('')

  const [providerConsent, setProviderConsent] = useState(false)
  const [aiRun, setAiRun] = useState<AgentRunResponse | null>(null)
  const [runningAi, setRunningAi] = useState(false)

  const [loading, setLoading] = useState(true)
  const [savingAssessment, setSavingAssessment] = useState(false)
  const [addingChecklistItem, setAddingChecklistItem] = useState(false)
  const [initializingStarter, setInitializingStarter] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadComplianceData = useCallback(async () => {
    setLoading(true)
    const supabase = createClient()
    const [assessRes, listRes] = await Promise.allSettled([
      supabase
        .from('compliance_assessments')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('compliance_checklist_items')
        .select('*')
        .order('due_date', { ascending: true }),
    ])

    if (assessRes.status === 'fulfilled' && !assessRes.value.error && Array.isArray(assessRes.value.data)) {
      setAssessments(assessRes.value.data as ComplianceAssessment[])
    }
    if (listRes.status === 'fulfilled' && !listRes.value.error && Array.isArray(listRes.value.data)) {
      setChecklist(listRes.value.data as ComplianceChecklistItem[])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      void loadComplianceData()
      hasCurrentConsent(CONSENT_PURPOSES.legalQa).then((ok) => {
        if (active && ok) setProviderConsent(true)
      })
    })
    return () => {
      active = false
    }
  }, [loadComplianceData])

  const liveScorePreview = useMemo(() => {
    let rawScore = GOVERNANCE_CONTROLS.reduce((sum, item) => (controls[item.key] ? sum + item.weight : sum), 0)
    if (handlesSensitiveData && !controls.technical_security) rawScore = Math.max(0, rawScore - 10)
    if (processesCrossBorder && !controls.cross_border_safeguards) rawScore = Math.max(0, rawScore - 10)
    const tier: 'low' | 'moderate' | 'high' = rawScore >= 75 ? 'low' : rawScore >= 45 ? 'moderate' : 'high'
    const missing = GOVERNANCE_CONTROLS.filter((c) => !controls[c.key])
    return { score: rawScore, riskTier: tier, missing }
  }, [controls, handlesSensitiveData, processesCrossBorder])

  async function handleSaveAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!organizationName.trim()) {
      setError('Enter your organization or project name.')
      return
    }
    setSavingAssessment(true)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const findings: string[] = []
      if (handlesSensitiveData) findings.push('Sensitive personal data handling triggers heightened NDPA 2023 security duties.')
      if (processesCrossBorder) findings.push('Cross-border transfers require documented NDPA transfer safeguards or adequacy verification.')
      if (volume !== 'under_1000') findings.push('Scale may trigger Data Controller of Major Importance registration assessment with NDPC.')
      for (const m of liveScorePreview.missing) {
        findings.push(`Control gap: ${m.label}`)
      }
      const recommendations = liveScorePreview.missing.map((m) => m.guidance)

      const { error: insertErr } = await supabase.from('compliance_assessments').insert({
        owner_id: user.id,
        organization_name: organizationName.trim(),
        sector: sector.trim() || 'General Business',
        handles_sensitive_data: handlesSensitiveData,
        processes_cross_border: processesCrossBorder,
        data_subject_volume: volume,
        answers: controls,
        score: liveScorePreview.score,
        risk_tier: liveScorePreview.riskTier,
        findings,
        recommendations,
      })
      if (insertErr) throw insertErr
      setNotice('NDPA 2023 readiness assessment saved.')
      await loadComplianceData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save assessment.')
    } finally {
      setSavingAssessment(false)
    }
  }

  async function handleRunComplianceAgent() {
    if (!providerConsent) {
      setError('Confirm AI consent before running the Legal Compliance Agent.')
      return
    }
    setRunningAi(true)
    setError('')
    try {
      await ensureConsent(CONSENT_PURPOSES.legalQa)
      const res = await runLegalAgent('legal_compliance', {
        query: `Evaluate Nigerian NDPA 2023 compliance posture for ${organizationName.trim() || 'a Nigerian organization'} in ${sector} (data volume: ${volume}).`,
        compliance_profile: {
          organization_name: organizationName.trim() || 'Organization',
          sector,
          handles_sensitive_data: handlesSensitiveData,
          processes_cross_border: processesCrossBorder,
          data_subject_volume: volume,
          controls,
        },
      })
      setAiRun(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run compliance agent.')
    } finally {
      setRunningAi(false)
    }
  }

  async function handleInitStarterChecklist() {
    setInitializingStarter(true)
    setError('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const existingTitles = new Set(checklist.map((c) => c.title.toLowerCase()))
      const toInsert = STARTER_CHECKLIST.filter((s) => !existingTitles.has(s.title.toLowerCase())).map((s) => ({
        owner_id: user.id,
        framework: s.framework,
        category: s.category,
        title: s.title,
        description: s.description,
        status: 'pending',
      }))
      if (toInsert.length === 0) {
        setNotice('Starter NDPA 2023 items are already in your checklist.')
        return
      }
      const { error: insertErr } = await supabase.from('compliance_checklist_items').insert(toInsert)
      if (insertErr) throw insertErr
      setNotice(`Added ${toInsert.length} NDPA 2023 starter obligations.`)
      await loadComplianceData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize checklist.')
    } finally {
      setInitializingStarter(false)
    }
  }

  async function handleAddChecklistItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!newItemTitle.trim() || addingChecklistItem) return
    setAddingChecklistItem(true)
    setError('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')
      const { error: insertErr } = await supabase.from('compliance_checklist_items').insert({
        owner_id: user.id,
        framework: 'NDPA 2023',
        category: newItemCategory,
        title: newItemTitle.trim(),
        due_date: newItemDueDate || null,
        status: 'pending',
      })
      if (insertErr) throw insertErr
      setNewItemTitle('')
      setNewItemDueDate('')
      await loadComplianceData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add checklist item.')
    } finally {
      setAddingChecklistItem(false)
    }
  }

  async function handleCycleStatus(item: ComplianceChecklistItem) {
    const order: ChecklistStatus[] = ['pending', 'in_progress', 'completed', 'not_applicable']
    const nextStatus = order[(order.indexOf(item.status) + 1) % order.length]
    const supabase = createClient()
    const { error: updErr } = await supabase
      .from('compliance_checklist_items')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', item.id)
    if (updErr) {
      setError(updErr.message)
      return
    }
    setChecklist((prev) => prev.map((row) => (row.id === item.id ? { ...row, status: nextStatus } : row)))
  }

  async function handleDeleteChecklistItem(id: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase.from('compliance_checklist_items').delete().eq('id', id)
    if (delErr) {
      setError(delErr.message)
      return
    }
    setChecklist((prev) => prev.filter((item) => item.id !== id))
  }

  function handleExportAuditPrep() {
    const latest = assessments[0]
    const lines = [
      `# LegalLens NDPA 2023 Audit & Compliance Prep Pack`,
      `Generated: ${new Date().toISOString()}`,
      ``,
      ...(latest
        ? [
            `## Latest Assessment: ${latest.organization_name} (${latest.sector})`,
            `- Score: ${latest.score}/100 (Risk Tier: ${latest.risk_tier.toUpperCase()})`,
            `- Sensitive Data: ${latest.handles_sensitive_data ? 'Yes' : 'No'} | Cross-Border: ${latest.processes_cross_border ? 'Yes' : 'No'}`,
            ``,
            `### Findings`,
            ...latest.findings.map((f) => `- ${f}`),
            ``,
            `### Recommendations`,
            ...latest.recommendations.map((r) => `- ${r}`),
            ``,
          ]
        : []),
      `## Compliance Checklist (${checklist.length} items)`,
      ...checklist.map(
        (c) => `- [${c.status.toUpperCase()}] **${c.title}** (${c.framework}, ${c.category}${c.due_date ? `, Due ${c.due_date}` : ''})`,
      ),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `legallens-ndpa-audit-prep-${Date.now()}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-ink/10 pb-5">
        <div>
 <p className="font-mono text-[11px] text-brass-600">
            Business compliance
          </p>
          <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
            Stay ahead of NDPA 2023 obligations.
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-400">
            Check your readiness score, track compliance tasks, and draft your privacy policy or DPA in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportAuditPrep}
          className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper"
        >
          <Download size={13} /> Export audit prep (.md)
        </button>
      </header>

      {error && <p role="alert" className="mb-5 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">{error}</p>}
      {notice && <p role="status" className="mb-5 rounded-md border border-ink/15 bg-white p-3 text-sm text-ink">{notice}</p>}

      {/* Policy Drafting Links */}
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          href="/dashboard/drafting?template=privacy_policy"
          className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white px-4 py-3.5 transition-colors hover:border-brass/50"
        >
          <span className="flex items-center gap-3">
            <FilePenLine size={16} className="text-brass-600" />
            <span>
              <span className="block text-sm font-medium text-ink">Draft NDPA privacy policy</span>
              <span className="block text-xs text-ink-400">Organization privacy disclosures</span>
            </span>
          </span>
          <span className="font-mono text-xs text-brass-600">Open →</span>
        </Link>
        <Link
          href="/dashboard/drafting?template=data_processing_agreement"
          className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white px-4 py-3.5 transition-colors hover:border-brass/50"
        >
          <span className="flex items-center gap-3">
            <ShieldCheck size={16} className="text-brass-600" />
            <span>
              <span className="block text-sm font-medium text-ink">Draft data processing agreement</span>
              <span className="block text-xs text-ink-400">Controller-processor vendor contract</span>
            </span>
          </span>
          <span className="font-mono text-xs text-brass-600">Open →</span>
        </Link>
      </div>

      {/* NDPA Readiness Assessment */}
      <section className="mb-8 rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-4">
          <div>
            <p className="font-mono text-[10px] text-brass-600">Self-assessment</p>
            <h2 className="mt-0.5 font-display text-lg font-medium text-ink">NDPA 2023 readiness assessment</h2>
          </div>
          <div className="text-right">
            <p className="font-mono text-[10px] text-ink-400">Posture score</p>
            <p className="font-display text-xl font-semibold text-ink">
              {liveScorePreview.score}/100,{' '}
              <span className={liveScorePreview.riskTier === 'high' ? 'text-seal' : 'text-brass-600'}>
                {liveScorePreview.riskTier} risk
              </span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveAssessment} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="text-xs font-medium text-ink">
              Organization name
              <input
                required
                value={organizationName}
                onChange={(event) => setOrganizationName(event.target.value)}
                placeholder="e.g. PayBridge Nigeria Ltd"
                className="mt-1 min-h-9 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
              />
            </label>
            <label className="text-xs font-medium text-ink">
              Sector
              <input
                value={sector}
                onChange={(event) => setSector(event.target.value)}
                className="mt-1 min-h-9 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
              />
            </label>
            <label className="text-xs font-medium text-ink">
              Nigerian data subjects
              <select
                value={volume}
                onChange={(event) => setVolume(event.target.value as DataVolume)}
                className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-white px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
              >
                <option value="under_1000">Under 1,000</option>
                <option value="1000_to_10000">1,000 to 10,000</option>
                <option value="over_10000">Over 10,000</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-6 rounded-md border border-ink/10 bg-[#F8F7F4] p-3.5 text-xs text-ink">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={handlesSensitiveData}
                onChange={(event) => setHandlesSensitiveData(event.target.checked)}
              />
              Handles sensitive personal data (health, biometrics, minors, financial IDs)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={processesCrossBorder}
                onChange={(event) => setProcessesCrossBorder(event.target.checked)}
              />
              Transfers personal data outside Nigeria
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {GOVERNANCE_CONTROLS.map((ctrl) => (
              <label
                key={ctrl.key}
                className="flex items-start gap-2.5 rounded-md border border-ink/10 bg-[#F8F7F4]/70 p-3 text-xs text-ink"
              >
                <input
                  type="checkbox"
                  checked={Boolean(controls[ctrl.key])}
                  onChange={(event) =>
                    setControls((prev) => ({ ...prev, [ctrl.key]: event.target.checked }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold">{ctrl.label}</span>
                  <span className="mt-0.5 block text-[11px] text-ink-400">{ctrl.guidance}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-ink/10 pt-4">
            <button
              type="submit"
              disabled={savingAssessment}
              className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
            >
              {savingAssessment ? <LoaderCircle size={13} className="animate-spin" /> : <ClipboardCheck size={13} />}
              Save NDPA assessment
            </button>

            <button
              type="button"
              disabled={runningAi || !providerConsent}
              onClick={() => void handleRunComplianceAgent()}
              className="inline-flex items-center gap-2 rounded-md border border-ink/15 bg-white px-4 py-2 text-xs font-medium text-ink hover:bg-paper disabled:opacity-40"
            >
              {runningAi ? <LoaderCircle size={13} className="animate-spin" /> : <Bot size={13} />}
              Run legal compliance agent
            </button>
          </div>

          <label className="flex items-start gap-2 text-xs text-ink-400">
            <input
              type="checkbox"
              checked={providerConsent}
              onChange={(event) => setProviderConsent(event.target.checked)}
              className="mt-0.5"
            />
            <span>Consent to sending organization compliance profile to zero-data-retention AI for Legal compliance agent review.</span>
          </label>
        </form>

        {aiRun && (
          <article className="mt-5 rounded-md border border-ink/10 bg-[#F8F7F4] p-4">
            <p className="font-mono text-[10px] text-brass-600">
              Legal compliance agent analysis
            </p>
            <p className="mt-2 whitespace-pre-line text-sm leading-7 text-ink">{aiRun.output_text}</p>
          </article>
        )}

        {assessments.length > 0 && (
          <div className="mt-6 border-t border-ink/10 pt-4">
 <h3 className="font-mono text-[11px] text-brass-600">Saved assessments</h3>
            <ul className="mt-2.5 divide-y divide-ink/10">
              {assessments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <span className="font-medium text-ink">
                    {a.organization_name}, {a.sector}
                  </span>
 <span className="font-mono text-brass-600">
                    {a.score}/100, {a.risk_tier} risk, {new Date(a.created_at).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Compliance Checklist & Calendar */}
      <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-3">
          <div>
 <p className="font-mono text-[10px] text-brass-600">Obligations tracker</p>
            <h2 className="mt-0.5 font-display text-lg font-medium text-ink">Compliance checklist &amp; calendar</h2>
          </div>
          <button
            type="button"
            disabled={initializingStarter}
            onClick={() => void handleInitStarterChecklist()}
            className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper disabled:opacity-50"
          >
            {initializingStarter ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />}
            Initialize NDPA 2023 starter checklist
          </button>
        </div>

        <form onSubmit={handleAddChecklistItem} className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_10rem_11rem_auto]">
          <input
            required
            aria-label="Compliance task title"
            value={newItemTitle}
            onChange={(event) => setNewItemTitle(event.target.value)}
            placeholder="Add compliance task or filing obligation"
            className="min-h-9 rounded-md border border-ink/15 px-3 text-xs text-ink focus:border-brass focus:outline-none"
          />
          <select
            aria-label="Compliance task category"
            value={newItemCategory}
            onChange={(event) => setNewItemCategory(event.target.value)}
            className="min-h-9 rounded-md border border-ink/15 bg-white px-3 text-xs text-ink"
          >
            <option>Governance</option>
            <option>Transparency</option>
            <option>Security</option>
            <option>Vendors</option>
            <option>CAC / Corporate</option>
          </select>
          <input
            type="date"
            aria-label="Compliance task due date"
            value={newItemDueDate}
            onChange={(event) => setNewItemDueDate(event.target.value)}
            className="min-h-9 rounded-md border border-ink/15 px-3 text-xs text-ink"
          />
          <button
            type="submit"
            disabled={addingChecklistItem}
            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-md bg-ink px-3.5 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-50"
          >
            {addingChecklistItem ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />}
            {addingChecklistItem ? 'Adding...' : 'Add'}
          </button>
        </form>

        {loading ? (
          <p className="text-sm text-ink-400">Loading compliance items...</p>
        ) : checklist.length === 0 ? (
          <p className="text-sm text-ink-400">
            No checklist obligations yet. Click &ldquo;Initialize NDPA 2023 starter checklist&rdquo; or add a custom item.
          </p>
        ) : (
          <ul className="divide-y divide-ink/10">
            {checklist.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
 <span className="font-mono text-[10px] text-brass-600">
                      {item.framework}, {item.category}
                    </span>
                    {item.due_date && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-ink-400">
                        <CalendarClock size={12} /> Due {item.due_date}
                      </span>
                    )}
                  </div>
                  <p className={`mt-1 text-sm font-medium ${item.status === 'completed' ? 'text-ink-400 line-through' : 'text-ink'}`}>
                    {item.title}
                  </p>
                  {item.description && <p className="mt-0.5 text-xs text-ink-400">{item.description}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCycleStatus(item)}
 className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-mono text-[10px] ${
                      item.status === 'completed'
                        ? 'bg-ink text-white'
                        : item.status === 'in_progress'
                          ? 'bg-paper text-ink ring-1 ring-brass/40'
                          : 'border border-ink/15 bg-white text-ink-400'
                    }`}
                  >
                    {item.status === 'completed' ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                    {item.status.replace(/_/g, ' ')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteChecklistItem(item.id)}
                    aria-label={`Delete ${item.title}`}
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
  )
}
