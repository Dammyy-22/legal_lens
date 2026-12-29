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
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
} from '@/components/admin/AdminUi'

interface BroadcastRow {
  id: string
  actor_email: string | null
  reason: string | null
  metadata: { recipients?: number; single_user?: boolean }
  created_at: string
}

export default function AdminNotificationsPage() {
  const { can } = useAdminAccess()
  const [broadcasts, setBroadcasts] = useState<BroadcastRow[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState('system')
  const [targetUserId, setTargetUserId] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ broadcasts: BroadcastRow[] }>('notifications.recent')
      setBroadcasts(res.broadcasts)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load broadcasts.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('notifications.send')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleConfirmSend() {
    setBusy(true)
    try {
      const res = await callAdmin<{ sent_count: number }>('notifications.broadcast', {
        title,
        body,
        category,
        target_user_id: targetUserId.trim() || undefined,
        confirm: true,
      })
      setConfirmOpen(false)
      setTitle(''); setBody(''); setTargetUserId('')
      setNotice({ type: 'success', text: `Delivered in-app notification to ${res.sent_count} user(s) (audited).` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Broadcast failed.' })
    } finally {
      setBusy(false)
    }
  }

  if (!can('notifications.send')) return <AdminPermissionDenied permission="notifications.send" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Communications"
        title="Platform Notifications"
        subtitle="Send audited in-app announcements to all registered users or a specific account. Email broadcast requires an external mail integration (not yet configured)."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
          <h2 className="font-display text-base font-medium text-ink">Compose Announcement</h2>
          <div>
            <label htmlFor="notif-title" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Title</label>
            <input id="notif-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={180} placeholder="Announcement title" className={ADMIN_INPUT_CLASS} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="notif-category" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Category</label>
              <select id="notif-category" value={category} onChange={(e) => setCategory(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
                <option value="system">System notice</option>
                <option value="legislation">Legislation update</option>
                <option value="compliance">Compliance notice</option>
                <option value="document">Document notice</option>
              </select>
            </div>
            <div>
              <label htmlFor="notif-user" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Target UUID (optional)</label>
              <input id="notif-user" value={targetUserId} onChange={(e) => setTargetUserId(e.target.value)} placeholder="Leave empty for all users" className={`${ADMIN_INPUT_CLASS} font-mono text-xs`} />
            </div>
          </div>
          <div>
            <label htmlFor="notif-body" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Message</label>
            <textarea id="notif-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="Clear announcement message..." className={ADMIN_TEXTAREA_CLASS} />
          </div>
          <button
            type="button"
            disabled={title.trim().length < 3 || body.trim().length < 5}
            onClick={() => setConfirmOpen(true)}
            className={ADMIN_BTN_PRIMARY}
          >
            Review &amp; send announcement
          </button>
        </div>

        <div className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
          <h2 className="font-display text-base font-medium text-ink">Recent Broadcast Log</h2>
          {loading ? (
            <AdminLoading />
          ) : broadcasts.length === 0 ? (
            <p className="mt-3 text-xs text-ink-400">No announcements sent yet.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-xs">
              {broadcasts.map((b) => (
                <li key={b.id} className="min-w-0 rounded border border-ink/10 bg-[#FAF9F5] p-2.5">
                  <p className="font-medium text-ink [overflow-wrap:anywhere]">{b.reason ?? 'Announcement'}</p>
                  <p className="mt-0.5 text-[10.5px] text-ink-400 tabular-nums [overflow-wrap:anywhere]">
                    {b.metadata?.recipients ?? 0} recipients · by {b.actor_email ?? 'admin'} · {formatAdminDate(b.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <AdminConfirmDialog
        open={confirmOpen}
        title={targetUserId.trim() ? 'Send targeted notification?' : 'Broadcast to ALL registered users?'}
        description={`Title: "${title}". This writes directly into user inboxes and records an immutable audit event.`}
        confirmLabel="Confirm & send"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSend()}
      />
    </div>
  )
}
