'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Bell,
  Check,
  CheckCheck,
  LoaderCircle,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

interface UserNotification {
  id: string
  category: 'deadline' | 'compliance' | 'legislation' | 'saved_search' | 'document' | 'system'
  title: string
  body: string
  link_href: string | null
  read_at: string | null
  source_ref: string | null
  created_at: string
}

interface NotificationPrefs {
  regulatory_alerts: boolean
  legislation_updates: boolean
  saved_search_alerts: boolean
  deadline_reminders: boolean
  compliance_reminders: boolean
  document_reminders: boolean
}

const DEFAULT_PREFS: NotificationPrefs = {
  regulatory_alerts: true,
  legislation_updates: true,
  saved_search_alerts: true,
  deadline_reminders: true,
  compliance_reminders: true,
  document_reminders: true,
}

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<UserNotification[]>([])
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_PREFS)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadNotifications = useCallback(async () => {
    setLoading(true)
    const supabase = createClient()
    const [notifRes, prefRes] = await Promise.allSettled([
      supabase
        .from('user_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('notification_preferences')
        .select('*')
        .maybeSingle(),
    ])

    if (notifRes.status === 'fulfilled' && !notifRes.value.error && Array.isArray(notifRes.value.data)) {
      setNotifications(notifRes.value.data as UserNotification[])
    }
    if (prefRes.status === 'fulfilled' && !prefRes.value.error && prefRes.value.data) {
      const row = prefRes.value.data as NotificationPrefs
      setPrefs({
        regulatory_alerts: Boolean(row.regulatory_alerts),
        legislation_updates: Boolean(row.legislation_updates),
        saved_search_alerts: Boolean(row.saved_search_alerts),
        deadline_reminders: Boolean(row.deadline_reminders),
        compliance_reminders: Boolean(row.compliance_reminders),
        document_reminders: Boolean(row.document_reminders),
      })
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadNotifications()
    })
    return () => {
      active = false
    }
  }, [loadNotifications])

  async function handleSyncReminders() {
    setSyncing(true)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const today = new Date()
      const horizon = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000)
      const horizonStr = horizon.toISOString().slice(0, 10)

      const [tasksRes, complianceRes] = await Promise.allSettled([
        supabase
          .from('legal_matter_tasks')
          .select('id, title, due_date')
          .is('completed_at', null)
          .not('due_date', 'is', null)
          .lte('due_date', horizonStr)
          .limit(20),
        supabase
          .from('compliance_checklist_items')
          .select('id, title, due_date, framework')
          .in('status', ['pending', 'in_progress'])
          .not('due_date', 'is', null)
          .lte('due_date', horizonStr)
          .limit(20),
      ])

      const rowsToUpsert: Array<{
        user_id: string
        category: UserNotification['category']
        title: string
        body: string
        link_href: string
        source_ref: string
      }> = []

      if (tasksRes.status === 'fulfilled' && !tasksRes.value.error && Array.isArray(tasksRes.value.data)) {
        for (const t of tasksRes.value.data as { id: string; title: string; due_date: string }[]) {
          rowsToUpsert.push({
            user_id: user.id,
            category: 'deadline',
            title: `Upcoming matter task: ${t.title}`,
            body: `User-entered reminder date: ${t.due_date}. Review status in Matters & Cases.`,
            link_href: '/dashboard/matters',
            source_ref: `task:${t.id}`,
          })
        }
      }

      if (complianceRes.status === 'fulfilled' && !complianceRes.value.error && Array.isArray(complianceRes.value.data)) {
        for (const c of complianceRes.value.data as { id: string; title: string; due_date: string; framework: string }[]) {
          rowsToUpsert.push({
            user_id: user.id,
            category: 'compliance',
            title: `Compliance due soon (${c.framework}): ${c.title}`,
            body: `Target date: ${c.due_date}. Review status in Business Compliance.`,
            link_href: '/dashboard/compliance',
            source_ref: `compliance:${c.id}`,
          })
        }
      }

      if (rowsToUpsert.length === 0) {
        setNotice('No matter tasks or compliance items are due within the next 14 days.')
        return
      }

      const { error: upsertErr } = await supabase
        .from('user_notifications')
        .upsert(rowsToUpsert, { onConflict: 'user_id,source_ref' })
      if (upsertErr) throw upsertErr

      setNotice(`Synced ${rowsToUpsert.length} upcoming deadline reminder${rowsToUpsert.length === 1 ? '' : 's'}.`)
      await loadNotifications()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync deadline reminders.')
    } finally {
      setSyncing(false)
    }
  }

  async function handleMarkRead(id: string) {
    const now = new Date().toISOString()
    const supabase = createClient()
    const { error: updErr } = await supabase
      .from('user_notifications')
      .update({ read_at: now })
      .eq('id', id)
    if (updErr) {
      setError(updErr.message)
      return
    }
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read_at: now } : n)))
  }

  async function handleMarkAllRead() {
    const now = new Date().toISOString()
    const supabase = createClient()
    const { error: updErr } = await supabase
      .from('user_notifications')
      .update({ read_at: now })
      .is('read_at', null)
    if (updErr) {
      setError(updErr.message)
      return
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? now })))
  }

  async function handleDelete(id: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase.from('user_notifications').delete().eq('id', id)
    if (delErr) {
      setError(delErr.message)
      return
    }
    setNotifications((prev) => prev.filter((n) => n.id !== id))
  }

  async function handleTogglePreference(key: keyof NotificationPrefs) {
    const nextPrefs = { ...prefs, [key]: !prefs[key] }
    setPrefs(nextPrefs)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return
      const { error: upsertErr } = await supabase.from('notification_preferences').upsert({
        user_id: user.id,
        ...nextPrefs,
        updated_at: new Date().toISOString(),
      })
      if (upsertErr) setError(upsertErr.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save preference.')
    }
  }

  const unreadCount = notifications.filter((n) => !n.read_at).length

  return (
    <div className="mx-auto max-w-4xl px-5 py-10 sm:px-8 md:py-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-brass-600">
            Legal intelligence &amp; alerts
          </p>
          <h1 className="mt-2 font-display text-4xl font-medium tracking-tight text-ink">Notifications</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncReminders()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-50"
          >
            {syncing ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Sync upcoming reminders
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-100 bg-white px-3.5 py-2 text-xs font-medium text-ink hover:border-brass/50"
            >
              <CheckCheck size={14} /> Mark all read
            </button>
          )}
        </div>
      </div>

      <p className="mb-8 mt-3 max-w-2xl leading-7 text-ink-400">
        Review upcoming task deadlines, NDPA compliance reminders, and legal update alerts synchronized from
        your private workspace records.
      </p>

      {error && <p role="alert" className="mb-5 rounded-lg border border-seal/25 bg-seal/5 p-4 text-sm text-seal">{error}</p>}
      {notice && <p role="status" className="mb-5 rounded-lg border border-brass/30 bg-brass/5 p-3 text-sm text-ink">{notice}</p>}

      <section className="mb-10 rounded-2xl border border-ink-100 bg-white p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-display text-xl font-medium text-ink">
            <Bell size={18} className="text-brass-600" />
            Inbox ({unreadCount} unread)
          </span>
        </div>

        {loading ? (
          <p className="text-sm text-ink-400">Loading notifications…</p>
        ) : notifications.length === 0 ? (
          <p className="text-sm text-ink-400">
            No notifications yet. Click &ldquo;Sync upcoming reminders&rdquo; to generate alerts for tasks and
            compliance obligations due in the next 14 days.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {notifications.map((n) => (
              <li
                key={n.id}
                className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 text-xs ${
                  n.read_at ? 'border-ink-100 bg-paper/30' : 'border-brass/40 bg-brass/5'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-[10px] uppercase tracking-wide text-brass-600">
                    {n.category.replace(/_/g, ' ')} · {new Date(n.created_at).toLocaleDateString()}
                  </span>
                  <p className="mt-1 text-sm font-semibold text-ink">{n.title}</p>
                  <p className="mt-1 text-xs leading-5 text-ink-400">{n.body}</p>
                  {n.link_href && (
                    <Link href={n.link_href} className="mt-2 inline-block font-medium text-brass-600 hover:text-ink">
                      Open workspace →
                    </Link>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {!n.read_at && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(n.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-ink-100 bg-white px-2.5 py-1 font-medium text-ink hover:border-brass/50"
                    >
                      <Check size={12} /> Read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(n.id)}
                    aria-label={`Delete notification ${n.title}`}
                    className="rounded p-1.5 text-ink-300 hover:text-seal"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-ink-100 bg-white p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <Settings2 size={18} className="text-brass-600" />
          <h2 className="font-display text-xl font-medium text-ink">Alert preferences</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              { key: 'deadline_reminders', label: 'Matter deadline reminders' },
              { key: 'compliance_reminders', label: 'NDPA & compliance checklist reminders' },
              { key: 'legislation_updates', label: 'Legislation & amendment updates' },
              { key: 'regulatory_alerts', label: 'Regulatory agency notices' },
              { key: 'saved_search_alerts', label: 'Saved research alerts' },
              { key: 'document_reminders', label: 'Document analysis alerts' },
            ] as const
          ).map(({ key, label }) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3 rounded-lg border border-ink-100 bg-paper/40 px-4 py-3 text-xs font-medium text-ink"
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={() => void handleTogglePreference(key)}
              />
            </label>
          ))}
        </div>
      </section>
    </div>
  )
}
