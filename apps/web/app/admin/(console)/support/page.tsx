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

interface TicketRow {
  id: string
  subject: string
  description: string
  category: string
  priority: string
  status: string
  created_at: string
  support_ticket_messages?: Array<{ id: string; body: string; is_internal: boolean; created_at: string }>
}

export default function AdminSupportPage() {
  const { can } = useAdminAccess()
  const [tickets, setTickets] = useState<TicketRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('general')
  const [priority, setPriority] = useState('normal')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ tickets: TicketRow[] }>('support.list')
      setTickets(res.tickets)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load support tickets.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('support.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      await callAdmin('support.create', { subject, description, category, priority })
      setSubject(''); setDescription('')
      setNotice({ type: 'success', text: 'Support ticket created.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Create failed.' })
    }
  }

  async function handleStatus(id: string, status: string) {
    try {
      await callAdmin('support.update', { id, status })
      setNotice({ type: 'success', text: `Ticket status updated to ${status}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' })
    }
  }

  if (!can('support.read')) return <AdminPermissionDenied permission="support.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="User Operations"
        title="Support Management"
        subtitle="Track user complaints, account recovery requests, and internal resolution notes without over-exposing private legal content."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className={`grid grid-cols-1 gap-4 ${can('support.manage') ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div className="min-w-0">
          {loading ? (
            <AdminLoading />
          ) : tickets.length === 0 ? (
            <AdminEmpty title="No support tickets yet" body="Create a ticket using the panel to track user issues or recovery requests." />
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => (
                <div key={t.id} className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-medium text-ink [overflow-wrap:anywhere]">{t.subject}</h2>
                      <p className="font-mono text-[10px] text-ink-400 tabular-nums">{t.category} · {t.priority} · {formatAdminDate(t.created_at)}</p>
                    </div>
                    <AdminPill tone={t.status === 'resolved' || t.status === 'closed' ? 'ok' : t.priority === 'urgent' ? 'risk' : 'warn'}>{t.status}</AdminPill>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-400 [overflow-wrap:anywhere]">{t.description}</p>
                  {can('support.manage') && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {['in_progress', 'waiting_user', 'resolved', 'closed'].map((st) => (
                        <button key={st} type="button" onClick={() => void handleStatus(t.id, st)} className="whitespace-nowrap rounded border border-ink/15 px-2.5 py-1 text-[10.5px] hover:bg-paper">
                          {st.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {can('support.manage') && (
          <form onSubmit={handleCreate} className="h-fit min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
            <h2 className="font-display text-base font-medium text-ink">New Ticket</h2>
            <div>
              <label htmlFor="support-subject" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Subject</label>
              <input id="support-subject" value={subject} onChange={(e) => setSubject(e.target.value)} required placeholder="Brief ticket summary" className={ADMIN_INPUT_CLASS} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="support-category" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Category</label>
                <select id="support-category" value={category} onChange={(e) => setCategory(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
                  <option value="general">General</option>
                  <option value="account_recovery">Recovery</option>
                  <option value="bug">Bug</option>
                  <option value="legal_content">Legal Content</option>
                  <option value="privacy">Privacy</option>
                  <option value="billing">Billing</option>
                  <option value="security">Security</option>
                </select>
              </div>
              <div>
                <label htmlFor="support-priority" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Priority</label>
                <select id="support-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className={`${ADMIN_SELECT_CLASS} w-full`}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="support-desc" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Issue summary</label>
              <textarea id="support-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} required placeholder="Describe the issue..." className={ADMIN_TEXTAREA_CLASS} />
            </div>
            <button type="submit" className={`${ADMIN_BTN_PRIMARY} w-full`}>Log ticket</button>
          </form>
        )}
      </div>
    </div>
  )
}
