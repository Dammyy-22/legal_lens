'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, BookOpenText, Bot, ExternalLink, LoaderCircle, Search } from 'lucide-react'
import {
  runLegalAgent,
  searchCaseLaw,
  type AgentRunResponse,
  type LegalSearchResult,
} from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'
import { Stagger, StaggerItem } from '@/components/motion/Reveal'

const NIGERIALII_SEARCH = 'https://nigerialii.org/search/'
const NIGERIALII_JUDGMENTS = 'https://nigerialii.org/judgments/'

export default function CasesPage() {
  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [results, setResults] = useState<LegalSearchResult[]>([])
  const [selectedCase, setSelectedCase] = useState<LegalSearchResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [providerConsent, setProviderConsent] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [summaryRun, setSummaryRun] = useState<AgentRunResponse | null>(null)

  const fetchCases = useCallback(async (searchText: string) => {
    setLoading(true)
    setError(null)
    try {
      const rows = await searchCaseLaw(searchText, 20)
      setResults(rows)
      setSelectedCase(rows[0] ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search verified case law.')
      setResults([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      hasCurrentConsent(CONSENT_PURPOSES.legalQa).then((current) => {
        if (active && current) setProviderConsent(true)
      })
      void fetchCases('')
    })
    return () => {
      active = false
    }
  }, [fetchCases])

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = query.trim()
    setSubmittedQuery(trimmed)
    setSummaryRun(null)
    void fetchCases(trimmed)
  }

  async function handleSummarizeSelected() {
    if (!selectedCase) return
    if (!providerConsent) {
      setError('Confirm AI consent before running case summarization.')
      return
    }
    setSummarizing(true)
    setError(null)
    try {
      await ensureConsent(CONSENT_PURPOSES.legalQa)
      const run = await runLegalAgent('legal_research', {
        query: `Summarize the holding, procedural facts, and key Nigerian legal principles from "${selectedCase.source_title}" (${selectedCase.section_label}):\n\n${selectedCase.text.slice(0, 1200)}`,
      })
      setSummaryRun(run)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to summarize case passage.')
    } finally {
      setSummarizing(false)
    }
  }

  const externalSearchUrl = submittedQuery
    ? `${NIGERIALII_SEARCH}?q=${encodeURIComponent(submittedQuery)}`
    : NIGERIALII_JUDGMENTS

  return (
    <div className="workspace-enter mx-auto max-w-5xl px-5 py-8 sm:px-8 md:py-12">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-brass-600">Case-law research</p>
      <h1 className="mt-2 font-display text-4xl font-medium tracking-tight text-ink">Nigerian judgments &amp; precedent</h1>
      <p className="mb-7 mt-3 max-w-3xl leading-7 text-ink-400">
        Search verified case-law passages indexed inside LegalLens first, inspect full excerpts side by side,
        and summarize authorities with citation grounding.
      </p>

      <form onSubmit={handleSearch} className="mb-6 rounded-xl border border-ink-100 bg-white p-4 sm:p-5">
        <label htmlFor="case-search" className="mb-2 block text-sm font-medium text-ink">
          Search verified case law by party, principle, court, or topic
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              id="case-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={200}
              placeholder="e.g. fair hearing, termination of employment, judicial review"
              className="min-h-12 w-full rounded-lg border border-ink-100 py-3 pl-10 pr-3 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none focus:ring-2 focus:ring-brass/20"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Search size={16} /> {loading ? 'Searching…' : 'Search corpus'}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="mb-6 rounded-lg border border-seal/25 bg-seal/5 p-4 text-sm text-seal">
          {error}
        </p>
      )}

      {loading ? (
        <div role="status" className="mb-7 flex items-center gap-2 rounded-xl border border-ink-100 bg-white p-5 text-sm text-ink-400">
          <LoaderCircle size={16} className="animate-spin" />
          Checking LegalLens case-law index…
        </div>
      ) : results.length === 0 ? (
        <section className="mb-7 rounded-xl border border-brass/30 bg-white p-6">
          <h2 className="font-display text-xl font-medium text-ink">
            {submittedQuery
              ? `No indexed case-law passages matched “${submittedQuery}”`
              : 'No verified case-law judgments are indexed in this deployment yet'}
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-400">
            LegalLens verifies every authority before admitting it into the corpus rather than copying unverified
            third-party scrapes. Once verified <code className="rounded bg-paper px-1.5 py-0.5 text-xs">case_law</code>{' '}
            records are ingested via Admin, they appear directly in this reader and AI summaries.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/dashboard/search"
              className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-ink-600"
            >
              Search statutes &amp; Constitution
            </Link>
            <Link
              href={`/dashboard/agents?agent=legal_research&topic=${encodeURIComponent(submittedQuery || 'Nigerian precedent research')}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-100 bg-paper px-4 py-2 text-xs font-medium text-ink hover:border-brass/50"
            >
              <Bot size={14} /> Run Legal Research Agent
            </Link>
          </div>
        </section>
      ) : (
        <div className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <section className="space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
              {results.length} verified case-law {results.length === 1 ? 'passage' : 'passages'}
            </p>
            {results.map((item) => {
              const active = selectedCase?.chunk_id === item.chunk_id
              return (
                <button
                  key={item.chunk_id}
                  type="button"
                  onClick={() => {
                    setSelectedCase(item)
                    setSummaryRun(null)
                  }}
                  className={`block w-full rounded-xl border p-4 text-left transition-colors ${
                    active
                      ? 'border-ink bg-ink text-white'
                      : 'border-ink-100 bg-white hover:border-brass/50'
                  }`}
                >
                  <p className={`font-mono text-[10px] uppercase tracking-wide ${active ? 'text-brass-400' : 'text-brass-600'}`}>
                    {item.section_label}
                  </p>
                  <p className="mt-1 font-display text-base font-medium">{item.source_title}</p>
                  <p className={`mt-1 line-clamp-2 text-xs ${active ? 'text-white/75' : 'text-ink-400'}`}>
                    {item.text}
                  </p>
                </button>
              )
            })}
          </section>

          {selectedCase && (
            <section className="rounded-xl border border-ink-100 bg-white p-5 sm:p-6">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
                {selectedCase.source_title} · {selectedCase.section_label}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 font-mono text-[10px] uppercase text-ink-400">
                <span className="rounded-full bg-paper px-2.5 py-0.5">{selectedCase.jurisdiction}</span>
                <span className="rounded-full bg-paper px-2.5 py-0.5">{selectedCase.status}</span>
              </div>
              <p className="mt-4 whitespace-pre-line text-sm leading-7 text-ink">{selectedCase.text}</p>

              <div className="mt-5 border-t border-ink-100 pt-4">
                <label className="mb-3 flex items-start gap-2 text-xs text-ink-400">
                  <input
                    type="checkbox"
                    checked={providerConsent}
                    onChange={(event) => setProviderConsent(event.target.checked)}
                    className="mt-0.5 rounded border-ink-200 text-ink focus:ring-brass"
                  />
                  <span>Consent to zero-data-retention AI summarization of this verified excerpt.</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={summarizing || !providerConsent}
                    onClick={() => void handleSummarizeSelected()}
                    className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
                  >
                    {summarizing ? <LoaderCircle size={14} className="animate-spin" /> : <Bot size={14} />}
                    {summarizing ? 'Summarizing…' : 'Summarize case passage'}
                  </button>
                  {/^https?:\/\//i.test(selectedCase.source_url) && (
                    <a
                      href={selectedCase.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-brass-600 underline underline-offset-2 hover:text-ink"
                    >
                      Source record <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>

              {summaryRun && (
                <div className="mt-5 rounded-xl border border-brass/30 bg-paper/50 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                    Case summary
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink">{summaryRun.output_text}</p>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <Stagger className="grid gap-4 md:grid-cols-2">
        <StaggerItem>
          <a
            href={externalSearchUrl}
            target="_blank"
            rel="noreferrer"
            className="group block h-full rounded-xl border border-ink-100 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-brass/40 hover:shadow-[0_10px_24px_rgba(20,38,30,0.07)]"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper text-brass-600">
              <BookOpenText size={20} />
            </span>
            <h2 className="mt-4 flex items-center gap-2 font-display text-xl font-medium text-ink">
              Secondary lookup on NigeriaLII <ArrowUpRight size={16} className="text-brass-600 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </h2>
            <p className="mt-2 text-sm leading-6 text-ink-400">
              If a judgment is not yet in LegalLens&apos;s verified corpus, open NigeriaLII&apos;s public index directly.
            </p>
          </a>
        </StaggerItem>

        <StaggerItem className="h-full">
          <div className="h-full rounded-xl border border-ink-100 bg-paper/60 p-5">
            <h2 className="font-display text-xl font-medium text-ink">Verify before relying on a case</h2>
            <ul className="mt-3 space-y-2 text-sm leading-6 text-ink-400">
              <li>Check the court, date, suit/appeal number, and the full judgment.</li>
              <li>Confirm whether a later Supreme Court or Court of Appeal decision affected the ratio.</li>
              <li>Distinguish binding ratio decidendi from obiter dicta.</li>
            </ul>
          </div>
        </StaggerItem>
      </Stagger>
    </div>
  )
}
