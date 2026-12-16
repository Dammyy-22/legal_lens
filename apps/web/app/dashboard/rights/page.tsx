'use client'

import { useState } from 'react'
import {
  AlertCircle,
  ArrowUpRight,
  Briefcase,
  ChevronDown,
  FileCheck2,
  GlobeLock,
  Home,
  Scale,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { searchLegalSources, type LegalSearchResult } from '@/lib/api-client'

type SourceLink = {
  title: string
  description: string
  url: string
  kind: 'Primary legislation' | 'Official agency' | 'Official court'
}

type Situation = {
  id: string
  Icon: LucideIcon
  title: string
  note: string
  search: string
  matchPhrases: string[]
  overview: string
  steps: string[]
  sources: SourceLink[]
  jurisdictionNote?: string
}

function constitutionSource(provisions: string): SourceLink {
  return {
    title: `Constitution of the Federal Republic of Nigeria (${provisions})`,
    description: 'National Human Rights Commission copy. Open the text to read the full section.',
    url: 'https://nigeriarights.gov.ng/files/constitution.pdf',
    kind: 'Primary legislation',
  }
}

const SITUATIONS: Situation[] = [
  {
    id: 'police-stop',
    Icon: ShieldAlert,
    title: 'Stopped by police',
    note: 'Traffic stops, ID checks, searches',
    search: 'personal liberty police',
    matchPhrases: ['personal liberty', 'search of his person'],
    overview:
      'A stop, a search and an arrest are different actions. Stay calm, ask which station or officer is involved and why you are being stopped, and do not physically resist. The Constitution protects dignity and personal liberty; the Police Act sets out further police powers and duties.',
    steps: [
      'Ask calmly for the reason for the stop and the officer\'s name or identification, if it is safe to do so.',
      'Do not offer a bribe or physically obstruct an officer. Note the time, place, vehicle details and witnesses when safe.',
      'If property is taken or a search occurs, ask for a record or receipt and contact a lawyer or trusted person.',
    ],
    sources: [
      {
        title: 'Nigeria Police Act 2020',
        description: 'Act text hosted by the Policy and Legal Advocacy Centre (PLAC).',
        url: 'https://placng.org/i/wp-content/uploads/2020/09/Police-Act-2020.pdf',
        kind: 'Primary legislation',
      },
      constitutionSource('sections 34 and 35: dignity and personal liberty'),
    ],
  },
  {
    id: 'tenancy',
    Icon: Home,
    title: 'Tenant & landlord',
    note: 'Notices, deposits, repairs, eviction',
    search: 'right to acquire immovable property',
    matchPhrases: ['immovable property'],
    overview:
      'Tenancy rules, notice periods and court processes depend on the state and the agreement. Keep your tenancy agreement, rent receipts, inventory and written messages together. Do not assume a rule from another state applies to your home.',
    steps: [
      'Save the tenancy agreement, rent and deposit receipts, inspection records and all notices.',
      'Ask the other party to put requests, arrears calculations and proposed dates in writing.',
      'If you receive an eviction or court notice, check the deadline promptly with a lawyer or local legal-aid provider.',
    ],
    sources: [
      {
        title: 'Lagos State Government: state-specific tenancy rules',
        description:
          'Official state portal. Tenancy legislation is state-specific; confirm the current law and applicable notice rules for your state.',
        url: 'https://lagosstate.gov.ng/',
        kind: 'Official agency',
      },
      constitutionSource('sections 43 and 44: property rights'),
    ],
    jurisdictionNote:
      'The Constitution\'s property provisions do not replace a state tenancy law. The linked state portal is for Lagos; other states have different laws and institutions.',
  },
  {
    id: 'workplace',
    Icon: Briefcase,
    title: 'The workplace',
    note: 'Termination, wages, employment disputes',
    search: 'conditions of service wages labour',
    matchPhrases: ['conditions of service', 'wages'],
    overview:
      'Employment rights can depend on the type of worker, contract and applicable statute. Preserve the contract and records before a dispute escalates. The National Industrial Court of Nigeria handles employment and labour matters within its jurisdiction.',
    steps: [
      'Keep your contract, payslips, attendance records and relevant messages or emails.',
      'Request the reason for a termination or pay calculation in writing and note important dates.',
      'Get advice before signing a settlement or waiver, especially if a filing deadline may apply.',
    ],
    sources: [
      {
        title: 'Labour Act',
        description: 'Federal Act text in PLAC\'s searchable Laws of Nigeria collection.',
        url: 'https://placng.org/lawsofnigeria/laws/L1.pdf',
        kind: 'Primary legislation',
      },
      {
        title: 'National Industrial Court of Nigeria',
        description: 'Official court information and jurisdiction.',
        url: 'https://www.nicn.gov.ng/',
        kind: 'Official court',
      },
    ],
  },
  {
    id: 'consumer',
    Icon: ShoppingBag,
    title: 'Consumer rights',
    note: 'Refunds, faulty goods, contracts',
    search: 'consumer protection',
    matchPhrases: ['consumer protection', 'consumer rights'],
    overview:
      'For a product or service complaint, keep proof of purchase and describe the problem and the outcome you want in writing. The Federal Competition and Consumer Protection Act is the national consumer-protection statute, and the FCCPC provides a complaint channel.',
    steps: [
      'Keep the receipt, order details, warranty, advertisement and photos or other proof of the defect.',
      'Contact the seller or provider in writing with the date, issue and remedy you are requesting.',
      'If it is not resolved, check the FCCPC complaint process and include the records you kept.',
    ],
    sources: [
      {
        title: 'Federal Competition and Consumer Protection Act 2018',
        description: 'FCCPA resource page maintained by the Federal Competition and Consumer Protection Commission.',
        url: 'https://fccpc.gov.ng/resources-library/fccpa/',
        kind: 'Primary legislation',
      },
      {
        title: 'FCCPC consumer complaint portal',
        description: 'Official complaint portal of the Federal Competition and Consumer Protection Commission.',
        url: 'https://complaints.fccpc.gov.ng/',
        kind: 'Official agency',
      },
    ],
  },
  {
    id: 'arrest',
    Icon: Stethoscope,
    title: 'Arrest & detention',
    note: 'Rights during and after arrest',
    search: 'right to personal liberty arrested',
    matchPhrases: ['personal liberty', 'informed promptly of the reason'],
    overview:
      'If you or someone with you is being arrested or detained now, prioritize safety and contact a lawyer or trusted person. The Constitution addresses personal liberty, being informed of the reason for arrest and access to legal advice. Do not rely on this guide for emergency legal representation.',
    steps: [
      'Ask calmly why the person is being arrested and which station they are being taken to.',
      'Contact a lawyer or trusted person as soon as it is safe; share the station and time of arrest.',
      'Do not sign a statement you cannot read or understand. Ask for an interpreter or legal advice.',
    ],
    sources: [
      constitutionSource('section 35: personal liberty'),
      {
        title: 'Nigeria Police Act 2020',
        description: 'Act text hosted by the Policy and Legal Advocacy Centre (PLAC).',
        url: 'https://placng.org/i/wp-content/uploads/2020/09/Police-Act-2020.pdf',
        kind: 'Primary legislation',
      },
    ],
  },
  {
    id: 'civil-procedure',
    Icon: Scale,
    title: 'Civil procedure',
    note: 'Small claims, filing a case',
    search: 'fair hearing',
    matchPhrases: ['fair hearing'],
    overview:
      'Court forms, filing steps, fees and deadlines are set by the court and jurisdiction handling the case. Identify the correct court and check its current rules before filing; a small-claims process in one state is not automatically available nationwide.',
    steps: [
      'Keep the contract, receipts, timeline and any letters or messages relevant to the dispute.',
      'Confirm which court has jurisdiction and obtain its current forms, fees and filing rules.',
      'Check every notice and filing deadline. Ask the court registry or a lawyer if a deadline is unclear.',
    ],
    sources: [
      {
        title: 'Lagos State Judiciary',
        description: 'Official judiciary portal. Procedures and small-claims rules are jurisdiction-specific.',
        url: 'https://lagosjudiciary.gov.ng/',
        kind: 'Official court',
      },
      constitutionSource('section 36: fair hearing'),
    ],
    jurisdictionNote:
      'This court link is for Lagos State. Court rules and small-claims procedures differ across Nigeria; verify the rules for the court that will hear your case.',
  },
  {
    id: 'data-protection',
    Icon: ShieldCheck,
    title: 'Data protection (NDPA 2023)',
    note: 'Consent, data access, breaches, NDPC complaints',
    search: 'data protection privacy personal data',
    matchPhrases: ['privacy', 'personal data'],
    overview:
      'Under the Nigeria Data Protection Act (NDPA 2023) and Constitutional privacy protections (Section 37), organizations collecting personal data must have a lawful basis, disclose processing clearly, secure the data, and respect requests for access, correction, objection, or deletion.',
    steps: [
      'Check the organization\'s Privacy Policy for its lawful basis, Data Protection Officer (DPO) contact, and retention period.',
      'Submit a written Data Subject Request (access, correction, deletion, or consent withdrawal) and keep a timestamped copy.',
      'If unanswered or unresolved, escalate a formal complaint to the Nigeria Data Protection Commission (NDPC).',
    ],
    sources: [
      {
        title: 'Nigeria Data Protection Commission (NDPC)',
        description: 'Official Nigerian data protection regulator guidance and complaint channels.',
        url: 'https://ndpc.gov.ng/',
        kind: 'Official agency',
      },
      constitutionSource('section 37: right to privacy'),
    ],
  },
  {
    id: 'digital-rights',
    Icon: GlobeLock,
    title: 'Digital rights & cybercrime',
    note: 'Online harassment, device searches, expression',
    search: 'freedom of expression privacy',
    matchPhrases: ['expression', 'privacy'],
    overview:
      'Constitutional protections for privacy (Section 37) and freedom of expression (Section 39) operate alongside statutory cybercrime rules (Cybercrimes Act as amended in 2024). Keep evidence of online fraud, impersonation, or unlawful device demands before escalating.',
    steps: [
      'Preserve screenshots, URLs, transaction references, and dates without tampering with original headers or messages.',
      'During a police stop, officers normally need lawful authority or a warrant to search your phone or device. Stay calm and ask for the legal basis.',
      'Report financial cyber-fraud immediately to your bank\'s fraud desk and the Nigeria Police Force Cybercrime Centre.',
    ],
    sources: [
      constitutionSource('sections 37 and 39: privacy and freedom of expression'),
      {
        title: 'Nigeria Police Force Cybercrime Reporting Portal',
        description: 'Official cybercrime reporting portal operated by the Nigeria Police Force.',
        url: 'https://incb.npf.gov.ng/',
        kind: 'Official agency',
      },
    ],
  },
  {
    id: 'complaint-procedures',
    Icon: FileCheck2,
    title: 'Formal complaint procedures',
    note: 'PCRRU, NHRC, FCCPC, NDPC, Public Complaints Commission',
    search: 'fair hearing human rights commission',
    matchPhrases: ['fair hearing', 'rights'],
    overview:
      'Nigeria provides specialized administrative complaint channels depending on who wronged you: police misconduct (NPF PCRRU & Police Service Commission), human-rights abuses (NHRC), consumer disputes (FCCPC), data breaches (NDPC), and federal/public administrative maladministration (Public Complaints Commission).',
    steps: [
      'Choose the agency whose statutory mandate matches the respondent (police, telecom/bank, data controller, or public body).',
      'Prepare a dated 1-page chronology, exact names/reference numbers, and supporting receipts or screenshots.',
      'Request an acknowledgment ticket number and follow up in writing using a structured complaint letter.',
    ],
    sources: [
      {
        title: 'National Human Rights Commission (NHRC)',
        description: 'Official human rights complaint intake and human rights monitoring commission.',
        url: 'https://www.nigeriarights.gov.ng/',
        kind: 'Official agency',
      },
      {
        title: 'Federal Competition and Consumer Protection Commission (FCCPC)',
        description: 'Official Nigerian consumer complaint portal.',
        url: 'https://fccpc.gov.ng/',
        kind: 'Official agency',
      },
    ],
  },
]

const SOURCE_KIND_STYLES: Record<SourceLink['kind'], string> = {
  'Primary legislation': 'bg-brass/10 text-brass-600',
  'Official agency': 'bg-ink/5 text-ink-400',
  'Official court': 'bg-ink/5 text-ink-400',
}

export default function RightsPage() {
  const [openId, setOpenId] = useState<string | null>(null)
  const [resultsById, setResultsById] = useState<Record<string, LegalSearchResult[]>>({})
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [errorsById, setErrorsById] = useState<Record<string, string>>({})

  async function toggleSituation(situation: Situation) {
    if (openId === situation.id) {
      setOpenId(null)
      return
    }

    setOpenId(situation.id)
    if (Object.prototype.hasOwnProperty.call(resultsById, situation.id) || loadingId === situation.id) return

    setLoadingId(situation.id)
    setErrorsById((current) => {
      const next = { ...current }
      delete next[situation.id]
      return next
    })
    try {
      const results = await searchLegalSources(situation.search, 5)
      const relevantResults = results.filter((result) => {
        const searchableText = result.text.toLowerCase()
        return situation.matchPhrases.some((phrase) => searchableText.includes(phrase))
      })
      setResultsById((current) => ({ ...current, [situation.id]: relevantResults }))
    } catch (searchError) {
      setErrorsById((current) => ({
        ...current,
        [situation.id]: searchError instanceof Error ? searchError.message : 'Could not search verified legal sources.',
      }))
    } finally {
      setLoadingId((current) => current === situation.id ? null : current)
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
          Rights centre
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Know where you stand in common Nigerian legal situations.
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">
          Pick a topic to see practical steps, check relevant laws, and open official complaint channels.
        </p>
      </header>

      <div className="divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white">
        {SITUATIONS.map((situation) => {
          const { Icon } = situation
          const isOpen = openId === situation.id
          const results = resultsById[situation.id]

          return (
            <article key={situation.id}>
              <button
                type="button"
                onClick={() => void toggleSituation(situation)}
                aria-expanded={isOpen}
                aria-controls={`${situation.id}-details`}
                className="flex w-full items-center gap-3.5 px-5 py-4 text-left transition-colors hover:bg-paper/40"
              >
                <Icon size={17} strokeWidth={1.75} className="shrink-0 text-brass-600" />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-medium text-ink">{situation.title}</span>
                  <span className="mt-0.5 block text-xs text-ink-400">{situation.note}</span>
                </span>
                <ChevronDown size={18} className={`shrink-0 text-brass-600 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>

              {isOpen && (
                <div id={`${situation.id}-details`} className="space-y-6 border-t border-ink/10 bg-[#F8F7F4]/60 px-5 py-5">
                      <div>
                        <h2 className="font-display text-base font-medium text-ink mb-2">Overview &amp; first steps</h2>
                        <p className="text-sm text-ink-400 leading-relaxed">{situation.overview}</p>
                        <ol className="mt-3 space-y-2 list-decimal list-inside text-sm text-ink-400 leading-relaxed">
                          {situation.steps.map((step) => <li key={step}>{step}</li>)}
                        </ol>
                      </div>

                      {situation.jurisdictionNote && (
                        <div className="flex gap-2.5 rounded-md border border-brass/25 bg-white p-3.5 text-xs text-ink-400 leading-relaxed">
                          <AlertCircle size={16} className="shrink-0 mt-0.5 text-brass-600" />
                          <p>{situation.jurisdictionNote}</p>
                        </div>
                      )}

                      <div>
                        <h2 className="font-display text-base font-medium text-ink mb-2.5">Verified corpus passages</h2>
                        {loadingId === situation.id && (
                          <p role="status" className="text-xs text-ink-400">Searching the verified corpus...</p>
                        )}
                        {errorsById[situation.id] && (
                          <p role="alert" className="rounded-md border border-seal/25 bg-seal/5 p-3 text-xs text-seal">
                            {errorsById[situation.id]}
                          </p>
                        )}
                        {results && results.length === 0 && (
                          <p className="text-sm text-ink-400">
                            No verified passage matched this topic in the current corpus. Use the source links below to check the relevant law or official service.
                          </p>
                        )}
                        {results && results.length > 0 && (
                          <div className="space-y-3">
                            {results.slice(0, 3).map((result) => (
                              <article key={result.chunk_id} className="rounded-lg border border-ink-100 bg-paper/60 p-4">
                                <p className="font-mono text-[10px] uppercase tracking-wide text-brass-600 mb-2">
                                  {result.source_title}, {result.section_label}
                                  {result.section_heading ? `: ${result.section_heading}` : ''}
                                </p>
                                <p className="text-sm text-ink-400 leading-relaxed whitespace-pre-line break-words">
                                  {getRelevantExcerpt(result.text, situation.matchPhrases)}
                                </p>
                                {/^https?:\/\//i.test(result.source_url) ? (
                                  <a
                                    href={result.source_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 mt-3 text-xs text-brass-600 underline underline-offset-2"
                                  >
                                    Open source document <ArrowUpRight size={13} />
                                  </a>
                                ) : (
                                  <span className="inline-block mt-3 font-mono text-[11px] uppercase tracking-wide text-ink-400">
                                    Local verified corpus copy
                                  </span>
                                )}
                              </article>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <h2 className="font-display text-xl text-ink mb-3">Relevant laws & official services</h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {situation.sources.map((source) => (
                            <a
                              key={source.title}
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                              className="group rounded-lg border border-ink-100 p-4 hover:border-brass/50 hover:bg-paper/50 transition-colors"
                            >
                              <span className={`inline-block rounded-full px-2 py-1 text-[9px] uppercase tracking-wide font-mono ${SOURCE_KIND_STYLES[source.kind]}`}>
                                {source.kind}
                              </span>
                              <span className="mt-2 flex items-start justify-between gap-2 font-medium text-sm text-ink">
                                {source.title}
                                <ArrowUpRight size={15} className="shrink-0 text-brass-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                              </span>
                              <span className="block mt-1.5 text-xs text-ink-400 leading-relaxed">{source.description}</span>
                            </a>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-3">
                        <Link
                          href={`/dashboard/search?q=${encodeURIComponent(situation.search)}`}
                          className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-3 text-sm font-medium text-paper transition-colors hover:bg-ink-600"
                        >
                          Open full results in Legal Search <ArrowUpRight size={16} />
                        </Link>
                        <Link
                          href={`/dashboard/agents?agent=legal_rights&topic=${encodeURIComponent(situation.title + ': ' + situation.note)}`}
                          className="inline-flex items-center gap-2 rounded-lg border border-ink-100 bg-paper px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-brass/50"
                        >
                          Ask Legal Rights Agent <ArrowUpRight size={16} />
                        </Link>
                        <Link
                          href={`/dashboard/intake?area=${encodeURIComponent(situation.id)}`}
                          className="inline-flex items-center gap-2 rounded-lg border border-ink-100 bg-white px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-brass/50"
                        >
                          Start guided case intake <ArrowUpRight size={16} />
                        </Link>
                      </div>
                </div>
              )}
            </article>
          )
        })}
      </div>

      <p className="text-xs text-ink-400 mt-8 leading-relaxed">
        LegalLens gives legal information, not legal advice. Open the linked source to check
        the full text and current status. For urgent detention or court deadlines,
        contact a qualified lawyer or the relevant agency right away.
      </p>
    </div>
  )
}

function getRelevantExcerpt(text: string, phrases: string[]): string {
  const normalizedText = text.toLowerCase()
  const matchIndex = phrases
    .map((phrase) => normalizedText.indexOf(phrase))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0]

  if (matchIndex === undefined || text.length <= 700) return text

  const contextStart = Math.max(0, matchIndex - 180)
  const previousWordEnd = text.lastIndexOf(' ', contextStart)
  const start = previousWordEnd >= 0 ? previousWordEnd + 1 : 0
  const contextEnd = Math.min(text.length, matchIndex + 520)
  const nextWordEnd = text.indexOf(' ', contextEnd)
  const end = nextWordEnd >= 0 ? nextWordEnd : text.length

  return `${start > 0 ? '...' : ''}${text.slice(start, end).trim()}${end < text.length ? '...' : ''}`
}
