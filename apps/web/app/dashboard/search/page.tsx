'use client'

import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  Bookmark,
  Download,
  GitCompareArrows,
  Globe,
  History,
  Layers,
  Search,
  Trash2,
} from 'lucide-react'
import {
  getAmendmentsHistory,
  getIntegrationStatuses,
  searchLegalSourcesDetailed,
  type ExternalLegalReference,
  type IntegrationStatusItem,
  type LegalAmendmentEntry,
  type LegalSearchFilters,
  type LegalSearchResult,
} from '@/lib/api-client'
import { createClient } from '@/lib/supabase/client'

const DOCUMENT_TYPES = [
  { value: 'constitution', label: 'Constitution' },
  { value: 'legislation', label: 'Legislation' },
  { value: 'regulation', label: 'Regulation' },
  { value: 'case_law', label: 'Case law' },
  { value: 'agency_guidance', label: 'Agency guidance' },
  { value: 'secondary_commentary', label: 'Commentary' },
]

const AUTHORITY_LEVELS = [
  { value: 'primary', label: 'Primary authority' },
  { value: 'institutional', label: 'Institutional source' },
  { value: 'secondary', label: 'Secondary source' },
]

type ResearchTab = 'search' | 'saved' | 'history' | 'compare' | 'amendments'

type SavedSearchRow = {
  id: string
  title: string
  query: string
  filters: Record<string, string> | null
  alert_enabled: boolean
  created_at: string
}

type ResearchHistoryRow = {
  id: string
  query: string
  mode: string
  result_count: number
  created_at: string
}

function sourceTypeLabel(value: string): string {
  return DOCUMENT_TYPES.find((type) => type.value === value)?.label ?? value
}

function authorityLabel(value: string): string {
  return AUTHORITY_LEVELS.find((authority) => authority.value === value)?.label ?? value
}

