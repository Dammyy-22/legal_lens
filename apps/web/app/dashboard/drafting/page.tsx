'use client'

import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Copy,
  Download,
  FilePenLine,
  FileText,
  LoaderCircle,
  Trash2,
} from 'lucide-react'
import {
  generateLegalDocument,
  type DraftDocumentResponse,
  type DraftType,
} from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'
import {
  DRAFT_REVIEW_OPTIONS,
  getDraftReviewBadge,
  INTAKE_HANDOFF_STORAGE_KEY,
  readDraftReviewStatus,
  type DraftReviewStatus,
  type IntakeHandoffPayload,
} from '@/lib/legal-triage'
import { createClient } from '@/lib/supabase/client'

type TemplateCategory = 'Correspondence' | 'Formal Letters' | 'Commercial Agreements' | 'Privacy & Policies'

type TemplateDefinition = {
  value: DraftType
  label: string
  category: TemplateCategory
  description: string
  requiredFields: { key: string; label: string; placeholder: string }[]
  clauseExplanations: string[]
}

const TEMPLATE_CATALOG: TemplateDefinition[] = [
  {
    value: 'information_request',
    label: 'Request information or records',
    category: 'Correspondence',
    description: 'A neutral request for details or copies of records.',
    requiredFields: [
      { key: 'recipient_name', label: 'Recipient name or organization', placeholder: 'e.g. Records Office, XYZ Services' },
      { key: 'records_requested', label: 'Specific records or details requested', placeholder: 'e.g. Account statements and service log' },
      { key: 'timeframe', label: 'Relevant dates or period covered', placeholder: 'e.g. January 2026 to June 2026' },
    ],
    clauseExplanations: [
      'Identification of Records: Specifies exact documents requested to reduce ambiguity.',
      'Response Channel: States how and where the recipient can send copies.',
    ],
  },
  {
    value: 'repair_request',
    label: 'Report a repair issue',
    category: 'Correspondence',
    description: 'A polite request to a landlord or manager to inspect or fix a reported defect.',
    requiredFields: [
      { key: 'recipient_name', label: 'Landlord or property manager', placeholder: 'e.g. Estate Facility Management' },
      { key: 'property_address', label: 'Property address / unit', placeholder: 'e.g. Flat 4B, Admiralty Way, Lekki' },
      { key: 'issue_description', label: 'Description of defect and when it started', placeholder: 'e.g. Roof leak in living room since 14 May' },
    ],
    clauseExplanations: [
      'Factual Defect Notice: Documents the issue and date reported for tenancy records.',
      'Inspection Scheduling: Requests reasonable inspection access without threats.',
    ],
  },
  {
    value: 'consumer_complaint',
    label: 'Write to a seller or service provider',
    category: 'Correspondence',
    description: 'Factual complaint requesting a repair, replacement, refund, or explanation.',
    requiredFields: [
      { key: 'recipient_name', label: 'Business or service provider name', placeholder: 'e.g. Acme Electronics Ltd' },
      { key: 'purchase_details', label: 'Order/receipt reference and purchase date', placeholder: 'e.g. Invoice #INV-2041, 10 April 2026' },
      { key: 'issue_description', label: 'Defect or service failure', placeholder: 'e.g. Unit failed to power on within 48 hours' },
      { key: 'requested_resolution', label: 'Proposed resolution', placeholder: 'e.g. Full refund or unit replacement within 7 business days' },
    ],
    clauseExplanations: [
      'Transaction Reference: Ties the complaint to a verifiable receipt or booking.',
      'Proposed Resolution: States the specific remedy sought clearly.',
    ],
  },
  {
    value: 'workplace_records',
    label: 'Request workplace records or clarification',
    category: 'Correspondence',
    description: 'Neutral request to an employer for employment records or written clarification.',
    requiredFields: [
      { key: 'recipient_name', label: 'Employer / HR contact', placeholder: 'e.g. Human Resources Department' },
      { key: 'records_requested', label: 'Records or clarification sought', placeholder: 'e.g. Signed employment contract, payslips Jan to May' },
    ],
    clauseExplanations: [
      'Record Request: Keeps workplace communication factual and documented.',
    ],
  },
  {
    value: 'meeting_follow_up',
    label: 'Summarize a conversation',
    category: 'Correspondence',
    description: 'Record discussion points and actions you want the recipient to confirm.',
    requiredFields: [
      { key: 'recipient_name', label: 'Recipient name', placeholder: 'e.g. Project Director' },
      { key: 'meeting_date', label: 'Date of meeting or call', placeholder: 'e.g. 12 June 2026' },
      { key: 'key_points', label: 'Key points discussed and next actions', placeholder: 'e.g. Agreed handover timeline by 30 June' },
    ],
    clauseExplanations: [
      'Confirmation Request: Invites written confirmation or correction of stated points.',
    ],
  },
  {
    value: 'demand_letter',
    label: 'Formal demand letter (preliminary)',
    category: 'Formal Letters',
    description: 'Calm, factual demand setting out unpaid sums or obligations and a response deadline.',
    requiredFields: [
      { key: 'sender_name', label: 'Sender full name / entity', placeholder: 'e.g. Chidi Okonkwo / Alpha Logistics' },
      { key: 'recipient_name', label: 'Recipient full name / entity', placeholder: 'e.g. Beta Retail Ltd' },
      { key: 'obligation_summary', label: 'Agreement, invoice, or transaction background', placeholder: 'e.g. Delivery services rendered under PO-108' },
      { key: 'amount_or_remedy', label: 'Exact sum owed or action requested', placeholder: 'e.g. NGN 1,250,000 outstanding balance' },
      { key: 'response_deadline', label: 'Requested response date', placeholder: 'e.g. Within 14 days of receipt' },
    ],
    clauseExplanations: [
      'Background & Obligation: Summarizes the factual basis from your inputs.',
      'Requested Action & Timeline: States what is requested without making unsupported legal threats.',
    ],
  },
  {
    value: 'complaint_letter',
    label: 'Formal regulatory or service complaint letter',
    category: 'Formal Letters',
    description: 'Chronological formal complaint for regulators, ombudsmen, or corporate escalation.',
    requiredFields: [
      { key: 'sender_name', label: 'Complainant name', placeholder: 'e.g. Amina Bello' },
      { key: 'recipient_name', label: 'Agency, institution, or company addressed', placeholder: 'e.g. Consumer Complaints Desk / FCCPC' },
      { key: 'incident_chronology', label: 'Chronology of events and prior steps', placeholder: 'e.g. Submitted ticket #882 on 2 May with no response' },
      { key: 'requested_resolution', label: 'Corrective action requested', placeholder: 'e.g. Reversal of unauthorized fee and written confirmation' },
    ],
    clauseExplanations: [
      'Chronology of Events: Organizes dates and prior correspondence for reviewers.',
      'Attachments List: Flags receipts or records to enclose before sending.',
    ],
  },
  {
    value: 'employment_agreement',
    label: 'Employment Agreement (Nigeria)',
    category: 'Commercial Agreements',
    description: 'Preliminary Nigerian employment agreement with placeholders for missing statutory terms.',
    requiredFields: [
      { key: 'employer_name', label: 'Employer legal name & address', placeholder: 'e.g. Horizon Tech Nigeria Ltd, Lagos' },
      { key: 'employee_name', label: 'Employee full name', placeholder: 'e.g. [Employee Name]' },
      { key: 'job_title', label: 'Role / job title & duties', placeholder: 'e.g. Operations Analyst' },
      { key: 'start_date', label: 'Commencement date', placeholder: 'e.g. 1 July 2026' },
      { key: 'salary_and_pay_cycle', label: 'Pay & schedule', placeholder: 'e.g. NGN 450,000 monthly on the 28th' },
      { key: 'notice_period', label: 'Termination notice period', placeholder: 'e.g. 1 month written notice (or salary in lieu)' },
    ],
    clauseExplanations: [
      'Scope & Written Particulars: Captures role, workplace, and start date.',
      'Remuneration & Deductions: States salary and statutory deduction placeholders.',
      'Termination & Notice: Sets mutual notice terms aligned with Nigerian practice.',
      'Confidentiality & IP: Protects proprietary records during and after employment.',
    ],
  },
  {
    value: 'tenancy_agreement',
    label: 'Residential / Commercial Tenancy Agreement',
    category: 'Commercial Agreements',
    description: 'Preliminary Nigerian tenancy agreement qualified for state-specific tenancy law.',
    requiredFields: [
      { key: 'landlord_name', label: 'Landlord name', placeholder: 'e.g. Alhaji Musa Enterprises' },
      { key: 'tenant_name', label: 'Tenant name', placeholder: 'e.g. Tolu Adeyemi' },
      { key: 'property_address', label: 'Premises address', placeholder: 'e.g. 14 Bode Thomas St, Surulere, Lagos' },
      { key: 'tenancy_term', label: 'Term / duration', placeholder: 'e.g. 1 year fixed commencing 1 August 2026' },
      { key: 'annual_rent', label: 'Rent amount & timing', placeholder: 'e.g. NGN 3,500,000 per annum payable in advance' },
      { key: 'state', label: 'Nigerian State / FCT', placeholder: 'e.g. Lagos State' },
    ],
    clauseExplanations: [
      'Premises & Term: Identifies the exact property, start date, and duration.',
      'Rent & Caution Deposit: Specifies rent, service charge, and deposit refund rules.',
      'Repair Covenants: Allocates structural vs. internal day-to-day maintenance.',
      'State Law Qualification: Tenancy and quit-notice rules vary by Nigerian state.',
    ],
  },
  {
    value: 'service_agreement',
    label: 'Service Agreement',
    category: 'Commercial Agreements',
    description: 'Preliminary client-provider service contract with deliverables, fees, and IP terms.',
    requiredFields: [
      { key: 'client_name', label: 'Client legal name', placeholder: 'e.g. Zenith Logistics Ltd' },
      { key: 'provider_name', label: 'Service provider legal name', placeholder: 'e.g. Craft Digital Studio' },
      { key: 'services_scope', label: 'Services & deliverables', placeholder: 'e.g. Software maintenance and SLA support' },
      { key: 'fees_and_schedule', label: 'Fee & invoicing schedule', placeholder: 'e.g. 50% upfront, 50% on acceptance' },
    ],
    clauseExplanations: [
      'Scope & Deliverables: Prevents scope creep by tying fees to defined outputs.',
      'Payment & Late Fee Placeholders: Sets clear invoice milestones.',
      'IP & Confidentiality: Clarifies deliverable ownership upon payment.',
    ],
  },
  {
    value: 'consultancy_agreement',
    label: 'Independent Consultancy Agreement',
    category: 'Commercial Agreements',
    description: 'Independent-contractor advisory agreement clarifying tax, deliverables, and non-employment.',
    requiredFields: [
      { key: 'client_name', label: 'Client organization', placeholder: 'e.g. Delta Energy Co.' },
      { key: 'consultant_name', label: 'Consultant name / firm', placeholder: 'e.g. Kemi Consulting Ltd' },
      { key: 'deliverables', label: 'Advisory scope & deliverables', placeholder: 'e.g. Financial compliance diagnostic report' },
      { key: 'fee_terms', label: 'Retainer or milestone fees', placeholder: 'e.g. NGN 800,000 monthly retainer' },
    ],
    clauseExplanations: [
      'Independent Contractor Status: Distinguishes consultancy from employment.',
      'Tax Responsibility: Notes each party handles its own applicable taxes.',
      'Work Product & Confidentiality: Protects client data and defines IP ownership.',
    ],
  },
  {
    value: 'nda',
    label: 'Non-Disclosure Agreement (NDA)',
    category: 'Commercial Agreements',
    description: 'Mutual or one-way Nigerian confidentiality contract for commercial discussions.',
    requiredFields: [
      { key: 'disclosing_party', label: 'Disclosing party (or Party A)', placeholder: 'e.g. Nova Fintech Ltd' },
      { key: 'receiving_party', label: 'Receiving party (or Party B)', placeholder: 'e.g. Apex Payments Partners' },
      { key: 'purpose', label: 'Permitted business purpose', placeholder: 'e.g. Evaluating API integration partnership' },
      { key: 'duration_years', label: 'Confidentiality duration', placeholder: 'e.g. 3 years from disclosure' },
    ],
    clauseExplanations: [
      'Standard Exclusions: Excludes public-domain, independent, and compelled disclosures.',
      'Purpose Limitation: Restricts use strictly to the stated evaluation.',
      'Return / Destruction: Requires returning or destroying confidential records.',
    ],
  },
  {
    value: 'mou',
    label: 'Memorandum of Understanding (MoU)',
    category: 'Commercial Agreements',
    description: 'Collaboration framework clearly separating non-binding goals from binding confidentiality/IP.',
    requiredFields: [
      { key: 'party_a', label: 'First party name', placeholder: 'e.g. Civic Innovation Hub' },
      { key: 'party_b', label: 'Second party name', placeholder: 'e.g. Lagos Tech Initiative' },
      { key: 'shared_objective', label: 'Collaboration scope', placeholder: 'e.g. Joint legal literacy clinic program' },
      { key: 'duration', label: 'Duration / review date', placeholder: 'e.g. 12 months with quarterly review' },
    ],
    clauseExplanations: [
      'Binding vs. Non-Binding Split: Separates collaborative goals from binding confidentiality & IP.',
      'Governance & Exit: Names contact persons and notice period.',
    ],
  },
  {
    value: 'privacy_policy',
    label: 'NDPA-Aligned Privacy Policy Draft',
    category: 'Privacy & Policies',
    description: 'Structured draft aligned with the Nigeria Data Protection Act (NDPA 2023).',
    requiredFields: [
      { key: 'organization_name', label: 'Organization legal name', placeholder: 'e.g. PayBridge Nigeria Ltd' },
      { key: 'contact_email', label: 'Privacy / DPO contact email', placeholder: 'e.g. privacy@company.ng' },
      { key: 'data_collected', label: 'Personal data categories collected', placeholder: 'e.g. Name, email, KYC ID references, usage logs' },
      { key: 'processing_purposes', label: 'Purposes & lawful bases', placeholder: 'e.g. Service delivery, statutory KYC, consent-based updates' },
    ],
    clauseExplanations: [
      'Controller Identity & DPO Contact: Shows how data subjects contact your privacy desk.',
      'Lawful Bases & Cross-Border Disclosure: Lists purposes, retention brackets, and transfer notices.',
      'Data Subject Rights: Summarizes NDPA access, correction, erasure, and NDPC complaint rights.',
    ],
  },
  {
    value: 'terms_and_conditions',
    label: 'Website / Platform Terms & Conditions',
    category: 'Privacy & Policies',
    description: 'Digital service Terms covering acceptable use, consumer disclosures, IP, and dispute resolution.',
    requiredFields: [
      { key: 'business_name', label: 'Business / platform name', placeholder: 'e.g. MarketSquare NG' },
      { key: 'service_description', label: 'Products or services offered', placeholder: 'e.g. Online B2B procurement marketplace' },
      { key: 'contact_email', label: 'Customer support email', placeholder: 'e.g. support@company.ng' },
    ],
    clauseExplanations: [
      'Acceptable Use & Accounts: Sets user account rules and prohibited conduct.',
      'Consumer & Refund Terms: Flags clear refund/cancellation disclosures.',
      'Governing Law: Includes Nigerian governing-law placeholder.',
    ],
  },
  {
    value: 'data_processing_agreement',
    label: 'Data Processing Agreement (DPA)',
    category: 'Privacy & Policies',
    description: 'Controller-Processor contract covering instructions, breach notice, sub-processors, and transfers.',
    requiredFields: [
      { key: 'controller_name', label: 'Data Controller name', placeholder: 'e.g. Anchor Health Ltd' },
      { key: 'processor_name', label: 'Data Processor / Vendor name', placeholder: 'e.g. CloudHost NG Ltd' },
      { key: 'processing_subject', label: 'Subject matter & duration', placeholder: 'e.g. Hosting patient portal data for 24 months' },
      { key: 'data_categories', label: 'Personal data & subjects', placeholder: 'e.g. Patient contact details and appointment logs' },
    ],
    clauseExplanations: [
      'Documented Instructions: Bars the processor from using data for its own purposes.',
      'Security & Breach Notice: Requires safeguards and rapid incident notification.',
      'Sub-Processor & Audit Controls: Requires prior authorization and deletion/return on exit.',
    ],
  },
]

