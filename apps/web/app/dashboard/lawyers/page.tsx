'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarPlus,
  Check,
  Clipboard,
  HeartHandshake,
  LoaderCircle,
  MapPin,
  Search,
  ShieldCheck,
  TriangleAlert,
  UserRoundSearch,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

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
      detail: 'Official court information. The court handles employment, labour and industrial-relations matters within its jurisdiction; it is not a lawyer directory.',
      url: 'https://www.nicn.gov.ng/',
      label: 'Official court',
    },
  ],
  consumer: [
    {
      title: 'FCCPC consumer complaint portal',
      detail: 'Official channel for consumer complaints. A regulator complaint may not replace legal advice or court action where those are needed.',
      url: 'https://complaints.fccpc.gov.ng/',
      label: 'Official regulator',
    },
    {
      title: 'Federal Competition and Consumer Protection Act',
      detail: 'FCCPA resource page maintained by the Federal Competition and Consumer Protection Commission.',
      url: 'https://fccpc.gov.ng/resources-library/fccpa/',
      label: 'Official legislation resource',
    },
  ],
  family: [
    {
      title: 'FIDA Nigeria state branches',
      detail: 'FIDA is a women-lawyers’ organization with state branches and legal-aid/pro-bono programmes. Contact a branch to ask whether it can assist; eligibility and availability vary.',
      url: 'https://fida.org.ng/branch-activities/',
      label: 'Legal-aid referral',
    },
    {
      title: 'FIDA Nigeria contact details',
      detail: 'The organization publishes its national contact information and can direct enquiries to a state branch.',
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
      if (active) void loadDirectoryAndRequests()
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
    <div className="max-w-5xl mx-auto px-6 py-10 md:py-14 animate-ink-in">
      <p className="font-mono text-xs uppercase tracking-widest text-brass-600 mb-2">
        Find a lawyer
      </p>
      <h1 className="font-display text-4xl text-ink mb-3 sm:text-5xl">Find a lawyer</h1>
      <p className="text-ink-400 leading-relaxed mb-8 max-w-3xl">
        Browse verified practitioners onboarded inside LegalLens (when available), search the Nigerian Bar
        Association&apos;s official directory, and verify every lawyer&apos;s current digital practice licence before
        sharing private files or paying fees.
      </p>

      {/* In-App Verified Legal Professional Directory */}
      <section className="rounded-2xl border border-ink-100 bg-white p-6 md:p-8 mb-8">
        <div className="mb-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-brass-600">
            Onboarded directory
          </p>
          <h2 className="font-display text-2xl text-ink">Verified Nigerian practitioners</h2>
          <p className="mt-1 text-sm text-ink-400">
            Only admin-verified, active practitioners appear in this directory; unverified or synthetic profiles are never displayed.
          </p>
        </div>

        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <label className="relative">
            <span className="sr-only">Search practitioner directory</span>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-300" />
            <input
              value={directorySearch}
              onChange={(event) => setDirectorySearch(event.target.value)}
              placeholder="Name, firm, or specialty…"
              className="min-h-10 w-full rounded-lg border border-ink-100 pl-9 pr-3 text-xs text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
            />
          </label>
          <select
            value={directoryState}
            onChange={(event) => setDirectoryState(event.target.value)}
            className="min-h-10 rounded-lg border border-ink-100 bg-white px-3 text-xs text-ink"
          >
            <option value="">All States / FCT</option>
            {STATES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            value={directoryArea}
            onChange={(event) => setDirectoryArea(event.target.value)}
            className="min-h-10 rounded-lg border border-ink-100 bg-white px-3 text-xs text-ink"
          >
            <option value="">All Practice Areas</option>
            {PRACTICE_AREAS.map((p) => (
              <option key={p.id} value={p.label}>{p.label}</option>
            ))}
          </select>
        </div>

        {directoryError && <p role="alert" className="mb-4 rounded-lg border border-seal/25 bg-seal/5 p-3 text-xs text-seal">{directoryError}</p>}
        {directoryNotice && <p role="status" className="mb-4 rounded-lg border border-brass/30 bg-brass/5 p-3 text-xs text-ink">{directoryNotice}</p>}

        {loadingDirectory ? (
          <p className="text-sm text-ink-400">Loading verified practitioners…</p>
        ) : filteredProfessionals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-ink-100 bg-paper/40 p-6 text-sm text-ink-400">
            <p className="font-medium text-ink">No verified practitioners are onboarded in this deployment yet.</p>
            <p className="mt-1 text-xs leading-5">
              Use the official NBA Member Directory &amp; Digital Practice Licence verifier below to locate and verify a qualified practitioner independently.
            </p>
          </div>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {filteredProfessionals.map((prof) => (
              <li key={prof.id} className="flex flex-col justify-between rounded-xl border border-ink-100 bg-paper/40 p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-lg font-medium text-ink">{prof.full_name}</span>
                    <span className="rounded-full bg-ink px-2 py-0.5 font-mono text-[9px] uppercase text-brass-400">
                      Verified
                    </span>
                  </div>
                  {prof.firm_name && <p className="text-xs font-medium text-ink-400">{prof.firm_name}</p>}
                  <p className="mt-1 font-mono text-[11px] text-brass-600">
                    {prof.city ? `${prof.city}, ` : ''}{prof.state}
                    {prof.nba_enrolment_ref ? ` · NBA Ref: ${prof.nba_enrolment_ref}` : ''}
                  </p>
                  {prof.bio && <p className="mt-2 text-xs leading-5 text-ink-400">{prof.bio}</p>}
                  {prof.practice_areas.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {prof.practice_areas.map((pa) => (
                        <span key={pa} className="rounded bg-white px-2 py-0.5 text-[10px] text-ink-400 ring-1 ring-ink-100">
                          {pa}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setBookingProf(prof)}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-ink px-3.5 py-2 text-xs font-medium text-white hover:bg-ink-600"
                >
                  <CalendarPlus size={14} /> Request consultation
                </button>
              </li>
            ))}
          </ul>
        )}

        {bookingProf && (
          <form onSubmit={handleBookConsultation} className="mt-6 space-y-3 rounded-xl border border-brass/35 bg-paper/60 p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-lg font-medium text-ink">
                Request consultation with {bookingProf.full_name}
              </p>
              <button type="button" onClick={() => setBookingProf(null)} className="text-xs text-ink-400 hover:text-ink">
                Cancel
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-ink-400">
                Preferred date
                <input
                  type="date"
                  required
                  value={preferredDate}
                  onChange={(event) => setPreferredDate(event.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-ink-100 bg-white px-3 text-xs text-ink"
                />
              </label>
              <label className="text-xs font-medium text-ink-400">
                Mode
                <select
                  value={preferredMode}
                  onChange={(event) => setPreferredMode(event.target.value as 'video' | 'phone' | 'in_person')}
                  className="mt-1 min-h-10 w-full rounded-lg border border-ink-100 bg-white px-3 text-xs text-ink"
                >
                  <option value="video">Video call</option>
                  <option value="phone">Phone consultation</option>
                  <option value="in_person">In-person meeting</option>
                </select>
              </label>
            </div>
            <label className="block text-xs font-medium text-ink-400">
              Brief summary (10–2000 chars)
              <textarea
                required
                rows={3}
                maxLength={2000}
                value={bookingSummary}
                onChange={(event) => setBookingSummary(event.target.value)}
                placeholder="Summarize the legal area and key dates without attaching sensitive bank credentials…"
                className="mt-1 w-full rounded-lg border border-ink-100 bg-white p-3 text-xs text-ink"
              />
            </label>
            <button
              type="submit"
              disabled={bookingSubmitting}
              className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
            >
              {bookingSubmitting ? <LoaderCircle size={13} className="animate-spin" /> : <CalendarPlus size={13} />}
              Submit consultation request
            </button>
          </form>
        )}

        {requests.length > 0 && (
          <div className="mt-6 border-t border-ink-100 pt-4">
            <h3 className="font-mono text-xs uppercase tracking-widest text-brass-600">Your consultation requests</h3>
            <ul className="mt-2.5 space-y-2">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink-100 bg-paper/40 px-3.5 py-2.5 text-xs">
                  <div>
                    <p className="font-medium text-ink">
                      {r.preferred_date} · {r.preferred_mode} · <span className="uppercase">{r.status}</span>
                    </p>
                    <p className="line-clamp-1 text-ink-400">{r.summary}</p>
                  </div>
                  {r.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void handleCancelRequest(r.id)}
                      className="rounded border border-ink-100 bg-white px-2.5 py-1 text-xs text-seal hover:bg-seal/5"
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

      <section className="rounded-2xl border border-ink-100 bg-white p-6 md:p-8 mb-8">
        <div className="flex items-start gap-3 mb-6">
          <span className="w-11 h-11 shrink-0 rounded-lg bg-brass/10 flex items-center justify-center text-brass-600">
            <UserRoundSearch size={22} />
          </span>
          <div>
            <h2 className="font-display text-2xl text-ink">Search an NBA member</h2>
            <p className="mt-1 text-sm text-ink-400 leading-relaxed">
              The official NBA directory searches by a lawyer&apos;s full name or
              enrolment number. It does not search by state or practice area.
            </p>
          </div>
        </div>

        <label htmlFor="lawyer-search" className="block text-sm font-medium text-ink mb-2">
          Lawyer&apos;s full name or enrolment number (optional)
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="lawyer-search"
            value={lawyerSearch}
            onChange={(event) => setLawyerSearch(event.target.value)}
            placeholder="Enter a name or enrolment number to copy into the NBA directory"
            autoComplete="off"
            maxLength={160}
            className="min-w-0 flex-1 px-4 py-3 border border-ink-100 rounded-lg bg-white text-ink text-sm placeholder:text-ink-400 focus:border-brass focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void copyLawyerSearch()}
            disabled={!lawyerSearch.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-ink-100 px-4 py-3 text-sm font-medium text-ink hover:bg-paper disabled:opacity-40 transition-colors"
          >
            {lawyerSearchCopied ? <Check size={16} /> : <Clipboard size={16} />}
            {lawyerSearchCopied ? 'Copied' : 'Copy search term'}
          </button>
          <a
            href={NBA_DIRECTORY_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-medium text-paper hover:bg-ink-600 transition-colors"
          >
            Open official NBA directory <ArrowUpRight size={16} />
          </a>
        </div>
        <p className="mt-2 text-xs text-ink-400">
          The NBA site opens separately. Copy the name or enrolment number above and
          enter it in the directory&apos;s search field.
        </p>
        {lawyerSearchCopyError && <p role="alert" className="mt-2 text-xs text-seal">{lawyerSearchCopyError}</p>}

        <div className="mt-6 grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
          <a
            href={NBA_LICENSE_URL}
            target="_blank"
            rel="noreferrer"
            className="group flex items-start gap-3 rounded-lg border border-brass/30 bg-brass/5 p-4 hover:border-brass transition-colors"
          >
            <ShieldCheck size={20} className="shrink-0 text-brass-600" />
            <span>
              <span className="block text-sm font-semibold text-ink">Verify the practice licence</span>
              <span className="block mt-1 text-xs text-ink-400 leading-relaxed">
                Use the serial number printed on the NBA digital practice licence or
                its QR verification code.
              </span>
              <span className="inline-flex items-center gap-1 mt-2 text-xs text-brass-600">
                Open NBA verification portal <ArrowUpRight size={13} />
              </span>
            </span>
          </a>
          <div className="rounded-lg border border-ink-100 p-4">
            <h3 className="text-sm font-semibold text-ink">Before you retain anyone</h3>
            <p className="mt-1 text-xs text-ink-400 leading-relaxed">
              Match the name on the licence to the person you are speaking with. Ask
              for a written engagement letter, scope, fee breakdown and receipts.
              A directory result alone is not a recommendation or proof of current
              licence status.
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-ink-100 bg-white p-6 md:p-8 mb-8">
        <div className="flex items-start gap-3 mb-6">
          <span className="w-11 h-11 shrink-0 rounded-lg bg-ink-50 flex items-center justify-center text-ink-600">
            <MapPin size={21} />
          </span>
          <div>
            <h2 className="font-display text-2xl text-ink">Prepare a local referral request</h2>
            <p className="mt-1 text-sm text-ink-400 leading-relaxed">
              Choose where you need help and the kind of matter. We&apos;ll prepare a
              message you can send through the NBA&apos;s official contact channel;
              LegalLens does not store or send this information.
            </p>
          </div>
        </div>

        <div className="grid gap-4 mb-5 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
          <label className="block text-sm font-medium text-ink">
            State or FCT
            <select
              value={state}
              onChange={(event) => setState(event.target.value)}
              className="mt-2 block w-full rounded-lg border border-ink-100 bg-white px-3 py-3 text-sm text-ink focus:border-brass focus:outline-none"
            >
              <option value="">Select location</option>
              {STATES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-ink">
            What kind of legal help?
            <select
              value={areaId}
              onChange={(event) => setAreaId(event.target.value)}
              className="mt-2 block w-full rounded-lg border border-ink-100 bg-white px-3 py-3 text-sm text-ink focus:border-brass focus:outline-none"
            >
              {PRACTICE_AREAS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-ink-400 mb-4">{area.detail}</p>

        <label htmlFor="referral-message" className="block text-sm font-medium text-ink mb-2">
          Referral message (review it before sending)
        </label>
        <textarea
          id="referral-message"
          readOnly
          rows={4}
          value={referralMessage}
          className="w-full resize-y rounded-lg border border-ink-100 bg-paper/60 px-4 py-3 text-sm text-ink-400 leading-relaxed"
        />
        <div className="mt-3 flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <button
            type="button"
            onClick={() => void copyReferralMessage()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-ink-100 px-4 py-2.5 text-sm font-medium text-ink hover:bg-paper transition-colors"
          >
            {copied ? <Check size={16} /> : <Clipboard size={16} />}
            {copied ? 'Copied' : 'Copy referral message'}
          </button>
          <a
            href={NBA_CONTACT_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 text-sm font-medium text-brass-600 underline underline-offset-2"
          >
            Contact the NBA <ArrowUpRight size={15} />
          </a>
        </div>
        {copyError && <p role="alert" className="mt-2 text-xs text-seal">{copyError}</p>}
      </section>

      <section className="rounded-2xl border border-ink-100 bg-white p-6 md:p-8 mb-8">
        <div className="flex items-center gap-3 mb-2">
          <BriefcaseBusiness size={21} className="text-brass-600" />
          <h2 className="font-display text-2xl text-ink">Prepare for your first conversation</h2>
        </div>
        <p className="text-sm text-ink-400 mb-5">{area.detail}</p>
        <div className="grid lg:grid-cols-2 gap-6">
          <div>
            <h3 className="text-sm font-semibold text-ink mb-3">Bring or prepare</h3>
            <ul className="space-y-2">
              {area.checklist.map((item) => (
                <li key={item} className="flex gap-2 text-sm text-ink-400 leading-relaxed">
                  <Check size={16} className="mt-0.5 shrink-0 text-brass-600" />{item}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-ink mb-3">Questions to ask</h3>
            <ul className="space-y-2 list-disc list-inside">
              {area.questions.map((item) => (
                <li key={item} className="text-sm text-ink-400 leading-relaxed">{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {resources.length > 0 && (
        <section className="rounded-2xl border border-ink-100 bg-white p-6 md:p-8 mb-8">
          <div className="flex items-center gap-3 mb-4">
            <HeartHandshake size={21} className="text-brass-600" />
            <h2 className="font-display text-2xl text-ink">Other relevant official support</h2>
          </div>
          <div className="space-y-3">
            {resources.map((resource) => (
              <a
                key={resource.title}
                href={resource.url}
                target="_blank"
                rel="noreferrer"
                className="group flex items-start justify-between gap-4 rounded-lg border border-ink-100 p-4 hover:border-brass/40 transition-colors"
              >
                <span>
                  <span className="block text-sm font-semibold text-ink">{resource.title}</span>
                  <span className="block mt-1 text-xs text-ink-400 leading-relaxed">{resource.detail}</span>
                  <span className="block mt-2 text-[10px] uppercase tracking-wide font-mono text-brass-600">{resource.label}</span>
                </span>
                <ArrowUpRight size={16} className="shrink-0 text-brass-600" />
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-seal/20 bg-seal/5 p-5 md:p-6 mb-8">
        <div className="flex items-start gap-3">
          <TriangleAlert size={20} className="mt-0.5 shrink-0 text-seal" />
          <div>
            <h2 className="font-semibold text-ink">Protect yourself from referral and payment scams</h2>
            <ul className="mt-2 space-y-1.5 list-disc list-inside text-sm text-ink-400 leading-relaxed">
              <li>Verify the lawyer&apos;s identity and current NBA digital practice licence independently.</li>
              <li>Confirm the engagement and fees in writing; request receipts for every payment.</li>
              <li>Do not send passwords, one-time codes or original documents to an unverified contact.</li>
              <li>LegalLens has no lawyer profiles, does not endorse practitioners and cannot promise a referral.</li>
            </ul>
          </div>
        </div>
      </section>

      <p className="text-xs text-ink-400 leading-relaxed">
        LegalLens provides legal information, not legal advice. The NBA website and
        external organizations are responsible for their own directories, referrals
        and services. If you face immediate danger or an imminent court deadline,
        contact emergency services or a qualified local lawyer promptly.
      </p>
    </div>
  )
}
