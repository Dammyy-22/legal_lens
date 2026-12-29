'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  AdminKpiCard,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
} from '@/components/admin/AdminUi'

interface AnalyticsData {
  window_days: number
  by_feature: Record<string, number>
  by_language: Record<string, number>
  by_doc_type: Record<string, number>
  by_agent: Record<string, number>
  totals: { ai_events: number; agent_runs: number; conversations: number; documents: number }
}

function BreakdownCard({ title, entries }: { title: string; entries: Record<string, number> }) {
  const rows = Object.entries(entries).sort((a, b) => b[1] - a[1])
  const max = rows[0]?.[1] ?? 1
  return (
    <div className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
      <h2 className="font-display text-base font-medium text-ink">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-xs text-ink-400">No events recorded in the last 30 days.</p>
      ) : (
        <div className="mt-3 space-y-2.5">
          {rows.map(([key, count]) => (
            <div key={key} className="min-w-0">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="min-w-0 font-mono text-ink [overflow-wrap:anywhere]">{key}</span>
                <span className="shrink-0 font-medium text-ink-400 tabular-nums">{count.toLocaleString()}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper">
                <div
                  className="h-full rounded-full bg-ink transition-[width] duration-300"
                  style={{ width: `${Math.max(4, Math.round((count / max) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function AdminAnalyticsPage() {
  const { can } = useAdminAccess()
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<AnalyticsData>('analytics.overview')
      setData(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('analytics.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  if (!can('analytics.read')) return <AdminPermissionDenied permission="analytics.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Usage Telemetry"
        title="Platform Analytics (30 Days)"
        subtitle="Aggregated feature adoption, language distribution, document formats, and agent activity from real database telemetry."
      />

      {error && <AdminNotice type="error" message={error} onDismiss={() => setError(null)} />}

      {loading || !data ? (
        loading ? <AdminLoading /> : null
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AdminKpiCard label="AI Events (30d)" value={data.totals.ai_events.toLocaleString()} />
            <AdminKpiCard label="Conversations (30d)" value={data.totals.conversations.toLocaleString()} />
            <AdminKpiCard label="Documents (30d)" value={data.totals.documents.toLocaleString()} />
            <AdminKpiCard label="Agent Runs (30d)" value={data.totals.agent_runs.toLocaleString()} />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <BreakdownCard title="AI Usage by Feature" entries={data.by_feature} />
            <BreakdownCard title="Conversations by Language" entries={data.by_language} />
            <BreakdownCard title="Agent Runs by Type" entries={data.by_agent} />
            <BreakdownCard title="Uploaded Documents by MIME" entries={data.by_doc_type} />
          </div>
        </div>
      )}
    </div>
  )
}
