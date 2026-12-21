'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowUpRight,
  CalendarPlus,
  Check,
  Clipboard,
  LoaderCircle,
  Search,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  INTAKE_HANDOFF_STORAGE_KEY,
  type IntakeHandoffPayload,
} from '@/lib/legal-triage'

const NBA_DIRECTORY_URL = 'https://www.nigerianbar.org.ng/find-a-lawyer'
const NBA_LICENSE_URL = 'https://digital-license.nigerianbar.online/license/verify/'
const NBA_CONTACT_URL = 'https://www.nigerianbar.org.ng/contact'

const STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT (Abuja)', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
]

const PRACTICE_AREAS = [
  {
    id: 'criminal',
    label: 'Criminal law / arrest',
    detail: 'Arrest, police matters, bail, criminal charges',
    checklist: ['Arrest or charge documents, if available', 'Dates, station or court, and next hearing date', 'A short timeline and a safe way to contact you'],
    questions: ['Do you regularly handle criminal defence in this state?', 'What should I do before the next police or court date?', 'What are your fees and what do they cover?'],
  },
  {
    id: 'employment',
    label: 'Employment / labour',
    detail: 'Unpaid wages, dismissal, workplace disputes',
    checklist: ['Employment contract and staff handbook', 'Payslips, termination letter and relevant messages', 'Dates of the events and any internal complaint'],
    questions: ['Have you handled cases before the National Industrial Court?', 'Is there a deadline I need to act before?', 'Can you explain the fee stages in writing?'],
  },
  {
    id: 'property',
    label: 'Property / tenancy',
    detail: 'Land, tenancy, notices, deposits, eviction',
    checklist: ['Tenancy or sale agreement and receipts', 'All notices, letters and messages', 'Property location, dates and any court papers'],
    questions: ['Which state law and court rules apply to this property?', 'What does this notice require me to do, and by when?', 'What costs could arise beyond your professional fee?'],
  },
  {
    id: 'family',
    label: 'Family / child / gender-based violence',
    detail: 'Family matters, child welfare, violence and protection',
    checklist: ['A brief timeline and any existing court orders', 'Relevant identity, relationship or child documents', 'For immediate danger, prioritize safety and contact local emergency support'],
    questions: ['Do you handle this kind of family or protection matter?', 'How will you keep my information confidential?', 'Are there urgent protection or court steps to consider?'],
  },
  {
    id: 'consumer',
    label: 'Consumer / business',
    detail: 'Faulty products, refunds, contracts, business disputes',
    checklist: ['Receipts, contracts, order details and warranty', 'Written complaint and replies from the seller/provider', 'The remedy you requested and any response deadline'],
    questions: ['Is this best handled through negotiation, the regulator or court?', 'What evidence should I preserve?', 'Can you explain the likely cost before I proceed?'],
  },
  {
    id: 'other',
    label: 'Other legal matter',
    detail: 'A different issue or not sure which area applies',
    checklist: ['A one-page timeline of what happened', 'Relevant notices, agreements or official letters', 'Your next deadline or court date'],
    questions: ['Is this within your area of practice?', 'If not, can you refer me to a suitable practitioner?', 'What is the next deadline and first step?'],
  },
]

type Resource = {
  title: string
  detail: string
  url: string
  label: string
}

const AREA_RESOURCES: Record<string, Resource[]> = {
  employment: [
    {
      title: 'National Industrial Court of Nigeria',
      detail: 'Official court information for employment, labour, and industrial-relations disputes.',
      url: 'https://www.nicn.gov.ng/',
      label: 'Official court',
    },
  ],
  consumer: [
    {
      title: 'FCCPC consumer complaint portal',
      detail: 'Official channel for Nigerian consumer protection complaints.',
      url: 'https://complaints.fccpc.gov.ng/',
      label: 'Official regulator',
    },
    {
      title: 'Federal Competition and Consumer Protection Act',
      detail: 'FCCPA resource library maintained by the Commission.',
      url: 'https://fccpc.gov.ng/resources-library/fccpa/',
      label: 'Official legislation',
    },
  ],
  family: [
    {
      title: 'FIDA Nigeria state branches',
      detail: 'Women lawyers organization offering legal-aid and pro-bono referrals where eligible.',
      url: 'https://fida.org.ng/branch-activities/',
      label: 'Legal-aid referral',
    },
    {
      title: 'FIDA Nigeria contact details',
      detail: 'National contact point directing enquiries to state branches.',
      url: 'https://fida.org.ng/contacts/',
      label: 'Organization contact',
    },
  ],
}

