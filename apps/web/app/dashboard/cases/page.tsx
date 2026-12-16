'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Bot, ExternalLink, LoaderCircle, Search } from 'lucide-react'
import {
  runLegalAgent,
  searchCaseLaw,
  type AgentRunResponse,
  type LegalSearchResult,
} from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'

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
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
          Case-law research
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Check verified Nigerian court judgments.
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">
          Search indexed case law, read key passages side by side, and pull out a quick summary.
        </p>
      </header>

      <form onSubmit={handleSearch} className="mb-6 flex flex-col gap-2.5 rounded-lg border border-ink/10 bg-white p-4 sm:flex-row">
        <label htmlFor="case-search" className="relative flex-1">
          <span className="sr-only">Search verified case law</span>
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            id="case-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={200}
            placeholder="Search by party, principle, court, or topic"
            className="min-h-10 w-full rounded-md border border-ink/15 bg-[#F8F7F4] py-2 pl-10 pr-3 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:bg-white focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-40"
        >
          <Search size={15} /> {loading ? 'Searching...' : 'Search Judgments'}
        </button>
      </form>

      {error && (
        <p role="alert" className="mb-6 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {error}
        </p>
      )}

      {loading ? (
        <div role="status" className="mb-6 flex items-center gap-2 rounded-lg border border-ink/10 bg-white p-5 text-sm text-ink-400">
          <LoaderCircle size={15} className="animate-spin" />
          Checking LegalLens case-law index...
        </div>
      ) : results.length === 0 ? (
        <section className="mb-7 rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
          <h2 className="font-display text-lg font-medium text-ink">
            {submittedQuery
              ? `No indexed case-law passages matched “${submittedQuery}”`
              : 'No verified case-law judgments are indexed in this deployment yet'}
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-ink-400">
            LegalLens admits case law only after human corpus verification rather than relying on unverified third-party scrapes. Verified{' '}
            <code className="rounded bg-paper px-1.5 py-0.5 text-xs">case_law</code> records ingested via Admin appear directly here.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/dashboard/search"
              className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-2 text-xs font-medium text-white hover:bg-ink-600"
            >
              Search statutes &amp; Constitution
            </Link>
            <Link
              href={`/dashboard/agents?agent=legal_research&topic=${encodeURIComponent(submittedQuery || 'Nigerian precedent research')}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper"
            >
              <Bot size={13} /> Run Legal Research Agent
            </Link>
          </div>
        </section>
      ) : (
        <div className="mb-8 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <section className="min-w-0 divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white">
            <div className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
              {results.length} verified case-law {results.length === 1 ? 'passage' : 'passages'}
            </div>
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
                  className={`block w-full border-l-2 px-4 py-3 text-left transition-colors ${
                    active ? 'border-l-brass bg-paper/50' : 'border-l-transparent hover:bg-paper/30'
                  }`}
                >
                  <p className="font-mono text-[10px] uppercase tracking-wide text-brass-600">
                    {item.section_label}
                  </p>
                  <p className="mt-0.5 font-display text-sm font-medium text-ink">{item.source_title}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-400">{item.text}</p>
                </button>
              )
            })}
          </section>

          {selectedCase && (
            <section className="min-w-0 rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-brass-600">
                {selectedCase.source_title}, {selectedCase.section_label}
              </p>
              <p className="mt-1 font-mono text-[10px] uppercase text-ink-400">
                {selectedCase.jurisdiction}, {selectedCase.status}
              </p>
              <p className="mt-4 whitespace-pre-line break-words text-sm leading-7 text-ink">{selectedCase.text}</p>

              <div className="mt-5 border-t border-ink/10 pt-4">
                <label className="mb-3 flex items-start gap-2 text-xs text-ink-400">
                  <input
                    type="checkbox"
                    checked={providerConsent}
                    onChange={(event) => setProviderConsent(event.target.checked)}
                    className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
                  />
                  <span>Consent to zero-data-retention AI summarization of this verified excerpt.</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={summarizing || !providerConsent}
                    onClick={() => void handleSummarizeSelected()}
                    className="inline-flex items-center gap-2 rounded-md bg-ink px-3.5 py-2 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
                  >
                    {summarizing ? <LoaderCircle size={13} className="animate-spin" /> : <Bot size={13} />}
                    {summarizing ? 'Summarizing...' : 'Summarize case passage'}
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
                <div className="mt-5 rounded-md border border-ink/10 bg-[#F8F7F4] p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
                    Case summary
                  </p>
                  <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-ink">{summaryRun.output_text}</p>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 border-t border-ink/10 pt-6 md:grid-cols-2">
        <a
          href={externalSearchUrl}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg border border-ink/10 bg-white p-5 transition-colors hover:border-brass/50"
        >
          <h2 className="flex items-center gap-1.5 font-display text-base font-medium text-ink">
            Secondary lookup on NigeriaLII <ArrowUpRight size={15} className="text-brass-600" />
          </h2>
          <p className="mt-1.5 text-xs leading-5 text-ink-400">
            Open NigeriaLII&apos;s public court judgment index if a judgment is not yet verified in LegalLens.
          </p>
        </a>

        <div className="rounded-lg border border-ink/10 bg-white p-5">
          <h2 className="font-display text-base font-medium text-ink">Verification checklist</h2>
          <ul className="mt-2 space-y-1 text-xs leading-5 text-ink-400">
            <li>• Confirm the court, decision date, and suit/appeal reference on the full judgment.</li>
            <li>• Check whether an appellate court overturned or modified the decision.</li>
            <li>• Distinguish binding ratio decidendi from obiter remarks.</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
