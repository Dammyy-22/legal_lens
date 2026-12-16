'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  Clipboard,
  ClipboardList,
  Download,
  FileText,
  LoaderCircle,
  MessageCircleQuestion,
  UserRoundSearch,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  INTAKE_HANDOFF_STORAGE_KEY,
  type IntakeHandoffPayload,
} from '@/lib/legal-triage'

const STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT (Abuja)', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
]

type IntakeAreaId =
  | 'property'
  | 'employment'
  | 'criminal'
  | 'consumer'
  | 'data_protection'
  | 'corporate'
  | 'family'
  | 'other'

interface IntakeAreaConfig {
  id: IntakeAreaId
  label: string
  matterPracticeArea: string
  lawyerAreaId: string
  stages: string[]
  recommendedEvidence: string[]
  questionsForLawyer: string[]
}

const INTAKE_AREAS: IntakeAreaConfig[] = [
  {
    id: 'property',
    label: 'Tenancy & Property',
    matterPracticeArea: 'Tenancy / Property',
    lawyerAreaId: 'property',
    stages: [
      'Quit notice received',
      '7-day notice of owner intention received',
      'Court summons or hearing date set',
      'Rent deposit, repair, or agreement dispute',
      'Property purchase or title verification',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Tenancy or property sale agreement',
      'Rent and deposit payment receipts',
      'Copies of quit notices or formal letters',
      'Messages or emails with landlord or agent',
      'Court summons or hearing notice',
    ],
    questionsForLawyer: [
      'Which state tenancy law and court rules apply to this property?',
      'Does the notice I received meet the required statutory notice period?',
      'What exact deadline applies before the next court or response step?',
    ],
  },
  {
    id: 'employment',
    label: 'Employment & Labour',
    matterPracticeArea: 'Employment / Labour',
    lawyerAreaId: 'employment',
    stages: [
      'Unpaid salary, bonus, or benefits',
      'Termination or dismissal notice',
      'Disciplinary query or suspension',
      'Reviewing an employment contract before signing',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Offer letter or signed employment contract',
      'Payslips, bank alerts, or commission records',
      'Termination letter, query, or suspension email',
      'Company handbook or HR policy messages',
    ],
    questionsForLawyer: [
      'Does this fall within the National Industrial Court of Nigeria?',
      'Are there notice pay, terminal benefits, or contract rules that apply?',
      'Is there any short deadline before filing or responding?',
    ],
  },
  {
    id: 'criminal',
    label: 'Police, Arrest & Criminal Matters',
    matterPracticeArea: 'Criminal / Rights',
    lawyerAreaId: 'criminal',
    stages: [
      'Police invitation or questioning requested',
      'Stop, search, or device demand',
      'Someone is currently detained or seeking bail',
      'Court charge or ongoing criminal trial',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Police invitation letter or station details',
      'Exact dates, names, and location of stop or arrest',
      'Charge sheet, bail bond, or court hearing notice',
      'Witness names and safe contact details',
    ],
    questionsForLawyer: [
      'What are the immediate bail or representation options at this stage?',
      'What should be said or kept silent before the next police or court date?',
      'What are your fees for police station attendance or bail representation?',
    ],
  },
  {
    id: 'consumer',
    label: 'Consumer, Bank & Contract Disputes',
    matterPracticeArea: 'Contract / Commercial',
    lawyerAreaId: 'consumer',
    stages: [
      'No written complaint sent yet',
      'Complaint sent with no resolution',
      'Bank transfer failure or unauthorized debit',
      'Contract breach or unpaid invoice',
      'Regulatory complaint (FCCPC / CBN) or small claims',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Written contract, invoice, or order confirmation',
      'Payment receipts or bank transaction references',
      'Complaint emails, chats, and support ticket numbers',
      'Photos or proof of defective goods or missed deliverables',
    ],
    questionsForLawyer: [
      'Is a formal demand letter, regulator complaint, or small-claims filing best here?',
      'What limitation period or complaint window applies?',
      'What evidence carries the most weight before the FCCPC or court?',
    ],
  },
  {
    id: 'data_protection',
    label: 'Data Protection & Digital Rights',
    matterPracticeArea: 'Regulatory / Compliance',
    lawyerAreaId: 'consumer',
    stages: [
      'Data breach, unauthorized sharing, or loan-app harassment',
      'Access or deletion request ignored',
      'Preparing NDPA 2023 compliance or NDPC filing',
      'Online impersonation or cyber-fraud report',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Screenshots with visible URLs, dates, and sender details',
      'Organization privacy policy or consent screens',
      'Copy of written data subject request or complaint',
      'Transaction or loan reference records',
    ],
    questionsForLawyer: [
      'Should this be reported to the Nigeria Data Protection Commission (NDPC) or NPF Cybercrime Centre?',
      'How do Section 37 privacy protections and NDPA 2023 apply here?',
      'How should digital screenshots and records be preserved for proof?',
    ],
  },
  {
    id: 'corporate',
    label: 'Business, CAC & Agreements',
    matterPracticeArea: 'Corporate / Business',
    lawyerAreaId: 'consumer',
    stages: [
      'Reviewing a contract, NDA, or partnership MOU before signing',
      'Co-founder, vendor, or shareholder dispute',
      'CAC registration or corporate governance obligation',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Draft or signed contract, NDA, or MOU',
      'CAC incorporation documents or shareholding records',
      'Relevant board notes, invoices, or emails',
    ],
    questionsForLawyer: [
      'Which clauses create unfair liability, IP loss, or lock-in risk?',
      'Are the governing law and dispute resolution clauses practical in Nigeria?',
      'What changes should be requested before signing?',
    ],
  },
  {
    id: 'family',
    label: 'Family, Custody & Protection',
    matterPracticeArea: 'Family',
    lawyerAreaId: 'family',
    stages: [
      'Seeking urgent safety or protection order',
      'Custody, maintenance, or family property question',
      'Marriage, divorce, or probate document question',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Existing court orders or marriage/birth certificates',
      'Timeline of key incidents and dates',
      'Medical, police, or support reports if relevant',
    ],
    questionsForLawyer: [
      'How will confidentiality and immediate safety steps be handled?',
      'Which court in this state handles this family or protection issue?',
      'What emergency relief or court steps are available now?',
    ],
  },
  {
    id: 'other',
    label: 'Other Nigerian Legal Issue',
    matterPracticeArea: 'General',
    lawyerAreaId: 'other',
    stages: [
      'Just looking to understand my rights and options',
      'Received an official letter or notice',
      'Active dispute or upcoming court date',
      'Not sure yet',
    ],
    recommendedEvidence: [
      'Any contracts, receipts, or official letters received',
      'Timeline of dates and events',
      'Messages or emails relating to the issue',
    ],
    questionsForLawyer: [
      'Which area of Nigerian law and which court applies to this issue?',
      'What immediate deadline should I avoid missing?',
      'What are the next steps and written fee terms?',
    ],
  },
]