interface LegalProfessionalRow {
  id: string
  full_name: string
  firm_name: string | null
  practice_areas: string[]
  state: string
  city: string | null
  nba_enrolment_ref: string | null
  bio: string | null
  consultation_modes: string[]
}

interface ConsultationRequestRow {
  id: string
  professional_id: string
  preferred_date: string
  preferred_mode: 'video' | 'phone' | 'in_person'
  summary: string
  status: string
  created_at: string
}

export default function LawyersPage() {
  const [state, setState] = useState('')
  const [areaId, setAreaId] = useState('criminal')
  const [lawyerSearch, setLawyerSearch] = useState('')
  const [lawyerSearchCopied, setLawyerSearchCopied] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [lawyerSearchCopyError, setLawyerSearchCopyError] = useState('')

  const [directorySearch, setDirectorySearch] = useState('')
  const [directoryState, setDirectoryState] = useState('')
  const [directoryArea, setDirectoryArea] = useState('')
  const [professionals, setProfessionals] = useState<LegalProfessionalRow[]>([])
  const [requests, setRequests] = useState<ConsultationRequestRow[]>([])
  const [loadingDirectory, setLoadingDirectory] = useState(true)

  const [bookingProf, setBookingProf] = useState<LegalProfessionalRow | null>(null)
  const [preferredDate, setPreferredDate] = useState('')
  const [preferredMode, setPreferredMode] = useState<'video' | 'phone' | 'in_person'>('video')
  const [bookingSummary, setBookingSummary] = useState('')
  const [handoffBanner, setHandoffBanner] = useState<IntakeHandoffPayload | null>(null)
  const [handoffMatterId, setHandoffMatterId] = useState<string | null>(null)
  const [bookingSubmitting, setBookingSubmitting] = useState(false)
  const [directoryError, setDirectoryError] = useState('')
  const [directoryNotice, setDirectoryNotice] = useState('')

  const loadDirectoryAndRequests = useCallback(async () => {
    setLoadingDirectory(true)
    const supabase = createClient()
    const [profRes, reqRes] = await Promise.allSettled([
      supabase
        .from('legal_professionals')
        .select('id, full_name, firm_name, practice_areas, state, city, nba_enrolment_ref, bio, consultation_modes')
        .eq('verified', true)
        .eq('active', true)
        .order('full_name', { ascending: true })
        .limit(50),
      supabase
        .from('consultation_requests')
        .select('id, professional_id, preferred_date, preferred_mode, summary, status, created_at')
        .order('created_at', { ascending: false })
        .limit(20),
    ])

    if (profRes.status === 'fulfilled' && !profRes.value.error && Array.isArray(profRes.value.data)) {
      setProfessionals(profRes.value.data as LegalProfessionalRow[])
    }
    if (reqRes.status === 'fulfilled' && !reqRes.value.error && Array.isArray(reqRes.value.data)) {
      setRequests(reqRes.value.data as ConsultationRequestRow[])
    }
    setLoadingDirectory(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      void loadDirectoryAndRequests()
      try {
        const raw = sessionStorage.getItem(INTAKE_HANDOFF_STORAGE_KEY)
        if (!raw) return
        const parsed = JSON.parse(raw) as IntakeHandoffPayload
        sessionStorage.removeItem(INTAKE_HANDOFF_STORAGE_KEY)
        if (parsed && typeof parsed.summary === 'string' && parsed.summary.trim()) {
          setHandoffBanner(parsed)
          setBookingSummary(parsed.summary.slice(0, 2000))
          if (parsed.state) {
            setState(parsed.state)
            setDirectoryState(parsed.state)
          }
          if (parsed.area && PRACTICE_AREAS.some((p) => p.id === parsed.area)) {
            setAreaId(parsed.area)
          }
          if (parsed.matterId) {
            setHandoffMatterId(parsed.matterId)
          }
        }
      } catch {
        // Ignore malformed handoff payload
      }
    })
    return () => {
      active = false
    }
  }, [loadDirectoryAndRequests])

  const filteredProfessionals = useMemo(() => {
    const q = directorySearch.trim().toLowerCase()
    return professionals.filter((p) => {
      if (directoryState && p.state !== directoryState) return false
      if (directoryArea && !p.practice_areas.some((a) => a.toLowerCase().includes(directoryArea.toLowerCase()))) {
        return false
      }
      if (!q) return true
      return (
        p.full_name.toLowerCase().includes(q) ||
        (p.firm_name ?? '').toLowerCase().includes(q) ||
        p.practice_areas.some((a) => a.toLowerCase().includes(q))
      )
    })
  }, [directoryArea, directorySearch, directoryState, professionals])

  async function handleBookConsultation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bookingProf) return
    if (bookingSummary.trim().length < 10) {
      setDirectoryError('Please write at least 10 characters describing your legal question.')
      return
    }
    setBookingSubmitting(true)
    setDirectoryError('')
    setDirectoryNotice('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')
      const { error: insertErr } = await supabase.from('consultation_requests').insert({
        requester_id: user.id,
        professional_id: bookingProf.id,
        matter_id: handoffMatterId || null,
        preferred_date: preferredDate,
        preferred_mode: preferredMode,
        summary: bookingSummary.trim(),
      })
      if (insertErr) throw insertErr
      setBookingProf(null)
      setPreferredDate('')
      setBookingSummary('')
      setDirectoryNotice('Consultation request recorded. Only verified practitioners can view requests addressed to them.')
      await loadDirectoryAndRequests()
    } catch (err) {
      setDirectoryError(err instanceof Error ? err.message : 'Unable to submit consultation request.')
    } finally {
      setBookingSubmitting(false)
    }
  }

  async function handleCancelRequest(id: string) {
    const supabase = createClient()
    const { error: updErr } = await supabase
      .from('consultation_requests')
      .update({ status: 'cancelled' })
      .eq('id', id)
    if (updErr) {
      setDirectoryError(updErr.message)
      return
    }
    setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'cancelled' } : r)))
  }

  const area = useMemo(
    () => PRACTICE_AREAS.find((item) => item.id === areaId) ?? PRACTICE_AREAS[0],
    [areaId],
  )
  const resources = AREA_RESOURCES[area.id] ?? []
  const referralMessage = [
    'Hello, I am looking for a referral to a Nigerian lawyer.',
    `State/FCT: ${state || '[state or FCT]'}`,
    `Matter: ${area.label}`,
    'Please let me know how to find an NBA member who handles this area and how I can verify their current right to practise.',
    ...(handoffBanner?.summary ? ['', 'Summary:', handoffBanner.summary.slice(0, 800)] : []),
  ].join('\n')

  async function copyReferralMessage() {
    setCopyError('')
    try {
      await navigator.clipboard.writeText(referralMessage)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
      setCopyError('Clipboard access was blocked. Select and copy the referral message above manually.')
    }
  }

  async function copyLawyerSearch() {
    const term = lawyerSearch.trim()
    if (!term) return
    setLawyerSearchCopyError('')
    try {
      await navigator.clipboard.writeText(term)
      setLawyerSearchCopied(true)
      window.setTimeout(() => setLawyerSearchCopied(false), 2500)
    } catch {
      setLawyerSearchCopied(false)
      setLawyerSearchCopyError('Clipboard access was blocked. Select and copy the search term manually.')
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-7 px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="border-b border-ink/10 pb-5">
 <p className="font-mono text-[11px] text-brass-600">
          Lawyer directory
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Find and verify a qualified Nigerian lawyer.
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-400">
          Check verified practitioners, search the official NBA directory, and confirm a digital licence before sharing private files or paying fees.
        </p>
      </header>

      {/* Onboarded Verified Directory */}
      {handoffBanner && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-brass/40 bg-paper/70 p-4 text-xs leading-5 text-ink">
          <div>
            <p className="font-semibold">
              {handoffBanner.source === 'draft'
                ? 'Draft summary loaded for lawyer review'
                : 'Case Intake brief loaded'}
            </p>
            <p className="mt-0.5 text-ink-400">
              Your summary for &ldquo;{handoffBanner.title}&rdquo; is pre-filled in consultation requests and the referral message below so you do not need to repeat it.
            </p>
          </div>
          <button
            type="button"
            aria-label="Dismiss loaded brief notice"
            onClick={() => setHandoffBanner(null)}
            className="rounded p-1 text-ink-400 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
        <div className="mb-4 border-b border-ink/10 pb-3">
 <p className="font-mono text-[10px] text-brass-600">
            Onboarded directory
          </p>
          <h2 className="mt-0.5 font-display text-lg font-medium text-ink">Verified Nigerian practitioners</h2>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-2.5 md:grid-cols-3">
          <label className="relative">
            <span className="sr-only">Search practitioner directory</span>
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              value={directorySearch}
              onChange={(event) => setDirectorySearch(event.target.value)}
              placeholder="Name, firm, or specialty"
              className="min-h-9 w-full rounded-md border border-ink/15 pl-8 pr-3 text-xs text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
            />
          </label>
          <select
            aria-label="Filter practitioners by state or FCT"
            value={directoryState}
            onChange={(event) => setDirectoryState(event.target.value)}
            className="min-h-9 rounded-md border border-ink/15 bg-white px-3 text-xs text-ink"
          >
            <option value="">All states / FCT</option>
            {STATES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Filter practitioners by practice area"
            value={directoryArea}
            onChange={(event) => setDirectoryArea(event.target.value)}
            className="min-h-9 rounded-md border border-ink/15 bg-white px-3 text-xs text-ink"
          >
            <option value="">All practice areas</option>
            {PRACTICE_AREAS.map((p) => (
              <option key={p.id} value={p.label}>{p.label}</option>
            ))}
          </select>
        </div>

        {directoryError && <p role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3 text-xs text-seal">{directoryError}</p>}
        {directoryNotice && <p role="status" className="mb-4 rounded-md border border-ink/15 bg-paper/50 p-3 text-xs text-ink">{directoryNotice}</p>}

        {loadingDirectory ? (
          <p className="text-sm text-ink-400">Loading verified practitioners...</p>
        ) : filteredProfessionals.length === 0 ? (
          <div className="rounded-md border border-ink/10 bg-[#F8F7F4] p-4 text-xs leading-5 text-ink-400">
            <p className="font-medium text-ink">No verified practitioners are onboarded in this deployment yet.</p>
            <p className="mt-1">
              Use the official NBA Member Directory &amp; Digital Practice Licence verifier below to locate and verify a practitioner independently.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredProfessionals.map((prof) => (
              <li key={prof.id} className="flex flex-col justify-between rounded-md border border-ink/10 bg-[#F8F7F4] p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-medium text-ink">{prof.full_name}</span>
 <span className="rounded bg-ink px-2 py-0.5 font-mono text-[9px] text-brass-400">
                      Verified
                    </span>
                  </div>
                  {prof.firm_name && <p className="text-xs font-medium text-ink-400">{prof.firm_name}</p>}
                  <p className="mt-1 font-mono text-[11px] text-brass-600">
                    {prof.city ? `${prof.city}, ` : ''}{prof.state}
                    {prof.nba_enrolment_ref ? `, NBA Ref: ${prof.nba_enrolment_ref}` : ''}
                  </p>
                  {prof.bio && <p className="mt-2 text-xs leading-5 text-ink-400">{prof.bio}</p>}
                  {prof.practice_areas.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {prof.practice_areas.map((pa) => (
                        <span key={pa} className="rounded border border-ink/10 bg-white px-2 py-0.5 text-[10px] text-ink-400">
                          {pa}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setBookingProf(prof)}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-white hover:bg-ink-600"
                >
                  <CalendarPlus size={13} /> Request consultation
                </button>
              </li>
            ))}
          </ul>
        )}

        {bookingProf && (
          <form onSubmit={handleBookConsultation} className="mt-5 space-y-3 rounded-md border border-ink/15 bg-[#F8F7F4] p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-base font-medium text-ink">
                Request consultation with {bookingProf.full_name}
              </p>
              <button type="button" onClick={() => setBookingProf(null)} className="text-xs text-ink-400 hover:text-ink">
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-ink">
                Preferred date
                <input
                  type="date"
                  required
                  value={preferredDate}
                  onChange={(event) => setPreferredDate(event.target.value)}
                  className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-white px-3 text-xs text-ink"
                />
              </label>
              <label className="text-xs font-medium text-ink">
                Mode
                <select
                  value={preferredMode}
                  onChange={(event) => setPreferredMode(event.target.value as 'video' | 'phone' | 'in_person')}
                  className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-white px-3 text-xs text-ink"
                >
                  <option value="video">Video call</option>
                  <option value="phone">Phone consultation</option>
                  <option value="in_person">In-person meeting</option>
                </select>
              </label>
            </div>
            <label className="block text-xs font-medium text-ink">
              Brief summary (10 to 2,000 characters)
              <textarea
                required
                rows={3}
                maxLength={2000}
                value={bookingSummary}
                onChange={(event) => setBookingSummary(event.target.value)}
                placeholder="Summarize the legal area and key dates without attaching sensitive bank credentials"
                className="mt-1 w-full rounded-md border border-ink/15 bg-white p-3 text-xs text-ink"
              />
            </label>
            <button
              type="submit"
              disabled={bookingSubmitting}
              className="inline-flex items-center gap-2 rounded-md bg-ink px-3.5 py-1.5 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
            >
              {bookingSubmitting ? <LoaderCircle size={13} className="animate-spin" /> : <CalendarPlus size={13} />}
              Submit consultation request
            </button>
          </form>
        )}

        {requests.length > 0 && (
          <div className="mt-5 border-t border-ink/10 pt-4">
 <h3 className="font-mono text-[11px] text-brass-600">Your consultation requests</h3>
            <ul className="mt-2 divide-y divide-ink/10">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <p className="font-medium text-ink">
 {r.preferred_date}, {r.preferred_mode}, <span className="">{r.status}</span>
                    </p>
                    <p className="line-clamp-1 text-ink-400">{r.summary}</p>
                  </div>
                  {r.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void handleCancelRequest(r.id)}
                      className="rounded border border-ink/15 bg-white px-2.5 py-1 text-xs text-seal hover:bg-seal/5"
                    >
                      Cancel
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* NBA Member Search & Licence Check */}
      <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
        <h2 className="font-display text-lg font-medium text-ink">Official NBA directory &amp; licence check</h2>
        <p className="mt-1 text-xs text-ink-400">
          The Nigerian Bar Association directory searches by full name or enrolment number.
        </p>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            id="lawyer-search"
            aria-label="Lawyer name or enrolment number to search in NBA directory"
            value={lawyerSearch}
            onChange={(event) => setLawyerSearch(event.target.value)}
            placeholder="Name or enrolment number to copy"
            autoComplete="off"
            maxLength={160}
            className="min-w-0 flex-1 rounded-md border border-ink/15 px-3 py-2 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void copyLawyerSearch()}
            disabled={!lawyerSearch.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-ink/15 px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper disabled:opacity-40"
          >
            {lawyerSearchCopied ? <Check size={14} /> : <Clipboard size={14} />}
            {lawyerSearchCopied ? 'Copied' : 'Copy'}
          </button>
          <a
            href={NBA_DIRECTORY_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-ink-600"
          >
            Open NBA directory <ArrowUpRight size={14} />
          </a>
        </div>
        {lawyerSearchCopyError && <p role="alert" className="mt-2 text-xs text-seal">{lawyerSearchCopyError}</p>}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <a
            href={NBA_LICENSE_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-start gap-3 rounded-md border border-brass/30 bg-paper/45 p-3.5 transition-colors hover:border-brass"
          >
            <ShieldCheck size={17} className="mt-0.5 shrink-0 text-brass-600" />
            <span>
              <span className="block text-xs font-semibold text-ink">Verify digital practice licence</span>
              <span className="mt-0.5 block text-xs text-ink-400">
                Check the practitioner&apos;s serial number or QR licence code on NBA&apos;s verification portal.
              </span>
            </span>
          </a>
          <div className="rounded-md border border-ink/10 p-3.5">
            <h3 className="text-xs font-semibold text-ink">Before retaining counsel</h3>
            <p className="mt-0.5 text-xs leading-5 text-ink-400">
              Confirm licence identity matches the person speaking with you and obtain written fee terms and engagement scope.
            </p>
          </div>
        </div>
      </section>

      {/* Referral Template & Consultation Checklist */}
      <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
        <h2 className="font-display text-lg font-medium text-ink">Prepare referral request &amp; checklist</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-ink">
            State or FCT
            <select
              value={state}
              onChange={(event) => setState(event.target.value)}
              className="mt-1 block w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-xs text-ink"
            >
              <option value="">Select location</option>
              {STATES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block text-xs font-medium text-ink">
            Practice area
            <select
              value={areaId}
              onChange={(event) => setAreaId(event.target.value)}
              className="mt-1 block w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-xs text-ink"
            >
              {PRACTICE_AREAS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>

        <textarea
          readOnly
          aria-label="Prepared referral message template"
          rows={4}
          value={referralMessage}
          className="mt-3 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-3.5 py-2.5 text-xs leading-6 text-ink-400"
        />
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void copyReferralMessage()}
            className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
          >
            {copied ? <Check size={13} /> : <Clipboard size={13} />}
            {copied ? 'Copied' : 'Copy referral message'}
          </button>
          <a
            href={NBA_CONTACT_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-brass-600 underline underline-offset-2"
          >
            Contact the NBA <ArrowUpRight size={13} />
          </a>
        </div>
        {copyError && <p role="alert" className="mt-2 text-xs text-seal">{copyError}</p>}

        <div className="mt-6 grid grid-cols-1 gap-5 border-t border-ink/10 pt-5 md:grid-cols-2">
          <div>
 <h3 className="mb-2 text-xs font-semibold text-brass-600">Bring or prepare</h3>
            <ul className="space-y-1.5 text-xs text-ink-400">
              {area.checklist.map((item) => (
                <li key={item} className="flex gap-2">
                  <Check size={14} className="mt-0.5 shrink-0 text-brass-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
 <h3 className="mb-2 text-xs font-semibold text-brass-600">Questions to ask</h3>
            <ul className="list-inside list-disc space-y-1.5 text-xs text-ink-400">
              {area.questions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {resources.length > 0 && (
        <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
          <h2 className="font-display text-lg font-medium text-ink">Relevant official channels</h2>
          <div className="mt-3 divide-y divide-ink/10">
            {resources.map((resource) => (
              <a
                key={resource.title}
                href={resource.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-start justify-between gap-4 py-3 hover:text-ink"
              >
                <span>
                  <span className="block text-sm font-medium text-ink">{resource.title}</span>
                  <span className="mt-0.5 block text-xs text-ink-400">{resource.detail}</span>
                </span>
                <ArrowUpRight size={15} className="shrink-0 text-brass-600" />
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-lg border border-seal/20 bg-white p-5">
        <div className="flex items-start gap-3">
          <TriangleAlert size={18} className="mt-0.5 shrink-0 text-seal" />
          <div>
            <h2 className="text-sm font-semibold text-ink">Protect yourself from referral and payment scams</h2>
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-5 text-ink-400">
              <li>Verify the lawyer&apos;s identity and current NBA digital practice licence independently.</li>
              <li>Confirm engagement terms and fees in writing and request receipts for every payment.</li>
              <li>Never send account passwords, OTP codes, or original documents to unverified contacts.</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  )
}
