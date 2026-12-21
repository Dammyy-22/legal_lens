'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

interface PendingVersion {
  id: string
  version_label: string
  status: string
  processing_status: string
  source_id: string
  source_title: string
  source_url: string
}

interface SectionPreview {
  id: string
  label: string
  heading: string | null
  order_index: number
  text: string
}

export default function AdminCorpusReview() {
  const [versions, setVersions] = useState<PendingVersion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [sections, setSections] = useState<Record<string, SectionPreview[]>>({})
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({})
  const [verifying, setVerifying] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [verifiedCount, setVerifiedCount] = useState(0)

  const loadPending = useCallback(async () => {
    setLoading(true)
    setError('')
    const supabase = createClient()

    // RLS's admin policy allows this SELECT to return unverified rows only because
    // the calling user's app_metadata.role is 'admin' — a non-admin running this
    // exact query gets 0 rows, verified directly against Postgres before this UI
    // was built.
    const { data, error: versionsError } = await supabase
      .from('legal_source_versions')
      .select('id, version_label, status, processing_status, source_id')
      .eq('verified', false)
      .neq('status', 'rejected')
      .order('id')

    if (versionsError) {
      setError(versionsError.message)
      setLoading(false)
      return
    }

    const sourceIds = [...new Set((data ?? []).map((v) => v.source_id))]
    const { data: sources } = await supabase
      .from('legal_sources')
      .select('id, title, source_url')
      .in('id', sourceIds.length > 0 ? sourceIds : ['00000000-0000-0000-0000-000000000000'])

    const sourceById = new Map((sources ?? []).map((s) => [s.id, s]))

    setVersions(
      (data ?? []).map((v) => ({
        ...v,
        source_title: sourceById.get(v.source_id)?.title ?? 'Unknown source',
        source_url: sourceById.get(v.source_id)?.source_url ?? '',
      }))
    )
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadPending()
    })
    return () => {
      active = false
    }
  }, [loadPending])

  async function toggleExpand(versionId: string) {
    if (expanded === versionId) {
      setExpanded(null)
      return
    }
    setExpanded(versionId)
    if (!sections[versionId]) {
      const supabase = createClient()
      const { data, error: sectionsError } = await supabase
        .from('legal_sections')
        .select('id, label, heading, order_index, text')
        .eq('version_id', versionId)
        .order('order_index')

      if (!sectionsError) {
        setSections((prev) => ({ ...prev, [versionId]: data ?? [] }))
      }
    }
  }

  async function handleReview(versionId: string, decision: 'verify' | 'reject') {
    const confirmationText =
      decision === 'verify'
        ? 'Confirm you have read this content and believe it is an accurate, correctly attributed extract before verifying. Verified content becomes available to all users immediately.'
        : 'Reject this version? It will remain hidden from the app and the reviewer notes will be stored for traceability.'

    if (!confirm(confirmationText)) {
      return
    }

    const reviewer = reviewNotes[versionId]?.trim() ?? ''
    if (decision === 'verify') {
      setVerifying(versionId)
    } else {
      setRejecting(versionId)
    }

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    const { error: updateError } = await supabase
      .from('legal_source_versions')
      .update({
        verified: decision === 'verify',
        status: decision === 'verify' ? 'current' : 'rejected',
        review_notes: reviewer || null,
        reviewed_by: user?.email ?? user?.id,
        reviewed_at: new Date().toISOString(),
        verified_by: decision === 'verify' ? (user?.email ?? user?.id) : null,
        verified_at: decision === 'verify' ? new Date().toISOString() : null,
      })
      .eq('id', versionId)

    if (decision === 'verify') {
      setVerifying(null)
    } else {
      setRejecting(null)
    }

    if (updateError) {
      setError(updateError.message)
      return
    }

    if (decision === 'verify') {
      setVerifiedCount((n) => n + 1)
    }
    setVersions((prev) => prev.filter((v) => v.id !== versionId))
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
 <p className="flex items-center gap-1.5 font-mono text-[11px] text-brass-600">
          <ShieldCheck size={14} /> Administration
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Corpus verification queue
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">
          Ingested legislation and judgments remain hidden by Postgres Row Level Security until reviewed and published here.
        </p>
      </header>

      {error && (
        <div role="alert" className="mb-5 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {error}
        </div>
      )}

      {loading && <p className="text-sm text-ink-400">Loading pending corpus versions...</p>}

      {!loading && versions.length === 0 && (
        <div className="rounded-lg border border-ink/10 bg-white p-8 text-center text-sm text-ink-400">
          Nothing pending review right now.
        </div>
      )}

      <div className="divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white">
        {versions.map((v) => (
          <div key={v.id}>
            <button
              onClick={() => toggleExpand(v.id)}
              className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-paper/40"
            >
              <div className="flex min-w-0 items-center gap-3">
                {expanded === v.id ? (
                  <ChevronDown size={16} className="shrink-0 text-ink-400" />
                ) : (
                  <ChevronRight size={16} className="shrink-0 text-ink-400" />
                )}
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-medium text-ink">{v.source_title}</p>
                  <p className="truncate font-mono text-xs text-ink-400">
                    {v.version_label}, {v.processing_status}
                    {v.source_url && !v.source_url.startsWith('http') ? ', local corpus copy' : ''}
                  </p>
                </div>
              </div>
 <span className="ml-3 shrink-0 rounded border border-seal/30 px-2 py-0.5 font-mono text-[10px] text-seal">
                Unverified
              </span>
            </button>

            {expanded === v.id && (
              <div className="space-y-4 border-t border-ink/10 bg-[#F8F7F4]/60 px-5 py-4">
                {!sections[v.id] && <p className="text-sm text-ink-400">Loading sections...</p>}
                {sections[v.id]?.map((s) => (
                  <div key={s.id} className="rounded-md border border-ink/10 bg-white p-4">
 <p className="mb-2 font-mono text-xs text-brass-600">
                      {s.label}
                      {s.heading ? `: ${s.heading}` : ''}
                    </p>
                    <p className="max-h-64 overflow-y-auto whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                      {s.text.slice(0, 2000)}
                      {s.text.length > 2000 ? '...' : ''}
                    </p>
                  </div>
                ))}

                <div className="space-y-3">
                  <label htmlFor={`review-notes-${v.id}`} className="block font-mono text-xs text-ink-400">
                    Reviewer notes
                  </label>
                  <textarea
                    id={`review-notes-${v.id}`}
                    value={reviewNotes[v.id] ?? ''}
                    onChange={(event) =>
                      setReviewNotes((prev) => ({
                        ...prev,
                        [v.id]: event.target.value,
                      }))
                    }
                    rows={3}
                    placeholder="Record what was checked and any discrepancy noted."
                    className="w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-base text-ink placeholder:text-ink-400 focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
                  />
                  <div className="flex flex-wrap gap-3">
                    <button
                      onClick={() => handleReview(v.id, 'verify')}
                      disabled={verifying === v.id || rejecting === v.id}
                      className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
                    >
                      <CheckCircle2 size={15} />
                      {verifying === v.id ? 'Verifying...' : 'Verify and publish'}
                    </button>
                    <button
                      onClick={() => handleReview(v.id, 'reject')}
                      disabled={rejecting === v.id || verifying === v.id}
                      className="rounded-md border border-seal/30 px-4 py-2 text-xs font-medium text-seal transition-colors hover:bg-seal/5 disabled:opacity-50"
                    >
                      {rejecting === v.id ? 'Rejecting...' : 'Reject and note'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {verifiedCount > 0 && (
        <p className="mt-5 text-xs text-ink-400">Verified {verifiedCount} item(s) this session.</p>
      )}
    </div>
  )
}
