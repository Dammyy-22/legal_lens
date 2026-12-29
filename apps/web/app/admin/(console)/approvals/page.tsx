'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  AdminConfirmDialog,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
} from '@/components/admin/AdminUi'

interface ApprovalRow {
  id: string
  action_type: string
  target_resource: string
  reason: string
  requester_id: string
  approver_id: string | null
  status: string
  decision_notes: string | null
  expires_at: string
  created_at: string
}

export default function AdminApprovalsPage() {
  const { access, can } = useAdminAccess()
  const [approvals, setApprovals] = useState<ApprovalRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [actionType, setActionType] = useState('modify_root_permissions')
  const [target, setTarget] = useState('')
  const [reason, setReason] = useState('')
  const [decision, setDecision] = useState<{ open: boolean; row: ApprovalRow | null; value: 'approved' | 'rejected' }>({ open: false, row: null, value: 'approved' })
  const [notes, setNotes] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ approvals: ApprovalRow[] }>('approvals.list')
      setApprovals(res.approvals)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load approvals.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('approvals.manage')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      await callAdmin('approvals.create', { action_type: actionType, target_resource: target, reason })
      setTarget(''); setReason('')
      setNotice({ type: 'success', text: 'Two-person approval request submitted. A different authorized admin must review it.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Submission failed.' })
    }
  }

  async function handleDecide() {
    if (!decision.row) return
    try {
      await callAdmin('approvals.decide', { id: decision.row.id, decision: decision.value, decision_notes: notes })
      setDecision({ open: false, row: null, value: 'approved' }); setNotes('')
      setNotice({ type: 'success', text: `Approval request ${decision.value}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Decision rejected.' })
    }
  }

  if (!can('approvals.manage')) return <AdminPermissionDenied permission="approvals.manage" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Dual Control"
        title="Two-Person Approvals"
        subtitle="High-risk changes (Super Admin deletion, root permissions, security overrides, high-value refunds, emergency access) enforce requester ≠ approver at both API and database layers."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {loading ? (
            <AdminLoading />
          ) : approvals.length === 0 ? (
            <AdminEmpty title="No approval requests" body="High-risk change requests requiring an independent reviewer appear here." />
          ) : (
            <div className="space-y-3">
              {approvals.map((a) => {
                const isSelf = a.requester_id === access?.user.id
                return (
                  <div key={a.id} className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-ink [overflow-wrap:anywhere]">{a.action_type}</p>
                        <p className="font-mono text-[10.5px] text-ink-400 [overflow-wrap:anywhere]">Target: {a.target_resource}</p>
                      </div>
                      <AdminPill tone={a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'risk' : 'warn'}>{a.status}</AdminPill>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-ink-400 [overflow-wrap:anywhere]">{a.reason}</p>
                    <p className="mt-1.5 font-mono text-[10px] text-ink-400 tabular-nums">
                      Requested {formatAdminDate(a.created_at)} · Expires {formatAdminDate(a.expires_at)}
                    </p>
                    {a.status === 'pending' && !isSelf && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => setDecision({ open: true, row: a, value: 'approved' })} className="h-8 rounded-md bg-ink px-3 text-xs font-medium text-white hover:bg-ink-600">Approve</button>
                        <button type="button" onClick={() => setDecision({ open: true, row: a, value: 'rejected' })} className="h-8 rounded-md border border-seal/30 px-3 text-xs font-medium text-seal hover:bg-seal/5">Reject</button>
                      </div>
                    )}
                    {a.status === 'pending' && isSelf && (
                      <p className="mt-2 font-mono text-[10px] text-brass-600">Awaiting review by a different administrator.</p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <form onSubmit={handleCreate} className="h-fit min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
          <h2 className="font-display text-base font-medium text-ink">Request Approval</h2>
          <div>
            <label htmlFor="approval-action-type" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Action type</label>
            <select id="approval-action-type" value={actionType} onChange={(e) => setActionType(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
              <option value="delete_super_admin">Delete Super Admin</option>
              <option value="modify_root_permissions">Modify root permissions</option>
              <option value="disable_security_control">Disable security control</option>
              <option value="high_value_refund">High-value refund</option>
              <option value="bulk_operation">Bulk operation</option>
              <option value="emergency_access">Emergency access</option>
              <option value="change_auth_settings">Change auth settings</option>
            </select>
          </div>
          <div>
            <label htmlFor="approval-target" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Target resource</label>
            <input id="approval-target" value={target} onChange={(e) => setTarget(e.target.value)} required placeholder="e.g. role:super_admin" className={`${ADMIN_INPUT_CLASS} font-mono text-xs`} />
          </div>
          <div>
            <label htmlFor="approval-reason" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Justification (10+ chars)</label>
            <textarea id="approval-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={10} placeholder="Explain why this sensitive action is needed..." className={ADMIN_TEXTAREA_CLASS} />
          </div>
          <button type="submit" className={`${ADMIN_BTN_PRIMARY} w-full`}>Submit request</button>
        </form>
      </div>

      <AdminConfirmDialog
        open={decision.open}
        title={decision.value === 'approved' ? 'Approve sensitive request?' : 'Reject sensitive request?'}
        description={`Action: ${decision.row?.action_type} on ${decision.row?.target_resource}`}
        danger={decision.value === 'rejected'}
        requireReason
        reason={notes}
        setReason={setNotes}
        onCancel={() => { setDecision({ open: false, row: null, value: 'approved' }); setNotes('') }}
        onConfirm={() => void handleDecide()}
      />
    </div>
  )
}