const CATEGORIES: TemplateCategory[] = [
  'Correspondence',
  'Formal Letters',
  'Commercial Agreements',
  'Privacy & Policies',
]

type SavedGeneratedDoc = {
  id: string
  template_type: DraftType
  title: string
  inputs?: Record<string, unknown> | null
  content: string
  created_at: string
}

function DraftingPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const paramTemplate = searchParams.get('template') as DraftType | null
  const initialTemplate =
    paramTemplate && TEMPLATE_CATALOG.some((t) => t.value === paramTemplate)
      ? paramTemplate
      : 'information_request'

  const [draftType, setDraftType] = useState<DraftType>(initialTemplate)
  const [title, setTitle] = useState('')
  const [structuredInputs, setStructuredInputs] = useState<Record<string, string>>({})
  const [facts, setFacts] = useState('')
  const [saveToLibrary, setSaveToLibrary] = useState(true)
  const [providerConsent, setProviderConsent] = useState(false)

  const [result, setResult] = useState<DraftDocumentResponse | null>(null)
  const [activeReviewStatus, setActiveReviewStatus] = useState<DraftReviewStatus>('first_draft')
  const [updatingReview, setUpdatingReview] = useState(false)
  const [savedDrafts, setSavedDrafts] = useState<SavedGeneratedDoc[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')

  const activeTemplate = useMemo(
    () => TEMPLATE_CATALOG.find((t) => t.value === draftType) ?? TEMPLATE_CATALOG[0],
    [draftType],
  )

  const missingRequiredFields = useMemo(
    () => activeTemplate.requiredFields.filter((f) => !(structuredInputs[f.key] ?? '').trim()),
    [activeTemplate, structuredInputs],
  )

  const loadSavedDrafts = useCallback(async () => {
    const supabase = createClient()
    const { data, error: queryErr } = await supabase
      .from('generated_documents')
      .select('id, template_type, title, inputs, content, created_at')
      .order('created_at', { ascending: false })
      .limit(15)
    if (!queryErr && Array.isArray(data)) {
      setSavedDrafts(data as SavedGeneratedDoc[])
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      hasCurrentConsent(CONSENT_PURPOSES.drafting).then((current) => {
        if (active && current) setProviderConsent(true)
      })
      void loadSavedDrafts()
    })
    return () => {
      active = false
    }
  }, [loadSavedDrafts])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!providerConsent) {
      setError('Confirm AI processing consent before generating this document.')
      return
    }
    const hasSomeStructured = Object.values(structuredInputs).some((v) => v.trim().length > 0)
    if (!hasSomeStructured && facts.trim().length < 20) {
      setError('Fill in key template fields or enter at least 20 characters of factual context.')
      return
    }

    setLoading(true)
    setError('')
    setResult(null)
    setCopyStatus('')
    try {
      await ensureConsent(CONSENT_PURPOSES.drafting)
      const recipientGuess =
        structuredInputs.recipient_name ||
        structuredInputs.employer_name ||
        structuredInputs.landlord_name ||
        structuredInputs.client_name ||
        structuredInputs.receiving_party ||
        ''

      const res = await generateLegalDocument({
        draft_type: draftType,
        title: title.trim() || `${activeTemplate.label}`,
        recipient: recipientGuess,
        facts,
        structured_inputs: structuredInputs,
        save: saveToLibrary,
      })
      setResult(res)
      setActiveReviewStatus('first_draft')
      if (saveToLibrary) {
        void loadSavedDrafts()
      }
    } catch (draftError) {
      setError(draftError instanceof Error ? draftError.message : 'Unable to generate this document.')
    } finally {
      setLoading(false)
    }
  }

  async function handleReviewStatusChange(nextStatus: DraftReviewStatus) {
    setActiveReviewStatus(nextStatus)
    if (!result?.document_id) return
    setUpdatingReview(true)
    const existingInputs = savedDrafts.find((d) => d.id === result.document_id)?.inputs ?? {}
    const nextInputs = { ...(existingInputs || {}), _review_status: nextStatus }
    const supabase = createClient()
    const { error: updateErr } = await supabase
      .from('generated_documents')
      .update({ inputs: nextInputs, updated_at: new Date().toISOString() })
      .eq('id', result.document_id)
    setUpdatingReview(false)
    if (updateErr) {
      setError(updateErr.message)
      return
    }
    setSavedDrafts((prev) =>
      prev.map((d) => (d.id === result.document_id ? { ...d, inputs: nextInputs } : d)),
    )
  }

  function handleSendToLawyer() {
    if (!result) return
    const payload: IntakeHandoffPayload = {
      source: 'draft',
      title: result.title || activeTemplate.label,
      summary: `I have prepared a ${activeTemplate.label} draft (${result.title || activeTemplate.label}) and would like a Nigerian lawyer to review it before I finalize or sign.\n\nKey details:\n${result.draft.slice(0, 1200)}`,
    }
    try {
      sessionStorage.setItem(INTAKE_HANDOFF_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Ignore storage failures and navigate cleanly
    }
    router.push('/dashboard/lawyers?from=draft')
  }

  async function handleDeleteSaved(id: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase.from('generated_documents').delete().eq('id', id)
    if (delErr) {
      setError(delErr.message)
      return
    }
    setSavedDrafts((prev) => prev.filter((item) => item.id !== id))
  }

  async function copyDraft() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.draft)
      setCopyStatus('Copied to clipboard.')
    } catch {
      setCopyStatus('Could not copy automatically. Select the text to copy it.')
    }
  }

  function downloadDraft(ext: 'txt' | 'md') {
    if (!result) return
    const content =
      ext === 'md'
        ? `# ${result.title || activeTemplate.label}\n\n${result.draft}\n\n---\n${result.disclaimer}`
        : `${result.draft}\n\n${result.disclaimer}`
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${draftType}-draft.${ext}`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
          Document generator
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Start with a clean first draft in minutes.
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-400">
          Fill in the key details to prepare Nigerian letters, contracts, or policies with clear placeholders ready for review.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
        {/* Left Template Directory */}
        <aside className="min-w-0 space-y-4">
          <div className="rounded-lg border border-ink/10 bg-white">
            <div className="border-b border-ink/10 px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
                Templates (16)
              </p>
            </div>
            <div className="max-h-64 divide-y divide-ink/10 overflow-y-auto xl:max-h-[34rem]">
              {CATEGORIES.map((category) => (
                <div key={category} className="py-2">
                  <p className="px-4 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-brass-600">
                    {category}
                  </p>
                  {TEMPLATE_CATALOG.filter((t) => t.category === category).map((option) => {
                    const selected = draftType === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setDraftType(option.value)
                          setResult(null)
                        }}
                        className={`block w-full border-l-2 px-4 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'border-l-brass bg-paper/50 font-semibold text-ink'
                            : 'border-l-transparent text-ink-400 hover:bg-paper/30 hover:text-ink'
                        }`}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>

          <p className="rounded-md border border-ink/10 bg-white p-3.5 text-xs leading-5 text-ink-400">
            Generated drafts are preliminary working texts, not legal advice. Have a qualified Nigerian lawyer review binding agreements before signing.
          </p>
        </aside>

        {/* Right Structured Composer + Output + Saved Library */}
        <div className="min-w-0 space-y-6">
          {error && (
            <p role="alert" className="rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
              {error}
            </p>
          )}

          <form onSubmit={handleSubmit} className="space-y-5 rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                  {activeTemplate.category}
                </p>
                <h2 className="mt-0.5 font-display text-xl font-medium text-ink">{activeTemplate.label}</h2>
                <p className="mt-1 text-xs text-ink-400">{activeTemplate.description}</p>
              </div>
              <span className="text-xs">
                {missingRequiredFields.length === 0 ? (
                  <span className="inline-flex items-center gap-1 text-ink-600">
                    <CheckCircle2 size={13} /> All key fields entered
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-brass-600">
                    <AlertCircle size={13} /> {missingRequiredFields.length} blank field(s) will use placeholders
                  </span>
                )}
              </span>
            </div>

            <label className="block text-xs font-medium text-ink">
              Document title (optional)
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={180}
                placeholder={activeTemplate.label}
                className="mt-1 min-h-9 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeTemplate.requiredFields.map((field) => (
                <label key={field.key} className="block text-xs font-medium text-ink">
                  {field.label}
                  <input
                    value={structuredInputs[field.key] ?? ''}
                    onChange={(event) =>
                      setStructuredInputs((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
                    maxLength={300}
                    placeholder={field.placeholder}
                    className="mt-1 min-h-9 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                  />
                </label>
              ))}
            </div>

            <label className="block text-xs font-medium text-ink">
              Additional background &amp; instructions
              <textarea
                value={facts}
                onChange={(event) => setFacts(event.target.value)}
                rows={4}
                maxLength={4000}
                placeholder="Include specific dates, amounts, clauses, exceptions, or tone requirements"
                className="mt-1 w-full rounded-md border border-ink/15 p-3 text-sm font-normal leading-6 text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
              />
            </label>

            <div className="rounded-md border border-ink/10 bg-[#F8F7F4] p-3.5">
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                Clause structure notes
              </p>
              <ul className="space-y-1 text-xs leading-5 text-ink-400">
                {activeTemplate.clauseExplanations.map((note) => (
                  <li key={note}>• {note}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2.5 border-t border-ink/10 pt-4">
              <label className="flex items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={saveToLibrary}
                  onChange={(event) => setSaveToLibrary(event.target.checked)}
                  className="rounded border-ink/25 text-ink focus:ring-brass"
                />
                <Bookmark size={13} className="text-brass-600" />
                <span>Save generated document to Drafts Library</span>
              </label>

              <label className="flex items-start gap-2 text-xs leading-5 text-ink-400">
                <input
                  type="checkbox"
                  checked={providerConsent}
                  onChange={(event) => setProviderConsent(event.target.checked)}
                  className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
                />
                <span>
                  I agree that these details may be processed via zero-data-retention AI providers to draft this document (withdrawable in Settings).
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading || !providerConsent}
              className="inline-flex min-h-10 items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? <LoaderCircle size={15} className="animate-spin" /> : <FilePenLine size={15} />}
              {loading ? 'Generating draft...' : 'Create First Draft'}
            </button>
          </form>

          {result && (
            <section aria-labelledby="draft-output-heading" className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-3">
                <div>
                  <h2 id="draft-output-heading" className="font-display text-xl font-medium text-ink">
                    {result.title || 'Generated draft'}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${getDraftReviewBadge(activeReviewStatus).badgeClass}`}
                    >
                      {getDraftReviewBadge(activeReviewStatus).label}
                    </span>
                    {result.document_id && (
                      <select
                        aria-label="Draft review status"
                        value={activeReviewStatus}
                        disabled={updatingReview}
                        onChange={(event) => void handleReviewStatusChange(event.target.value as DraftReviewStatus)}
                        className="rounded border border-ink/15 bg-[#F8F7F4] px-2 py-0.5 text-[11px] text-ink focus:border-brass focus:outline-none"
                      >
                        {DRAFT_REVIEW_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSendToLawyer}
                    className="inline-flex items-center gap-1.5 rounded-md border border-brass/40 bg-paper px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper/70"
                  >
                    Send to Lawyer Directory <ArrowRight size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyDraft()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                  >
                    <Copy size={13} /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadDraft('txt')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                  >
                    <Download size={13} /> .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadDraft('md')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                  >
                    <Download size={13} /> .md
                  </button>
                </div>
              </div>

              {copyStatus && <p role="status" className="mb-3 text-xs text-ink-400">{copyStatus}</p>}

              {result.missing_fields && result.missing_fields.length > 0 && (
                <div className="mb-4 rounded-md border border-brass/30 bg-paper/50 p-3 text-xs text-ink">
                  <strong>Verify placeholders before sending or signing:</strong>{' '}
                  {result.missing_fields.map((f) => f.label).join(', ')}.
                </div>
              )}

              <div className="whitespace-pre-line break-words rounded-md border border-ink/10 bg-[#F8F7F4] p-4 text-sm leading-7 text-ink sm:p-5">
                {result.draft}
              </div>

              <p className="mt-4 text-xs leading-5 text-ink-400">{result.disclaimer}</p>
            </section>
          )}

          {/* Saved Drafts */}
          <section className="rounded-lg border border-ink/10 bg-white">
            <div className="flex items-center gap-2 border-b border-ink/10 px-5 py-3.5">
              <FileText size={15} className="text-brass-600" />
              <h2 className="font-display text-base font-medium text-ink">Saved drafts library</h2>
            </div>
            {savedDrafts.length === 0 ? (
              <p className="px-5 py-5 text-sm text-ink-400">
                No saved drafts yet. Enable &ldquo;Save generated document&rdquo; to keep drafts here.
              </p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {savedDrafts.map((item) => {
                  const status = readDraftReviewStatus(item.inputs)
                  const badge = getDraftReviewBadge(status)
                  return (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-ink">{item.title}</p>
                        <span className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${badge.badgeClass}`}>
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] uppercase text-ink-400">
                        {item.template_type.replace(/_/g, ' ')}, {new Date(item.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftType(item.template_type)
                          setActiveReviewStatus(status)
                          setResult({
                            draft: item.content,
                            draft_type: item.template_type,
                            title: item.title,
                            provider: 'OpenRouter',
                            saved: true,
                            document_id: item.id,
                            disclaimer: 'This is a first draft. Check every placeholder and have a qualified Nigerian lawyer review it.',
                          })
                        }}
                        className="rounded border border-ink/15 bg-white px-2.5 py-1 font-medium text-ink hover:bg-paper"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved(item.id)}
                        aria-label={`Delete draft ${item.title}`}
                        className="rounded p-1 text-ink-400 hover:text-seal"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

export default function DraftingPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-6 py-12 text-sm text-ink-400">
          Loading Document Generator...
        </div>
      }
    >
      <DraftingPageContent />
    </Suspense>
  )
}
