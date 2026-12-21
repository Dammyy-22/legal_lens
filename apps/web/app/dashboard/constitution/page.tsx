'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { EditorialBanner } from '@/components/EditorialBanner'
import { getConstitution, type LegalSearchResult } from '@/lib/api-client'
import { formatLegalText } from '@/lib/legal-text-formatting'

export default function ConstitutionPage() {
  const [passages, setPassages] = useState<LegalSearchResult[]>([])
  const [query, setQuery] = useState('')
  const [openChapters, setOpenChapters] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getConstitution()
      .then((results) => {
        setPassages(results)
        if (results[0]) setOpenChapters(new Set([results[0].section_label]))
      })
      .catch((loadError) =>
        setError(loadError instanceof Error ? loadError.message : 'Constitution load failed'),
      )
      .finally(() => setLoading(false))
  }, [])

  const normalizedQuery = query.trim().toLowerCase()
  const metadataMatches = normalizedQuery
    ? passages.filter((passage) =>
        `${passage.source_title} ${passage.section_label} ${passage.section_heading ?? ''}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : []
  const filteredPassages = normalizedQuery
    ? (metadataMatches.length > 0 ? metadataMatches : passages).filter((passage) =>
        `${passage.source_title} ${passage.section_label} ${passage.section_heading ?? ''} ${passage.text}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : passages

  const chapters = Array.from(
    filteredPassages.reduce((groups, passage) => {
      const key = passage.section_label || 'Unlabelled section'
      const group = groups.get(key) ?? []
      group.push(passage)
      groups.set(key, group)
      return groups
    }, new Map<string, LegalSearchResult[]>()),
  )

  function toggleChapter(label: string) {
    setOpenChapters((current) => {
      const next = new Set(current)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <EditorialBanner
        imageKey="courthouseStone"
        eyebrow="Primary constitutional text"
        title="Read the 1999 Constitution directly."
        subtitle="Browse verified chapters and check the exact wording without guesswork."
        priority
      />

      <div className="relative mb-6">
        <label htmlFor="constitution-filter" className="sr-only">
          Filter chapters or constitutional topics
        </label>
        <Search size={16} aria-hidden="true" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          id="constitution-filter"
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter chapters or constitutional topics"
          className="min-h-10 w-full rounded-md border border-ink/15 bg-white py-2 pl-10 pr-4 text-base text-ink placeholder:text-ink-400 focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
        />
      </div>

      {loading && <p className="text-sm text-ink-400">Loading verified constitutional passages...</p>}
      {error && <p role="alert" className="rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">{error}</p>}
      {!loading && !error && passages.length === 0 && (
        <p className="text-sm text-ink-400">No verified Constitution version is published yet.</p>
      )}
      {!loading && !error && passages.length > 0 && chapters.length === 0 && (
        <p className="text-sm text-ink-400">No constitutional passage matches “{query}”.</p>
      )}

      <div className="divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white">
        {chapters.map(([label, chapterPassages]) => {
          const isOpen = openChapters.has(label) || Boolean(normalizedQuery)
          const heading = chapterPassages[0]?.section_heading
          return (
            <section key={label}>
              <button
                type="button"
                onClick={() => toggleChapter(label)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-paper/40"
              >
                <span>
                  <span className="block font-display text-base font-medium text-ink">{label}</span>
                  {heading && <span className="mt-0.5 block text-xs text-ink-400">{heading}</span>}
                </span>
                <ChevronDown
                  size={18}
                  className={`shrink-0 text-brass-600 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {isOpen && (
                <div className="space-y-5 border-t border-ink/10 bg-[#F8F7F4]/60 px-5 py-5">
                  {chapterPassages.map((passage) => (
                    <article key={passage.chunk_id} className="space-y-3">
 <p className="font-mono text-[10px] text-ink-400">
                        Verified transcription, wording preserved
                      </p>
                      <div className="space-y-3 text-sm">
                        {formatLegalText(passage.text).map((block, index) => {
                          if (block.kind === 'chapter') {
                            return (
                              <h3 key={index} className="font-display text-lg font-medium text-ink">
                                {block.text}
                              </h3>
                            )
                          }
                          if (block.kind === 'part') {
                            return (
                              <h4 key={index} className="pt-2 font-semibold text-ink">
                                {block.text}
                              </h4>
                            )
                          }
                          if (block.kind === 'provision') {
                            return (
                              <p key={index} className="border-l-2 border-brass/50 pl-4 leading-7 text-ink">
                                {block.text}
                              </p>
                            )
                          }
                          return (
                            <p key={index} className="leading-7 text-ink">
                              {block.text}
                            </p>
                          )
                        })}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )
        })}
      </div>

      <p className="mt-6 text-xs text-ink-400">
        Only versions explicitly marked verified and current appear in this reader.
      </p>
    </div>
  )
}
