'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface BackupLogRow {
  id: string
  backup_label: string
  backup_type: string
  status: string
  rpo_minutes: number | null
  rto_minutes: number | null
  notes: string | null
  verified_at: string
}

export default function AdminBackupRecoveryPage() {
  const { can } = useAdminAccess()
  const [logs, setLogs] = useState<BackupLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [label, setLabel] = useState('')
  const [type, setType] = useState('scheduled')
  const [status, setStatus] = useState('verified')
  const [notes, setNotes] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ logs: BackupLogRow[] }>('backups.list')
      setLogs(res.logs)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load backup logs.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('backups.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleRecord(e: React.FormEvent) {
    e.preventDefault()
    try {
      await callAdmin('backups.record', { backup_label: label, backup_type: type, status, notes })
      setLabel(''); setNotes('')
      setNotice({ type: 'success', text: 'Backup verification entry logged.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Record failed.' })
    }
  }

  if (!can('backups.read')) return <AdminPermissionDenied permission="backups.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Disaster Recovery"
        title="Backup & Recovery"
        subtitle="Audit backup verification drills and proposed RTO/RPO targets. Automated production restores are intentionally disabled in the web UI and require separate high-privilege infrastructure access."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-ink/10 bg-white p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-brass-600">Proposed RPO Target</p>
          <p className="mt-1 font-display text-xl font-medium text-ink tabular-nums">≤ 24 hours (daily)</p>
          <p className="text-[11px] text-ink-400">Upgrade to PITR for ≤ 5 min RPO</p>
        </div>
        <div className="rounded-lg border border-ink/10 bg-white p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-brass-600">Proposed RTO Target</p>
          <p className="mt-1 font-display text-xl font-medium text-ink tabular-nums">≤ 4 hours</p>
          <p className="text-[11px] text-ink-400">Requires quarterly restore drill</p>
        </div>
        <div className="rounded-lg border border-brass/35 bg-paper/70 p-4 text-xs leading-relaxed text-ink-400">
          <strong className="text-ink">Safety Control:</strong> Direct backup deletion and production database restore are blocked from this console.
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-4 ${can('backups.manage') ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div className="min-w-0">
          {loading ? (
            <AdminLoading />
          ) : logs.length === 0 ? (
            <AdminEmpty title="No backup verification entries yet" body="Record scheduled backup checks and restore drills after verifying backups in your hosting dashboard." />
          ) : (
            <AdminTableWrap title="Verification History" count={logs.length}>
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                  <tr>
                    <th className="px-3 py-2.5">Label</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Verified At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-paper/40">
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-ink [overflow-wrap:anywhere]">{l.backup_label}</p>
                        {l.notes && <p className="text-[11px] text-ink-400 [overflow-wrap:anywhere]">{l.notes}</p>}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[10.5px]">{l.backup_type}</td>
                      <td className="px-3 py-2.5"><AdminPill tone={l.status === 'verified' ? 'ok' : l.status === 'warning' ? 'warn' : 'risk'}>{l.status}</AdminPill></td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(l.verified_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableWrap>
          )}
        </div>

        {can('backups.manage') && (
          <form onSubmit={handleRecord} className="h-fit min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
            <h2 className="font-display text-base font-medium text-ink">Record Verification</h2>
            <div>
              <label htmlFor="backup-label" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Backup label</label>
              <input id="backup-label" value={label} onChange={(e) => setLabel(e.target.value)} required placeholder="e.g. prod-2026-12-29-daily" className={`${ADMIN_INPUT_CLASS} font-mono text-xs`} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="backup-type" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Type</label>
                <select id="backup-type" value={type} onChange={(e) => setType(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
                  <option value="scheduled">Scheduled</option>
                  <option value="manual">Manual</option>
                  <option value="pitr_check">PITR check</option>
                  <option value="restore_drill">Restore drill</option>
                </select>
              </div>
              <div>
                <label htmlFor="backup-status" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Status</label>
                <select id="backup-status" value={status} onChange={(e) => setStatus(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
                  <option value="verified">Verified</option>
                  <option value="warning">Warning</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="backup-notes" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Notes</label>
              <textarea id="backup-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Verification details (no credentials)..." className={ADMIN_TEXTAREA_CLASS} />
            </div>
            <button type="submit" className={`${ADMIN_BTN_PRIMARY} w-full`}>Log verification</button>
          </form>
        )}
      </div>
    </div>
  )
}