const EVIDENCE_CHECKBOXES = [
  'Signed contract or agreement',
  'Receipts, invoices, or bank alerts',
  'Formal notice or official letter',
  'Messages, WhatsApp chats, or emails',
  'Witness names or statements',
  'Court summons, charge sheet, or police paper',
  'Photos, screenshots, or inspection notes',
]

function mapParamToArea(raw: string | null): IntakeAreaId {
  const val = (raw ?? '').toLowerCase()
  if (val === 'tenancy' || val === 'property') return 'property'
  if (val === 'workplace' || val === 'employment') return 'employment'
  if (val === 'police-stop' || val === 'arrest' || val === 'criminal') return 'criminal'
  if (val === 'consumer') return 'consumer'
  if (val === 'data-protection' || val === 'digital-rights') return 'data_protection'
  if (val === 'family') return 'family'
  if (val === 'corporate' || val === 'business') return 'corporate'
  if (val === 'civil-procedure' || val === 'complaint-procedures') return 'other'
  return 'property'
}

function IntakePageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialArea = mapParamToArea(searchParams.get('area'))

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)
  const [areaId, setAreaId] = useState<IntakeAreaId>(initialArea)
  const [stateName, setStateName] = useState('Lagos')
  const [urgentSafety, setUrgentSafety] = useState(false)
  const [stage, setStage] = useState('')
  const [incidentDate, setIncidentDate] = useState('')
  const [deadlineDate, setDeadlineDate] = useState('')
  const [matterTitle, setMatterTitle] = useState('')
  const [otherParty, setOtherParty] = useState('')
  const [factsSummary, setFactsSummary] = useState('')
  const [selectedEvidence, setSelectedEvidence] = useState<string[]>([])
  const [selectedDocId, setSelectedDocId] = useState('')
  const [readyDocs, setReadyDocs] = useState<Array<{ id: string; original_filename: string }>>([])

  const [savingMatter, setSavingMatter] = useState(false)
  const [createdMatterId, setCreatedMatterId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)

  const activeArea = useMemo(
    () => INTAKE_AREAS.find((a) => a.id === areaId) ?? INTAKE_AREAS[0],
    [areaId],
  )

  const selectedStage = stage && activeArea.stages.includes(stage) ? stage : activeArea.stages[0]

  const loadReadyDocs = useCallback(async () => {
    const supabase = createClient()
    const { data } = await supabase
      .from('user_documents')
      .select('id, original_filename')
      .eq('processing_status', 'ready')
      .order('created_at', { ascending: false })
      .limit(20)
    if (Array.isArray(data)) {
      setReadyDocs(data as Array<{ id: string; original_filename: string }>)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadReadyDocs()
    })
    return () => {
      active = false
    }
  }, [loadReadyDocs])

  const effectiveTitle = useMemo(() => {
    const cleaned = matterTitle.trim()
    if (cleaned) return cleaned
    return `${stateName} ${activeArea.label} Matter`.slice(0, 120)
  }, [activeArea.label, matterTitle, stateName])

  const linkedDocName = useMemo(
    () => readyDocs.find((d) => d.id === selectedDocId)?.original_filename ?? null,
    [readyDocs, selectedDocId],
  )

  const missingEvidence = useMemo(
    () =>
      activeArea.recommendedEvidence.filter(
        (rec) => !selectedEvidence.some((chosen) => chosen.toLowerCase().includes(rec.split(' ')[0].toLowerCase())),
      ),
    [activeArea.recommendedEvidence, selectedEvidence],
  )

  const compiledBrief = useMemo(() => {
    const lines = [
      `CASE INTAKE BRIEF: ${effectiveTitle}`,
      `Legal Area: ${activeArea.label}`,
      `Jurisdiction / State: ${stateName}, Nigeria`,
      `Current Stage: ${selectedStage}`,
      `Urgency: ${urgentSafety ? 'Urgent safety or immediate deadline flagged' : 'Standard review'}`,
      `Other Party / Counterparty: ${otherParty.trim() || 'Not specified'}`,
      `Incident Start Date: ${incidentDate || 'Not specified'}`,
      `Next Deadline or Court Date: ${deadlineDate || 'Not specified'}`,
      '',
      'Summary of Facts:',
      factsSummary.trim() || 'No detailed factual summary entered yet.',
      '',
      'Records Currently Available:',
      selectedEvidence.length > 0 ? selectedEvidence.map((item) => `- ${item}`).join('\n') : '- None selected yet',
      ...(linkedDocName ? [`- Linked uploaded document: ${linkedDocName}`] : []),
      '',
      'Recommended Records to Gather:',
      ...(missingEvidence.length > 0
        ? missingEvidence.map((item) => `- ${item}`)
        : ['- Core records appear noted; bring originals if available.']),
      '',
      'Key Questions for a Qualified Nigerian Lawyer:',
      ...activeArea.questionsForLawyer.map((q) => `- ${q}`),
    ]
    return lines.join('\n')
  }, [
    activeArea.label,
    activeArea.questionsForLawyer,
    deadlineDate,
    effectiveTitle,
    factsSummary,
    incidentDate,
    linkedDocName,
    missingEvidence,
    otherParty,
    selectedEvidence,
    selectedStage,
    stateName,
    urgentSafety,
  ])

  function toggleEvidence(label: string) {
    setSelectedEvidence((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label],
    )
  }

  async function handleSaveAsMatter() {
    setSavingMatter(true)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser()
      if (userErr) throw userErr
      if (!user) throw new Error('Your session has expired. Sign in and try again.')

      const { data: created, error: matterErr } = await supabase
        .from('legal_matters')
        .insert({
          owner_id: user.id,
          title: effectiveTitle,
          practice_area: activeArea.matterPracticeArea,
          jurisdiction: stateName === 'FCT (Abuja)' ? 'Nigeria (FCT Abuja)' : `Nigeria (${stateName} State)`,
        })
        .select('id')
        .single()
      if (matterErr) throw matterErr

      const matterId = created.id as string

      const { error: noteErr } = await supabase.from('legal_matter_notes').insert({
        matter_id: matterId,
        owner_id: user.id,
        title: `Case Intake Brief (${selectedStage})`,
        content: compiledBrief.slice(0, 8000),
      })
      if (noteErr) throw noteErr

      const timelineRows: Array<{
        matter_id: string
        owner_id: string
        event_date: string
        title: string
        description: string | null
        event_type: string
      }> = []
      if (incidentDate) {
        timelineRows.push({
          matter_id: matterId,
          owner_id: user.id,
          event_date: incidentDate,
          title: `Issue began: ${selectedStage}`.slice(0, 180),
          description: otherParty.trim() ? `Other party: ${otherParty.trim()}` : null,
          event_type: 'milestone',
        })
      }
      if (deadlineDate) {
        timelineRows.push({
          matter_id: matterId,
          owner_id: user.id,
          event_date: deadlineDate,
          title: 'Key deadline or court date',
          description: `Confirm exact steps with a qualified Nigerian lawyer (${stateName}).`,
          event_type: 'deadline',
        })
      }
      if (timelineRows.length > 0) {
        const { error: timelineErr } = await supabase.from('legal_matter_timeline').insert(timelineRows)
        if (timelineErr) throw timelineErr
      }

      const taskRows: Array<{
        owner_id: string
        matter_id: string
        title: string
        due_date: string | null
      }> = [
        {
          owner_id: user.id,
          matter_id: matterId,
          title: `Review intake brief and verify ${stateName} requirements with a lawyer`.slice(0, 160),
          due_date: deadlineDate || null,
        },
        ...missingEvidence.slice(0, 2).map((item) => ({
          owner_id: user.id,
          matter_id: matterId,
          title: `Gather record: ${item}`.slice(0, 160),
          due_date: null,
        })),
      ]
      const { error: taskErr } = await supabase.from('legal_matter_tasks').insert(taskRows)
      if (taskErr) throw taskErr

      if (selectedDocId) {
        const { error: docErr } = await supabase.from('legal_matter_documents').insert({
          matter_id: matterId,
          document_id: selectedDocId,
          owner_id: user.id,
          role: 'evidence',
          notes: 'Attached during Case Intake',
        })
        if (docErr) throw docErr
      }

      setCreatedMatterId(matterId)
      setNotice('Saved to Matters & Cases with your intake note, timeline, and starter tasks.')
    } catch (saveErr) {
      setError(saveErr instanceof Error ? saveErr.message : 'Could not save this intake to Matters.')
    } finally {
      setSavingMatter(false)
    }
  }

  function handleSendToLawyers() {
    const summaryText = [
      `${effectiveTitle} (${stateName}, ${activeArea.label})`,
      `Stage: ${selectedStage}`,
      otherParty.trim() ? `Other party: ${otherParty.trim()}` : '',
      deadlineDate ? `Next deadline/date: ${deadlineDate}` : '',
      factsSummary.trim() ? `Facts: ${factsSummary.trim()}` : '',
      selectedEvidence.length > 0 ? `Available records: ${selectedEvidence.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 1950)

    const payload: IntakeHandoffPayload = {
      source: 'intake',
      title: effectiveTitle,
      area: activeArea.lawyerAreaId,
      state: stateName,
      summary: summaryText,
      matterId: createdMatterId,
    }
    try {
      sessionStorage.setItem(INTAKE_HANDOFF_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Ignore storage error and proceed
    }
    router.push('/dashboard/lawyers?from=intake')
  }

  function handleAskAssistant() {
    const prompt = [
      `I am in ${stateName}, Nigeria handling a ${activeArea.label} issue at the "${selectedStage}" stage.`,
      factsSummary.trim() ? `Key context: ${factsSummary.trim().slice(0, 320)}` : '',
      'Which Nigerian laws apply and what practical steps should I check?',
    ]
      .filter(Boolean)
      .join(' ')
    router.push(`/dashboard/ask?prompt=${encodeURIComponent(prompt)}`)
  }

  async function handleCopyBrief() {
    try {
      await navigator.clipboard.writeText(compiledBrief)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('Clipboard access was blocked. Select and copy the brief text below manually.')
    }
  }

  function handleDownloadBrief(ext: 'txt' | 'md') {
    const content = ext === 'md' ? `# ${effectiveTitle}\n\n${compiledBrief}` : compiledBrief
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `legallens-intake-${Date.now()}.${ext}`
    link.click()
    URL.revokeObjectURL(url)
  }

  const stepsMeta: Array<{ id: 1 | 2 | 3 | 4; label: string }> = [
    { id: 1, label: '1. Issue & state' },
    { id: 2, label: '2. Stage & dates' },
    { id: 3, label: '3. Facts & records' },
    { id: 4, label: '4. Brief & handoff' },
  ]

  return (
    <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
          Case intake
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Organize your case once before speaking with a lawyer.
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">
          Answer a few guided questions to build a clear intake brief you can save as a matter or send directly to a verified practitioner.
        </p>
      </header>

      {/* Stepper Bar */}
      <nav aria-label="Intake steps" className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stepsMeta.map((item) => {
          const active = step === item.id
          const done = step > item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setStep(item.id)}
              className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                active
                  ? 'border-ink bg-ink font-medium text-white'
                  : done
                    ? 'border-brass/40 bg-paper/60 font-medium text-ink hover:bg-paper'
                    : 'border-ink/10 bg-white text-ink-400 hover:border-ink/25 hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          )
        })}
      </nav>

      {urgentSafety && (
        <div role="alert" className="mb-6 flex items-start gap-3 rounded-lg border border-seal/30 bg-seal/5 p-4 text-xs leading-5 text-seal">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Urgent situation flagged</p>
            <p className="mt-0.5">
              If anyone is in immediate physical danger or currently detained, prioritize safety now. Contact emergency services (Nigeria Police Force: 112), the nearest hospital, or DSVRT / state emergency helplines, and reach out to a lawyer right away.
            </p>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mb-5 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {error}
        </p>
      )}
      {notice && (
        <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-ink/15 bg-white p-3.5 text-sm text-ink">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-brass-600" />
            {notice}
          </span>
          <Link href="/dashboard/matters" className="text-xs font-medium text-brass-600 hover:underline">
            Open Matters &amp; Cases
          </Link>
        </div>
      )}

      <div className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-lg font-medium text-ink">What kind of legal issue are you dealing with?</h2>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {INTAKE_AREAS.map((area) => {
                  const selected = area.id === areaId
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => {
                        setAreaId(area.id)
                        setStage(area.stages[0])
                      }}
                      className={`rounded-md border p-3.5 text-left text-sm transition-colors ${
                        selected
                          ? 'border-ink bg-ink text-white'
                          : 'border-ink/10 bg-[#F8F7F4] text-ink hover:border-brass/60'
                      }`}
                    >
                      <span className="font-medium">{area.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-ink">
                Which Nigerian state or FCT applies?
                <select
                  value={stateName}
                  onChange={(event) => setStateName(event.target.value)}
                  className="mt-1.5 min-h-10 w-full rounded-md border border-ink/15 bg-white px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
                >
                  {STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-end">
                <label className="flex w-full items-start gap-2.5 rounded-md border border-ink/10 bg-[#F8F7F4] p-3 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={urgentSafety}
                    onChange={(event) => setUrgentSafety(event.target.checked)}
                    className="mt-0.5 rounded border-ink/25 text-seal focus:ring-seal"
                  />
                  <span>
                    Someone is in immediate danger, under arrest right now, or facing a deadline within 48 hours
                  </span>
                </label>
              </div>
            </div>

            <div className="flex justify-end border-t border-ink/10 pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-600"
              >
                Continue to Stage &amp; Dates <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-lg font-medium text-ink">Where are things right now?</h2>
              <p className="mt-1 text-xs text-ink-400">
                Choosing the current stage helps highlight the right Nigerian rules, deadlines, and records.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2">
                {activeArea.stages.map((st) => {
                  const selected = st === selectedStage
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStage(st)}
                      className={`rounded-md border px-4 py-2.5 text-left text-sm transition-colors ${
                        selected
                          ? 'border-ink bg-ink text-white'
                          : 'border-ink/10 bg-[#F8F7F4] text-ink hover:border-brass/60'
                      }`}
                    >
                      {st}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-ink">
                When did this issue start? (optional)
                <input
                  type="date"
                  value={incidentDate}
                  onChange={(event) => setIncidentDate(event.target.value)}
                  className="mt-1.5 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
                />
              </label>
              <label className="block text-xs font-medium text-ink">
                Next notice deadline or court date (optional)
                <input
                  type="date"
                  value={deadlineDate}
                  onChange={(event) => setDeadlineDate(event.target.value)}
                  className="mt-1.5 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
                />
              </label>
            </div>

            <div className="flex items-center justify-between border-t border-ink/10 pt-4">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper"
              >
                <ArrowLeft size={14} /> Back
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-600"
              >
                Continue to Facts &amp; Records <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-lg font-medium text-ink">Add key facts and records</h2>
              <p className="mt-1 text-xs text-ink-400">
                Keep sensitive bank credentials out of general notes. You can link an uploaded file below.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-ink">
                Short case or matter title
                <input
                  value={matterTitle}
                  onChange={(event) => setMatterTitle(event.target.value)}
                  maxLength={120}
                  placeholder={`${stateName} ${activeArea.label} Matter`}
                  className="mt-1 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                />
              </label>
              <label className="block text-xs font-medium text-ink">
                Other party or organization involved
                <input
                  value={otherParty}
                  onChange={(event) => setOtherParty(event.target.value)}
                  maxLength={140}
                  placeholder="For example: Landlord, Employer, Bank, or Seller"
                  className="mt-1 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-ink">
              What happened? (plain timeline of events)
              <textarea
                rows={4}
                maxLength={4000}
                value={factsSummary}
                onChange={(event) => setFactsSummary(event.target.value)}
                placeholder="Write what happened, amounts involved if any, notices received, and what outcome you are seeking"
                className="mt-1 w-full rounded-md border border-ink/15 p-3 text-sm font-normal leading-6 text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
              />
            </label>

            <div>
              <p className="mb-2 text-xs font-medium text-ink">Which records do you already have?</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {EVIDENCE_CHECKBOXES.map((item) => (
                  <label
                    key={item}
                    className="flex items-center gap-2 rounded-md border border-ink/10 bg-[#F8F7F4] px-3 py-2 text-xs text-ink"
                  >
                    <input
                      type="checkbox"
                      checked={selectedEvidence.includes(item)}
                      onChange={() => toggleEvidence(item)}
                      className="rounded border-ink/25 text-ink focus:ring-brass"
                    />
                    <span>{item}</span>
                  </label>
                ))}
              </div>
            </div>

            {readyDocs.length > 0 && (
              <label className="block text-xs font-medium text-ink">
                Link an already-uploaded file from Document Workspace (optional)
                <select
                  value={selectedDocId}
                  onChange={(event) => setSelectedDocId(event.target.value)}
                  className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-white px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
                >
                  <option value="">None selected</option>
                  {readyDocs.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.original_filename}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center justify-between border-t border-ink/10 pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper"
              >
                <ArrowLeft size={14} /> Back
              </button>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-600"
              >
                Generate Case Brief <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                  Ready for review
                </p>
                <h2 className="mt-0.5 font-display text-lg font-medium text-ink">{effectiveTitle}</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyBrief()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                >
                  {copied ? <Check size={13} /> : <Clipboard size={13} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadBrief('txt')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                >
                  <Download size={13} /> .txt
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadBrief('md')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                >
                  <Download size={13} /> .md
                </button>
              </div>
            </div>

            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-ink/10 bg-[#F8F7F4] p-4 font-sans text-xs leading-6 text-ink">
              {compiledBrief}
            </pre>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <button
                type="button"
                disabled={savingMatter || Boolean(createdMatterId)}
                onClick={() => void handleSaveAsMatter()}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-ink px-4 py-2.5 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-50"
              >
                {savingMatter ? <LoaderCircle size={14} className="animate-spin" /> : <BriefcaseBusiness size={14} />}
                {createdMatterId ? 'Saved as Matter' : 'Save as Private Matter'}
              </button>
              <button
                type="button"
                onClick={handleSendToLawyers}
                className="inline-flex items-center justify-center gap-2 rounded-md border border-brass bg-paper px-4 py-2.5 text-xs font-medium text-ink hover:bg-paper/70"
              >
                <UserRoundSearch size={14} /> Send Brief to Lawyer Directory
              </button>
              <button
                type="button"
                onClick={handleAskAssistant}
                className="inline-flex items-center justify-center gap-2 rounded-md border border-ink/15 bg-white px-4 py-2.5 text-xs font-medium text-ink hover:bg-paper"
              >
                <MessageCircleQuestion size={14} /> Ask AI Assistant
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-ink/10 pt-4 text-xs text-ink-400">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 font-medium text-ink hover:bg-paper"
              >
                <ArrowLeft size={14} /> Edit details
              </button>
              <span className="inline-flex items-center gap-1.5">
                <FileText size={13} className="text-brass-600" />
                Saved privately under your account
              </span>
            </div>
          </div>
        )}
      </div>

      <p className="mt-6 flex items-center gap-2 text-xs text-ink-400">
        <ClipboardList size={14} className="shrink-0 text-brass-600" />
        This intake organizer helps you structure your facts clearly. Have a qualified Nigerian lawyer confirm deadlines and legal strategy.
      </p>
    </div>
  )
}

export default function IntakePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-6 py-12 text-sm text-ink-400">
          Loading Case Intake...
        </div>
      }
    >
      <IntakePageContent />
    </Suspense>
  )
}
