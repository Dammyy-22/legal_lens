'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_SELECT_CLASS,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface SecurityEventRow {
  id: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  event_type: string
  actor_id: string | null
  target_resource: string | null
  source_ip_masked: string | null
  action_attempted: string
  outcome: string
  investigation_status: string
  resolution_notes: string | null
  created_at: string
}

export default function AdminSecurityPage() {
  const { can } = useAdminAccess()
  const [events, setEvents] = useState<SecurityEventRow[]>([])
  const [mfaEnforced, setMfaEnforced] = useState(false)
  const [severity, setSeverity] = useState('all')
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ events: SecurityEventRow[]; mfa_enforced: boolean }>('security.events.list', {
        severity,
        status,
      })
      setEvents(res.events)
      setMfaEnforced(res.mfa_enforced)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load security events.' })
    } finally {
      setLoading(false)
    }
  }, [severity, status])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('security.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function updateStatus(id: string, nextStatus: string) {
    try {
      await callAdmin('security.events.update', { id, investigation_status: nextStatus, resolution_notes: `Marked ${nextStatus}` })
      setNotice({ type: 'success', text: `Security event marked ${nextStatus}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' })
    }
  }

  if (!can('security.read')) return <AdminPermissionDenied permission="security.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Threat & Access Monitoring"
        title="Security Centre"
        subtitle="Centralized view of blocked admin attempts, account suspensions, private document inspections, and MFA enforcement posture."
        actions={
          <AdminPill tone={mfaEnforced ? 'ok' : 'warn'}>
            {mfaEnforced ? 'Admin MFA enforced' : 'Admin MFA optional (enable in Settings)'}
          </AdminPill>
        }
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="mb-4 flex flex-wrap gap-2">
        <label htmlFor="sec-severity" className="sr-only">Filter by severity</label>
        <select id="sec-severity" value={severity} onChange={(e) => setSeverity(e.target.value)} className={ADMIN_SELECT_CLASS}>
          <option value="all">All severities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <label htmlFor="sec-status" className="sr-only">Filter by status</label>
        <select id="sec-status" value={status} onChange={(e) => setStatus(e.target.value)} className={ADMIN_SELECT_CLASS}>
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="investigating">Investigating</option>
          <option value="resolved">Resolved</option>
          <option value="false_positive">False positive</option>
        </select>
      </div>

      {loading ? (
        <AdminLoading />
      ) : events.length === 0 ? (
        <AdminEmpty title="No security events match" body="Denied admin requests, suspensions, and sensitive inspections will appear here automatically." />
      ) : (
        <AdminTableWrap title="Security Events" count={events.length}>
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
              <tr>
                <th className="px-3 py-2.5">Severity</th>
                <th className="px-3 py-2.5">Event / Action</th>
                <th className="px-3 py-2.5">Target / IP (masked)</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Timestamp</th>
                {can('security.manage') && <th className="px-3 py-2.5 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-paper/40">
                  <td className="px-3 py-2.5">
                    <AdminPill tone={ev.severity === 'critical' || ev.severity === 'high' ? 'risk' : ev.severity === 'medium' ? 'warn' : 'neutral'}>
                      {ev.severity}
                    </AdminPill>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-mono font-medium text-ink [overflow-wrap:anywhere]">{ev.event_type}</p>
                    <p className="text-[11px] text-ink-400 [overflow-wrap:anywhere]">{ev.action_attempted} · {ev.outcome}</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[10.5px] text-ink-400 [overflow-wrap:anywhere]">
                    <div>{ev.target_resource ?? '—'}</div>
                    <div>{ev.source_ip_masked ?? '—'}</div>
                  </td>
                  <td className="px-3 py-2.5"><AdminPill tone={ev.investigation_status === 'resolved' ? 'ok' : 'warn'}>{ev.investigation_status}</AdminPill></td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(ev.created_at)}</td>
                  {can('security.manage') && (
                    <td className="px-3 py-2.5 text-right">
                      <select
                        aria-label={`Update status for ${ev.event_type}`}
                        value={ev.investigation_status}
                        onChange={(e) => void updateStatus(ev.id, e.target.value)}
                        className="h-8 rounded border border-ink/15 bg-white px-2 text-[11px] focus:border-brass focus:outline-none"
                      >
                        <option value="open">Open</option>
                        <option value="investigating">Investigating</option>
                        <option value="resolved">Resolved</option>
                        <option value="false_positive">False positive</option>
                      </select>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </AdminTableWrap>
      )}
    </div>
  )
}
