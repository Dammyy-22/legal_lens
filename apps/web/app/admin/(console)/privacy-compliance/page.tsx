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
} from '@/components/admin/AdminUi'

interface PrivacyRequestRow {
  id: string
  requester_email: string | null
  request_type: string
  status: string
  due_date: string | null
  summary: string
  created_at: string
}

export default function AdminPrivacyCompliancePage() {
  const { can } = useAdminAccess()
  const [requests, setRequests] = useState<PrivacyRequestRow[]>([])
  const [consents, setConsents] = useState<Record<string, { granted: number; withdrawn: number }>>({})
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [reqType, setReqType] = useState('access')
  const [email, setEmail] = useState('')
  const [summary, setSummary] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [pRes, cRes] = await Promise.all([
        callAdmin<{ requests: PrivacyRequestRow[] }>('privacy.list'),
        callAdmin<{ consents: Record<string, { granted: number; withdrawn: number }> }>('privacy.consents.summary'),
      ])
      setRequests(pRes.requests)
      setConsents(cRes.consents)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load privacy queue.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('privacy_requests.manage')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      await callAdmin('privacy.create', { request_type: reqType, requester_email: email || undefined, summary })
      setEmail(''); setSummary('')
      setNotice({ type: 'success', text: 'NDPA privacy request logged.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Create failed.' })
    }
  }

  async function updateStatus(id: string, status: string) {
    try {
      await callAdmin('privacy.update', { id, status })
      setNotice({ type: 'success', text: `Request updated to ${status}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' })
    }
  }

  if (!can('privacy_requests.manage')) return <AdminPermissionDenied permission="privacy_requests.manage" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="NDPA 2023 Governance"
        title="Privacy & Compliance"
        subtitle="Manage data-subject access, export, deletion, correction, complaint, and incident records. Operational workflows do not constitute formal legal certification."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {Object.entries(consents).length === 0 ? (
          <div className="col-span-full rounded-lg border border-ink/10 bg-white p-4 text-xs text-ink-400">
            No user consent ledger events recorded yet.
          </div>
        ) : Object.entries(consents).map(([purpose, stats]) => (
          <div key={purpose} className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-brass-600 [overflow-wrap:anywhere]">{purpose}</p>
            <p className="mt-1 text-sm text-ink tabular-nums"><strong>{stats.granted}</strong> granted · <strong>{stats.withdrawn}</strong> withdrawn</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {loading ? (
            <AdminLoading />
          ) : requests.length === 0 ? (
            <AdminEmpty title="No privacy requests logged" body="Data-subject requests and incidents appear here for tracked resolution." />
          ) : (
            <div className="space-y-3">
              {requests.map((r) => (
                <div key={r.id} className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium text-ink [overflow-wrap:anywhere]">{r.request_type.toUpperCase()} · {r.requester_email ?? 'Account user'}</p>
                      <p className="text-[11px] text-ink-400 tabular-nums">{formatAdminDate(r.created_at)}</p>
                    </div>
                    <AdminPill tone={r.status === 'completed' ? 'ok' : r.request_type === 'incident' ? 'risk' : 'warn'}>{r.status}</AdminPill>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-400 [overflow-wrap:anywhere]">{r.summary}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {['verifying', 'in_progress', 'completed', 'rejected'].map((st) => (
                      <button key={st} type="button" onClick={() => void updateStatus(r.id, st)} className="whitespace-nowrap rounded border border-ink/15 px-2.5 py-1 text-[10.5px] hover:bg-paper">{st.replace('_', ' ')}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={handleCreate} className="h-fit min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
          <h2 className="font-display text-base font-medium text-ink">Log Request / Incident</h2>
          <div>
            <label htmlFor="privacy-req-type" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Type</label>
            <select id="privacy-req-type" value={reqType} onChange={(e) => setReqType(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
              <option value="access">Data access</option>
              <option value="export">Data export</option>
              <option value="deletion">Account deletion</option>
              <option value="correction">Correction</option>
              <option value="complaint">Privacy complaint</option>
              <option value="incident">Data incident</option>
            </select>
          </div>
          <div>
            <label htmlFor="privacy-email" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Requester email (optional)</label>
            <input id="privacy-email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="user@example.com" className={ADMIN_INPUT_CLASS} />
          </div>
          <div>
            <label htmlFor="privacy-summary" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Summary</label>
            <textarea id="privacy-summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} required placeholder="Summary of request or incident..." className={ADMIN_TEXTAREA_CLASS} />
          </div>
          <button type="submit" className={`${ADMIN_BTN_PRIMARY} w-full`}>Record entry</button>
        </form>
      </div>
    </div>
  )
}
