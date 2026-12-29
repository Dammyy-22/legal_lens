'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Activity,
  Bot,
  FileText,
  MessageSquare,
  RefreshCw,
  Scale,
  Sparkles,
  Users,
} from 'lucide-react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_SECONDARY,
  AdminKpiCard,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminStatusBadge,
} from '@/components/admin/AdminUi'

interface OverviewData {
  users: { total: number; total_is_capped: boolean; active_7d: number; active_30d: number; new_7d: number; suspended: number }
  usage: { conversations: number; documents: number; documents_failed: number; agent_runs: number; agent_runs_failed: number }
  corpus: { pending_review: number; verified_current: number }
  ai_30d: { requests: number; total_tokens: number; estimated_cost_usd: number; errors: number; avg_latency_ms: number | null }
  governance: { open_security_events: number; open_support_tickets: number; open_privacy_requests: number; pending_approvals: number }
  billing: { implemented: boolean; message: string }
  integrations: Record<string, { id: string; providerName: string; configured: boolean; zdrPolicy: string }>
  recent_audit: Array<{ id: string; actor_email: string | null; action: string; target_type: string; target_id: string | null; outcome: string; created_at: string }>
  generated_at: string
}

export default function AdminDashboardPage() {
  const { can } = useAdminAccess()
  const [data, setData] = useState<OverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await callAdmin<OverviewData>('dashboard.overview')
      setData(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load overview.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('dashboard.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  if (!can('dashboard.read')) return <AdminPermissionDenied permission="dashboard.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Operations Overview"
        title="Platform Dashboard"
        subtitle="Live counts aggregated directly from LegaLens databases and server-side integration checks. Zero fabricated metrics."
        actions={
          <button type="button" onClick={() => void load()} className={ADMIN_BTN_SECONDARY}>
            <RefreshCw size={13} aria-hidden="true" /> Refresh
          </button>
        }
      />

      {error && <AdminNotice type="error" message={error} onDismiss={() => setError(null)} />}
      {loading || !data ? (
        loading ? <AdminLoading /> : null
      ) : (
        <div className="space-y-6">
          <section>
            <h2 className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-400">
              User Statistics
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <AdminKpiCard
                label="Registered Users"
                value={data.users.total_is_capped ? `${data.users.total}+` : data.users.total}
                sub="Total auth accounts"
                icon={<Users size={15} aria-hidden="true" />}
              />
              <AdminKpiCard label="Active (7d)" value={data.users.active_7d} tone="good" sub="Recent sign-ins" />
              <AdminKpiCard label="Active (30d)" value={data.users.active_30d} tone="good" sub="Rolling 30 days" />
              <AdminKpiCard label="New (7d)" value={data.users.new_7d} sub="New registrations" />
              <AdminKpiCard
                label="Suspended"
                value={data.users.suspended}
                tone={data.users.suspended > 0 ? 'warn' : 'default'}
                sub="Banned accounts"
              />
            </div>
          </section>

          <section>
            <h2 className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-400">
              Platform &amp; AI Operations (30d)
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <AdminKpiCard
                label="Conversations"
                value={data.usage.conversations}
                sub="Saved user threads"
                icon={<MessageSquare size={15} aria-hidden="true" />}
              />
              <AdminKpiCard
                label="User Documents"
                value={data.usage.documents}
                sub={`${data.usage.documents_failed} failed`}
                tone={data.usage.documents_failed > 0 ? 'warn' : 'default'}
                icon={<FileText size={15} aria-hidden="true" />}
              />
              <AdminKpiCard
                label="Agent Executions"
                value={data.usage.agent_runs}
                sub={`${data.usage.agent_runs_failed} failed`}
                icon={<Bot size={15} aria-hidden="true" />}
              />
              <AdminKpiCard
                label="Verified Statutes"
                value={data.corpus.verified_current}
                sub={`${data.corpus.pending_review} pending review`}
                tone={data.corpus.pending_review > 0 ? 'warn' : 'good'}
                icon={<Scale size={15} aria-hidden="true" />}
              />
              <AdminKpiCard
                label="AI Requests (30d)"
                value={data.ai_30d.requests}
                sub={`${data.ai_30d.errors} errors`}
                tone={data.ai_30d.errors > 0 ? 'warn' : 'default'}
                icon={<Sparkles size={15} aria-hidden="true" />}
              />
              <AdminKpiCard
                label="Tokens Used (30d)"
                value={data.ai_30d.total_tokens.toLocaleString()}
                sub="Recorded telemetry"
              />
              <AdminKpiCard
                label="Est. AI Cost (30d)"
                value={`$${data.ai_30d.estimated_cost_usd.toFixed(4)}`}
                sub="Calculated from model table"
              />
              <AdminKpiCard
                label="Avg AI Latency"
                value={data.ai_30d.avg_latency_ms !== null ? `${data.ai_30d.avg_latency_ms} ms` : 'No data'}
                sub="Measured responses"
                icon={<Activity size={15} aria-hidden="true" />}
              />
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
              <h2 className="font-display text-base font-medium text-ink">Governance Queues</h2>
              <div className="mt-3 space-y-2 text-sm">
                <Link href="/admin/security" className="flex items-center justify-between gap-2 rounded-md bg-[#F8F7F4] px-3 py-2 hover:bg-paper">
                  <span>Open security events</span>
                  <AdminPill tone={data.governance.open_security_events > 0 ? 'risk' : 'ok'}>
                    {data.governance.open_security_events}
                  </AdminPill>
                </Link>
                <Link href="/admin/approvals" className="flex items-center justify-between gap-2 rounded-md bg-[#F8F7F4] px-3 py-2 hover:bg-paper">
                  <span>Pending approvals</span>
                  <AdminPill tone={data.governance.pending_approvals > 0 ? 'warn' : 'ok'}>
                    {data.governance.pending_approvals}
                  </AdminPill>
                </Link>
                <Link href="/admin/support" className="flex items-center justify-between gap-2 rounded-md bg-[#F8F7F4] px-3 py-2 hover:bg-paper">
                  <span>Open support tickets</span>
                  <AdminPill tone="neutral">{data.governance.open_support_tickets}</AdminPill>
                </Link>
                <Link href="/admin/privacy-compliance" className="flex items-center justify-between gap-2 rounded-md bg-[#F8F7F4] px-3 py-2 hover:bg-paper">
                  <span>Open NDPA requests</span>
                  <AdminPill tone="neutral">{data.governance.open_privacy_requests}</AdminPill>
                </Link>
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-medium text-ink">Integration Readiness</h2>
                <Link href="/admin/system-health" className="shrink-0 text-xs font-medium text-brass-600 hover:underline">
                  Run checks
                </Link>
              </div>
              <p className="mt-1 text-[11px] text-ink-400">
                Secret presence only. Run live probes on System Health before treating a service as operational.
              </p>
              <div className="mt-3 space-y-2 text-xs">
                {Object.values(data.integrations).map((item) => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#F8F7F4] px-3 py-2">
                    <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{item.providerName}</span>
                    <AdminStatusBadge
                      status={item.configured ? 'unknown' : 'unavailable'}
                      label={item.configured ? 'Key set · Unprobed' : 'Missing key'}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-3 rounded-md border border-brass/30 bg-paper/70 p-2.5 text-[11px] text-ink-400">
                <strong className="text-ink">Billing:</strong> {data.billing.message}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-medium text-ink">Recent Admin Activity</h2>
                <Link href="/admin/audit-logs" className="shrink-0 text-xs font-medium text-brass-600 hover:underline">
                  View all
                </Link>
              </div>
              {data.recent_audit.length === 0 ? (
                <p className="mt-3 text-xs text-ink-400">No administrative actions recorded yet.</p>
              ) : (
                <ul className="mt-3 space-y-2.5 text-xs">
                  {data.recent_audit.map((ev) => (
                    <li key={ev.id} className="min-w-0 border-l-2 border-brass/50 pl-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 font-mono font-medium text-ink [overflow-wrap:anywhere]">{ev.action}</span>
                        <AdminPill tone={ev.outcome === 'success' ? 'ok' : 'risk'}>{ev.outcome}</AdminPill>
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-400 [overflow-wrap:anywhere]">
                        {ev.actor_email ?? 'system'} · {formatAdminDate(ev.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <p className="text-right font-mono text-[10px] text-ink-400 tabular-nums">
            Generated {formatAdminDate(data.generated_at)}
          </p>
        </div>
      )}
    </div>
  )
}
