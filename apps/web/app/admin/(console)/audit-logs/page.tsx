'use client'

import { useCallback, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface AuditEventRow {
  id: string
  actor_email: string | null
  actor_roles: string[]
  action: string
  target_type: string
  target_id: string | null
  outcome: string
  reason: string | null
  request_id: string | null
  created_at: string
}

export default function AdminAuditLogsPage() {
  const { can } = useAdminAccess()
  const [events, setEvents] = useState<AuditEventRow[]>([])
  const [actionFilter, setActionFilter] = useState('')
  const [outcome, setOutcome] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await callAdmin<{ events: AuditEventRow[] }>('audit.list', {
        action_filter: actionFilter,
        outcome,
      })
      setEvents(res.events)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs.')
    } finally {
      setLoading(false)
    }
  }, [actionFilter, outcome])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('audit_logs.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  if (!can('audit_logs.read')) return <AdminPermissionDenied permission="audit_logs.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Immutable Ledger"
        title="Audit Logs"
        subtitle="Append-only record of administrative actions, denied access attempts, role changes, broadcasts, and settings updates. Database triggers block UPDATE and DELETE."
      />

      {error && <AdminNotice type="error" message={error} onDismiss={() => setError(null)} />}

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-ink/10 bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <label htmlFor="audit-action-filter" className="sr-only">Filter by action</label>
          <input
            id="audit-action-filter"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action (e.g. roles.assign, users.suspend)..."
            className={`${ADMIN_INPUT_CLASS} pl-8 text-xs`}
          />
        </div>
        <label htmlFor="audit-outcome-filter" className="sr-only">Filter by outcome</label>
        <select id="audit-outcome-filter" value={outcome} onChange={(e) => setOutcome(e.target.value)} className={ADMIN_SELECT_CLASS}>
          <option value="all">All outcomes</option>
          <option value="success">Success</option>
          <option value="denied">Denied</option>
          <option value="failure">Failure</option>
        </select>
        <button type="button" onClick={() => void load()} className={ADMIN_BTN_PRIMARY}>
          Filter
        </button>
      </div>

      {loading ? (
        <AdminLoading />
      ) : events.length === 0 ? (
        <AdminEmpty title="No audit events found" body="Administrative actions will be recorded automatically here." />
      ) : (
        <AdminTableWrap title="Audit Events" count={events.length}>
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
              <tr>
                <th className="px-3 py-2.5">Time</th>
                <th className="px-3 py-2.5">Actor</th>
                <th className="px-3 py-2.5">Action &amp; Target</th>
                <th className="px-3 py-2.5">Outcome</th>
                <th className="px-3 py-2.5">Reason / Correlation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-paper/40">
                  <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(ev.created_at)}</td>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-ink [overflow-wrap:anywhere]">{ev.actor_email ?? 'unknown'}</p>
                    <p className="font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">{ev.actor_roles.join(', ') || 'none'}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-mono font-medium text-ink [overflow-wrap:anywhere]">{ev.action}</p>
                    <p className="font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">{ev.target_type}{ev.target_id ? `: ${ev.target_id}` : ''}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <AdminPill tone={ev.outcome === 'success' ? 'ok' : ev.outcome === 'denied' ? 'warn' : 'risk'}>{ev.outcome}</AdminPill>
                  </td>
                  <td className="max-w-[260px] px-3 py-2.5">
                    <p className="text-ink [overflow-wrap:anywhere]">{ev.reason ?? '—'}</p>
                    {ev.request_id && <p className="mt-0.5 font-mono text-[9.5px] text-ink-400 [overflow-wrap:anywhere]">{ev.request_id}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdminTableWrap>
      )}
    </div>
  )
}