function SearchPageContent() {
  const searchParams = useSearchParams()
  const linkedQuery = searchParams.get('q')

  const [tab, setTab] = useState<ResearchTab>('search')
  const [query, setQuery] = useState(() => linkedQuery ?? '')
  const [results, setResults] = useState<LegalSearchResult[]>([])
  const [externalResults, setExternalResults] = useState<ExternalLegalReference[]>([])
  const [externalError, setExternalError] = useState<string | null>(null)
  const [includeExternal, setIncludeExternal] = useState(false)
  const [lawsAfricaStatus, setLawsAfricaStatus] = useState<IntegrationStatusItem | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [filters, setFilters] = useState<LegalSearchFilters>({
    jurisdiction: 'Nigeria',
  })

  const [savedSearches, setSavedSearches] = useState<SavedSearchRow[]>([])
  const [historyRows, setHistoryRows] = useState<ResearchHistoryRow[]>([])
  const [amendments, setAmendments] = useState<LegalAmendmentEntry[]>([])
  const [loadingAmendments, setLoadingAmendments] = useState(false)
  const [compareSelection, setCompareSelection] = useState<LegalSearchResult[]>([])

  const loadUserResearchData = useCallback(async () => {
    const supabase = createClient()
    const [savedRes, historyRes] = await Promise.allSettled([
      supabase
        .from('saved_searches')
        .select('id, title, query, filters, alert_enabled, created_at')
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('research_history')
        .select('id, query, mode, result_count, created_at')
        .order('created_at', { ascending: false })
        .limit(30),
    ])

    if (savedRes.status === 'fulfilled' && !savedRes.value.error && Array.isArray(savedRes.value.data)) {
      setSavedSearches(savedRes.value.data as SavedSearchRow[])
    }
    if (historyRes.status === 'fulfilled' && !historyRes.value.error && Array.isArray(historyRes.value.data)) {
      setHistoryRows(historyRes.value.data as ResearchHistoryRow[])
    }
  }, [])

  const runSearch = useCallback(
    async (value: string, activeFilters: LegalSearchFilters, withExternal: boolean) => {
      const trimmedQuery = value.trim()
      if (trimmedQuery.length < 2) return

      setLoading(true)
      setError(null)
      setExternalError(null)
      setStatusMessage(null)
      setSearched(true)
      setTab('search')
      try {
        const response = await searchLegalSourcesDetailed(trimmedQuery, 20, activeFilters, {
          includeExternal: withExternal,
        })
        setResults(response.results)
        setExternalResults(response.external_results ?? [])
        if (response.external_error) {
          setExternalError(response.external_error)
        }

        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (user) {
          await supabase.from('research_history').insert({
            user_id: user.id,
            query: trimmedQuery,
            mode: 'search',
            filters: activeFilters,
            result_count: response.results.length,
          })
          void loadUserResearchData()
        }
      } catch (searchError) {
        setResults([])
        setExternalResults([])
        setError(searchError instanceof Error ? searchError.message : 'Search failed')
      } finally {
        setLoading(false)
      }
    },
    [loadUserResearchData],
  )

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      void loadUserResearchData()
      getIntegrationStatuses()
        .then((statuses) => {
          if (active && statuses.laws_africa) {
            setLawsAfricaStatus(statuses.laws_africa)
          }
        })
        .catch(() => {})

      if (linkedQuery && linkedQuery.trim().length >= 2) {
        void runSearch(linkedQuery, { jurisdiction: 'Nigeria' }, false)
      }
    })
    return () => {
      active = false
    }
  }, [linkedQuery, loadUserResearchData, runSearch])

  async function handleOpenAmendments() {
    setTab('amendments')
    if (amendments.length > 0 || loadingAmendments) return
    setLoadingAmendments(true)
    try {
      setAmendments(await getAmendmentsHistory())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load amendments index.')
    } finally {
      setLoadingAmendments(false)
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void runSearch(query, filters, includeExternal && Boolean(lawsAfricaStatus?.configured))
  }

  function updateFilter(key: keyof LegalSearchFilters, value: string) {
    setFilters((current) => ({ ...current, [key]: value || undefined }))
  }

  async function handleSaveCurrentSearch() {
    const trimmed = query.trim()
    if (trimmed.length < 2) return
    setStatusMessage(null)
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return

    const { error: insertErr } = await supabase.from('saved_searches').insert({
      user_id: user.id,
      title: trimmed.slice(0, 160),
      query: trimmed,
      filters,
      alert_enabled: false,
    })
    if (insertErr) {
      setError(insertErr.message)
      return
    }
    setStatusMessage('Search saved to your research library.')
    void loadUserResearchData()
  }

  async function handleToggleAlert(row: SavedSearchRow) {
    const supabase = createClient()
    const { error: updateErr } = await supabase
      .from('saved_searches')
      .update({ alert_enabled: !row.alert_enabled })
      .eq('id', row.id)
    if (updateErr) {
      setError(updateErr.message)
      return
    }
    setSavedSearches((prev) =>
      prev.map((item) => (item.id === row.id ? { ...item, alert_enabled: !item.alert_enabled } : item)),
    )
  }

  async function handleDeleteSaved(id: string) {
    const supabase = createClient()
    const { error: deleteErr } = await supabase.from('saved_searches').delete().eq('id', id)
    if (deleteErr) {
      setError(deleteErr.message)
      return
    }
    setSavedSearches((prev) => prev.filter((item) => item.id !== id))
  }

  function toggleComparePassage(item: LegalSearchResult) {
    setCompareSelection((prev) => {
      const exists = prev.some((p) => p.chunk_id === item.chunk_id)
      if (exists) return prev.filter((p) => p.chunk_id !== item.chunk_id)
      if (prev.length >= 2) return [prev[1], item]
      return [...prev, item]
    })
  }

  function handleExportReport() {
    if (results.length === 0) return
    const lines: string[] = [
      `# LegalLens Research Report`,
      `Query: ${query}`,
      `Date: ${new Date().toISOString()}`,
      `Filters: jurisdiction=${filters.jurisdiction || 'all'}, type=${filters.documentType || 'all'}, authority=${filters.authorityLevel || 'all'}`,
      ``,
      `## Verified Passages (${results.length})`,
      ``,
    ]
    for (const item of results) {
      lines.push(`### ${item.source_title}: ${item.section_label}`)
      lines.push(`- Jurisdiction: ${item.jurisdiction}`)
      lines.push(`- Type: ${sourceTypeLabel(item.document_type)} | Authority: ${authorityLabel(item.authority_level)} | Status: ${item.status}`)
      if (item.source_url) lines.push(`- Source URL: ${item.source_url}`)
      lines.push(``)
      lines.push(item.text)
      lines.push(``)
    }
    if (externalResults.length > 0) {
      lines.push(`## Laws.Africa Reference Matches (${externalResults.length})`)
      lines.push(``)
      for (const ext of externalResults) {
        lines.push(`- **${ext.source_title}** (${ext.effective_date || 'date unknown'}): ${ext.source_url}`)
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `legallens-research-${Date.now()}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
          Legal research
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Find the exact Nigerian law you need.
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">
          Search verified statutes, compare sections side by side, and save queries you check often.
        </p>
      </header>

      {/* Hairline Tabs */}
      <div role="tablist" aria-label="Research workspace views" className="mb-6 flex flex-nowrap gap-4 overflow-x-auto border-b border-ink/10 text-xs">
        {[
          { id: 'search', label: 'Search corpus', Icon: Search },
          { id: 'saved', label: `Saved (${savedSearches.length})`, Icon: Bookmark },
          { id: 'history', label: `History (${historyRows.length})`, Icon: History },
          { id: 'compare', label: `Compare (${compareSelection.length}/2)`, Icon: GitCompareArrows },
          { id: 'amendments', label: 'Amendments & versions', Icon: Layers },
        ].map(({ id, label, Icon }) => {
          const active = tab === id
          return (
            <button
              key={id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => (id === 'amendments' ? void handleOpenAmendments() : setTab(id as ResearchTab))}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 pb-2.5 transition-colors ${
                active
                  ? 'border-ink font-semibold text-ink'
                  : 'border-transparent text-ink-400 hover:text-ink'
              }`}
            >
              <Icon size={13} />
              {label}
            </button>
          )
        })}
      </div>

      {error && <p role="alert" className="mb-5 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">{error}</p>}
      {statusMessage && <p className="mb-5 rounded-md border border-ink/15 bg-white p-3 text-sm text-ink">{statusMessage}</p>}

      {tab === 'search' && (
        <>
          <div className="mb-7 rounded-lg border border-ink/10 bg-white p-4 sm:p-5">
            <form onSubmit={handleSearch} className="flex flex-col gap-2.5 sm:flex-row">
              <label className="relative flex-1">
                <span className="sr-only">Search legal sources</span>
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search statutory terms (e.g. fair hearing, tenancy, NDPA 2023)"
                  className="min-h-10 w-full rounded-md border border-ink/15 bg-[#F8F7F4] py-2 pl-10 pr-3 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:bg-white focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={loading || query.trim().length < 2}
                className="min-h-10 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {loading ? 'Searching...' : 'Search Laws'}
              </button>
              <button
                type="button"
                disabled={query.trim().length < 2}
                onClick={() => void handleSaveCurrentSearch()}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Bookmark size={14} />
                Save
              </button>
            </form>

            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-ink/10 pt-4 md:grid-cols-3">
              <label className="text-xs font-medium text-ink-400">
                Jurisdiction
                <select
                  value={filters.jurisdiction ?? ''}
                  onChange={(event) => updateFilter('jurisdiction', event.target.value)}
                  className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-2.5 text-xs text-ink focus:border-brass focus:outline-none"
                >
                  <option value="">All jurisdictions</option>
                  <option value="Nigeria">Nigeria (Federal)</option>
                  <option value="Nigeria-Lagos">Lagos State, Nigeria</option>
                </select>
              </label>
              <label className="text-xs font-medium text-ink-400">
                Source type
                <select
                  value={filters.documentType ?? ''}
                  onChange={(event) => updateFilter('documentType', event.target.value)}
                  className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-2.5 text-xs text-ink focus:border-brass focus:outline-none"
                >
                  <option value="">All source types</option>
                  {DOCUMENT_TYPES.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-ink-400">
                Authority
                <select
                  value={filters.authorityLevel ?? ''}
                  onChange={(event) => updateFilter('authorityLevel', event.target.value)}
                  className="mt-1 min-h-9 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-2.5 text-xs text-ink focus:border-brass focus:outline-none"
                >
                  <option value="">All authority levels</option>
                  {AUTHORITY_LEVELS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runSearch(query, filters, includeExternal && Boolean(lawsAfricaStatus?.configured))}
                  disabled={loading || query.trim().length < 2}
                  className="rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
                >
                  Apply filters
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const clearedFilters: LegalSearchFilters = {}
                    setFilters(clearedFilters)
                    void runSearch(query, clearedFilters, includeExternal && Boolean(lawsAfricaStatus?.configured))
                  }}
                  disabled={loading || query.trim().length < 2}
                  className="rounded-md border border-ink/15 px-3 py-1.5 text-xs text-ink-400 hover:text-ink disabled:opacity-40"
                >
                  Clear filters
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-ink-400">
                <input
                  type="checkbox"
                  checked={includeExternal}
                  disabled={!lawsAfricaStatus?.configured}
                  onChange={(event) => setIncludeExternal(event.target.checked)}
                  className="rounded border-ink/25 text-ink focus:ring-brass disabled:opacity-40"
                />
                <Globe size={13} className="text-brass-600" />
                <span>
                  Laws.Africa API{' '}
                  {lawsAfricaStatus ? (lawsAfricaStatus.configured ? '(Configured)' : '(Not configured)') : ''}
                </span>
              </label>
            </div>
          </div>

          {searched && !loading && !error && results.length === 0 && (
            <p className="rounded-lg border border-ink/10 bg-white p-5 text-sm text-ink-400">
              No verified source passages matched that search and these filters. Broaden your filters or adjust terms.
            </p>
          )}

          {searched && !loading && !error && results.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-mono text-ink-400" role="status">
                {results.length} verified {results.length === 1 ? 'passage' : 'passages'}
              </p>
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
              >
                <Download size={13} /> Export report (.md)
              </button>
            </div>
          )}

          {loading && (
            <div role="status" aria-live="polite" className="space-y-3">
              <span className="sr-only">Searching legal sources</span>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className="skeleton-card rounded-lg border border-ink/10 bg-white p-5"
                  style={{ animationDelay: `${i * 120}ms` }}
                >
                  <div className="mb-3 h-3 w-1/3 rounded bg-ink/10" />
                  <div className="mb-2 h-3 w-full rounded bg-paper-200" />
                  <div className="h-3 w-4/5 rounded bg-paper-200" />
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            {results.map((result) => {
              const selectedForCompare = compareSelection.some((p) => p.chunk_id === result.chunk_id)
              return (
                <article
                  key={result.chunk_id}
                  className="rounded-lg border border-ink/10 border-l-2 border-l-brass bg-white p-5"
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-wide text-brass-600">
                      <span>{result.source_title}</span>
                      <span className="text-ink/20">/</span>
                      <span>{result.section_label}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleComparePassage(result)}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selectedForCompare
                          ? 'border-ink bg-ink text-white'
                          : 'border-ink/15 bg-white text-ink-400 hover:text-ink'
                      }`}
                    >
                      <GitCompareArrows size={12} />
                      {selectedForCompare ? 'Selected' : 'Compare'}
                    </button>
                  </div>
                  <div className="mb-3 flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-wide text-ink-400">
                    <span>{result.jurisdiction}</span>
                    <span>/</span>
                    <span>{sourceTypeLabel(result.document_type)}</span>
                    <span>/</span>
                    <span>{authorityLabel(result.authority_level)}</span>
                    <span>/</span>
                    <span className="text-ink-600">{result.status}</span>
                  </div>
                  <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">{result.text}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 pt-3">
                    {/^https?:\/\//i.test(result.source_url) ? (
                      <a
                        href={result.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-brass-600 underline underline-offset-2 hover:text-ink"
                      >
                        Open source document
                      </a>
                    ) : (
                      <span className="font-mono text-[11px] uppercase tracking-wide text-ink-400">
                        Local verified corpus copy
                      </span>
                    )}
                    <Link
                      href={`/dashboard/agents?agent=citation_verification&topic=${encodeURIComponent(`${result.source_title} ${result.section_label}`)}`}
                      className="text-xs font-medium text-brass-600 hover:text-ink"
                    >
                      Verify citation with Agent →
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>

          {externalError && (
            <p className="mt-5 rounded-md border border-brass/30 bg-white p-3 text-xs text-ink-400">
              Laws.Africa external query note: {externalError}
            </p>
          )}

          {externalResults.length > 0 && (
            <section className="mt-6 rounded-lg border border-ink/10 bg-white p-5">
              <h2 className="font-display text-lg font-medium text-ink">Laws.Africa external statute matches</h2>
              <p className="mt-1 text-xs text-ink-400">
                Retrieved live from Laws.Africa v3; verify statutory currency before relying on external summaries.
              </p>
              <ul className="mt-4 divide-y divide-ink/10">
                {externalResults.map((ext) => (
                  <li key={ext.external_id} className="py-3 text-sm">
                    <p className="font-medium text-ink">{ext.source_title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-400">
                      {ext.issuing_authority}{ext.effective_date ? `, ${ext.effective_date}` : ''}
                    </p>
                    {ext.excerpt && <p className="mt-1.5 text-xs leading-5 text-ink-400">{ext.excerpt}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === 'saved' && (
        <section className="rounded-lg border border-ink/10 bg-white">
          <div className="border-b border-ink/10 px-5 py-4">
            <h2 className="font-display text-lg font-medium text-ink">Saved research queries</h2>
            <p className="mt-0.5 text-xs text-ink-400">Re-run frequent statutory searches or toggle alerts.</p>
          </div>
          {savedSearches.length === 0 ? (
            <p className="px-5 py-5 text-sm text-ink-400">No saved searches yet.</p>
          ) : (
            <ul className="divide-y divide-ink/10">
              {savedSearches.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div>
                    <p className="text-sm font-medium text-ink">{row.title || row.query}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-400">
                      Saved {new Date(row.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleAlert(row)}
                      className={`rounded border px-2.5 py-1 text-xs font-medium ${
                        row.alert_enabled
                          ? 'border-brass bg-paper text-ink'
                          : 'border-ink/15 bg-white text-ink-400'
                      }`}
                    >
                      {row.alert_enabled ? 'Alerts on' : 'Alerts off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery(row.query)
                        void runSearch(row.query, row.filters ?? filters, false)
                      }}
                      className="rounded bg-ink px-3 py-1 text-xs font-medium text-white hover:bg-ink-600"
                    >
                      Run
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSaved(row.id)}
                      aria-label={`Delete saved search ${row.query}`}
                      className="rounded p-1.5 text-ink-400 hover:text-seal"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'history' && (
        <section className="rounded-lg border border-ink/10 bg-white">
          <div className="border-b border-ink/10 px-5 py-4">
            <h2 className="font-display text-lg font-medium text-ink">Research history</h2>
          </div>
          {historyRows.length === 0 ? (
            <p className="px-5 py-5 text-sm text-ink-400">No recorded searches yet.</p>
          ) : (
            <ul className="divide-y divide-ink/10">
              {historyRows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-ink">{row.query}</p>
                    <p className="font-mono text-[11px] text-ink-400">
                      {row.result_count} passages, {new Date(row.created_at).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery(row.query)
                      void runSearch(row.query, filters, false)
                    }}
                    className="rounded border border-ink/15 bg-white px-3 py-1 text-xs font-medium text-ink hover:bg-paper"
                  >
                    Re-run
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'compare' && (
        <section className="rounded-lg border border-ink/10 bg-white p-5">
          <div className="flex items-center justify-between gap-3 border-b border-ink/10 pb-3">
            <div>
              <h2 className="font-display text-lg font-medium text-ink">Compare legal provisions</h2>
              <p className="mt-0.5 text-xs text-ink-400">
                Select up to 2 passages from Search corpus to inspect side by side.
              </p>
            </div>
            {compareSelection.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareSelection([])}
                className="rounded border border-ink/15 px-3 py-1 text-xs text-ink-400 hover:text-ink"
              >
                Clear selection
              </button>
            )}
          </div>
          {compareSelection.length === 0 ? (
            <p className="py-5 text-sm text-ink-400">No passages selected yet.</p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {compareSelection.map((item) => (
                <article key={item.chunk_id} className="rounded-md border border-ink/10 bg-[#F8F7F4] p-4">
                  <p className="font-mono text-[11px] uppercase tracking-wide text-brass-600">
                    {item.source_title}, {item.section_label}
                  </p>
                  <p className="mt-1 font-mono text-[10px] uppercase text-ink-400">
                    {item.jurisdiction}, {sourceTypeLabel(item.document_type)}, {item.status}
                  </p>
                  <p className="mt-3 whitespace-pre-line break-words text-sm leading-6 text-ink">{item.text}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'amendments' && (
        <section className="rounded-lg border border-ink/10 bg-white">
          <div className="border-b border-ink/10 px-5 py-4">
            <h2 className="font-display text-lg font-medium text-ink">Amendments &amp; statutory currency</h2>
            <p className="mt-0.5 text-xs text-ink-400">
              Current, amended, and superseded versions across LegalLens&apos;s verified legal source registry.
            </p>
          </div>
          {loadingAmendments ? (
            <p className="px-5 py-5 text-sm text-ink-400">Loading amendment index...</p>
          ) : amendments.length === 0 ? (
            <p className="px-5 py-5 text-sm text-ink-400">No statutory version records are available right now.</p>
          ) : (
            <ul className="divide-y divide-ink/10">
              {amendments.map((entry) => (
                <li key={entry.version_id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
                  <div>
                    <p className="font-display text-sm font-medium text-ink">{entry.source_title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-400">
                      Version: {entry.version_label}, {entry.jurisdiction}
                      {entry.effective_date ? `, Effective: ${entry.effective_date}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
                        entry.status === 'current'
                          ? 'bg-ink text-white'
                          : 'bg-seal/15 text-seal'
                      }`}
                    >
                      {entry.status}
                    </span>
                    {/^https?:\/\//i.test(entry.source_url) && (
                      <a
                        href={entry.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-brass-600 underline underline-offset-2 hover:text-ink"
                      >
                        Source
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-6 py-12 text-sm text-ink-400">
          Loading legal research...
        </div>
      }
    >
      <SearchPageContent />
    </Suspense>
  )
}
