'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bookmark,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  FileText,
  MessageSquareText,
  Pencil,
  X,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { LegalFactOfTheDay } from '@/components/LegalFactOfTheDay'

export interface DashboardActivitySnapshot {
  conversations: { id: string; title: string | null; updated_at: string }[]
  documents: { id: string; original_filename: string; processing_status: string; updated_at: string }[]
  matters: { id: string; title: string; status: string; practice_area: string | null; updated_at: string }[]
  upcomingTasks: { id: string; title: string; due_date: string | null; matter_id: string }[]
  savedSearches: { id: string; title: string; query: string; created_at: string }[]
  notifications: { id: string; category: string; title: string; body: string | null; link_href: string | null; created_at: string }[]
}

const STARTING_QUESTIONS = [
  'What does the Constitution say about fair hearing?',
  'What should I check before responding to a formal demand letter?',
  'Which records should I keep for an employment dispute?',
]

function formatShortDate(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })
}

export default function DashboardOverview({
  fullName,
  activity,
}: {
  fullName: string | null
  activity: DashboardActivitySnapshot
}) {
  const router = useRouter()
  const [quickPrompt, setQuickPrompt] = useState('')
  const [conversations, setConversations] = useState(() => activity.conversations.slice(0, 3))
  const [editingConvId, setEditingConvId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [savingTitleId, setSavingTitleId] = useState<string | null>(null)
  const firstName = fullName?.trim().split(/\s+/)[0] || null

  const maxMatters = activity.upcomingTasks.length > 0 ? 2 : 3
  const visibleMatters = activity.matters.slice(0, maxMatters)
  const visibleTasks = activity.upcomingTasks.slice(0, Math.max(0, 3 - visibleMatters.length))
  const visibleDocuments = activity.documents.slice(0, 3)
  const visibleNotifications = activity.notifications.slice(0, 3)
  const visibleSavedSearches = activity.savedSearches.slice(0, 3)

  async function handleRenameConversation(id: string) {
    const trimmed = draftTitle.trim().slice(0, 120)
    if (!trimmed) {
      setEditingConvId(null)
      return
    }
    setSavingTitleId(id)
    const supabase = createClient()
    const { error: updateErr } = await supabase
      .from('conversations')
      .update({ title: trimmed })
      .eq('id', id)
    setSavingTitleId(null)
    if (!updateErr) {
      setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title: trimmed } : c)))
    }
    setEditingConvId(null)
  }

  function handleQuickAsk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = quickPrompt.trim()
    if (!trimmed) {
      router.push('/dashboard/ask')
      return
    }
    router.push(`/dashboard/ask?prompt=${encodeURIComponent(trimmed)}`)
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      {/* Header + Quick Ask */}
      <header className="mb-7 border-b border-ink/10 pb-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brass-600">
              Overview
            </p>
            <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
              {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
            </h1>
            <p className="mt-1 text-sm text-ink-400">
              Ask a question, review a document, or pick up right where you left off.
            </p>
          </div>
          <Link
            href="/dashboard/rights"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-seal hover:underline"
          >
            <AlertTriangle size={13} />
            Arrest or urgent detention rights
          </Link>
        </div>

        <form onSubmit={handleQuickAsk} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="overview-quick-ask" className="sr-only">
            Ask a legal question
          </label>
          <input
            id="overview-quick-ask"
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            maxLength={500}
            placeholder="Ask a question about Nigerian law"
            className="min-h-10 flex-1 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600"
          >
            Get Cited Answer <ArrowRight size={14} />
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-2">
          {STARTING_QUESTIONS.map((q) => (
            <Link
              key={q}
              href={`/dashboard/ask?prompt=${encodeURIComponent(q)}`}
              className="rounded border border-ink/10 bg-white px-2.5 py-1 text-xs text-ink-400 transition-colors hover:border-brass/50 hover:text-ink"
            >
              {q}
            </Link>
          ))}
        </div>
      </header>

      {/* Main 2-column executive workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)]">
        {/* Left Ledger */}
        <div className="min-w-0 space-y-6">
          {/* Active Matters & Upcoming Deadlines */}
          <section className="min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-ink/10 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2 className="flex min-w-0 items-center gap-2 font-display text-base font-medium text-ink">
                <BriefcaseBusiness size={16} className="shrink-0 text-brass-600" />
                <span>Active matters &amp; upcoming deadlines</span>
              </h2>
              <Link href="/dashboard/matters" className="shrink-0 font-mono text-[11px] text-brass-600 hover:text-ink">
                View all
              </Link>
            </div>
            {visibleMatters.length === 0 && visibleTasks.length === 0 ? (
              <p className="px-4 py-5 text-sm text-ink-400 sm:px-5">
                Keep tasks and court dates out of scattered notes.{' '}
                <Link href="/dashboard/matters" className="font-medium text-brass-600 hover:underline">
                  Start your first matter
                </Link>
              </p>
            ) : (
              <div className="divide-y divide-ink/10">
                {visibleMatters.map((matter) => (
                  <Link
                    key={matter.id}
                    href="/dashboard/matters"
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-paper/40 sm:px-5"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">{matter.title}</span>
                    <span className="shrink-0 font-mono text-[11px] text-ink-400">
                      {matter.practice_area || 'General'}
                    </span>
                  </Link>
                ))}
                {visibleTasks.map((task) => (
                  <Link
                    key={task.id}
                    href="/dashboard/matters"
                    className="flex items-center justify-between gap-3 bg-paper/30 px-4 py-2.5 text-xs text-ink transition-colors hover:bg-paper/60 sm:px-5"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <CalendarClock size={13} className="shrink-0 text-brass-600" />
                      <span className="min-w-0 truncate">{task.title}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-seal">
                      Due {formatShortDate(task.due_date)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Conversations */}
          <section className="min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-ink/10 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2 className="flex min-w-0 items-center gap-2 font-display text-base font-medium text-ink">
                <MessageSquareText size={16} className="shrink-0 text-brass-600" />
                <span>Conversations</span>
              </h2>
              <Link href="/dashboard/ask" className="shrink-0 font-mono text-[11px] text-brass-600 hover:text-ink">
                Open assistant
              </Link>
            </div>
            {conversations.length === 0 ? (
              <p className="px-4 py-5 text-sm text-ink-400 sm:px-5">
                No conversations yet. Ask a question above to begin.
              </p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {conversations.map((conv) => {
                  const displayTitle =
                    conv.title?.trim() && conv.title.trim().toLowerCase() !== 'untitled conversation'
                      ? conv.title.trim()
                      : 'Legal inquiry'
                  const isEditing = editingConvId === conv.id
                  return (
                    <li key={conv.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm transition-colors hover:bg-paper/40 sm:px-5">
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            void handleRenameConversation(conv.id)
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2"
                        >
                          <input
                            aria-label="Conversation title"
                            autoFocus
                            value={draftTitle}
                            maxLength={120}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            className="min-h-8 min-w-0 flex-1 rounded border border-ink/20 bg-white px-2.5 text-xs text-ink focus:border-brass focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save title"
                            disabled={savingTitleId === conv.id}
                            className="rounded p-1 text-ink hover:bg-paper"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label="Cancel rename"
                            onClick={() => setEditingConvId(null)}
                            className="rounded p-1 text-ink-400 hover:text-ink"
                          >
                            <X size={14} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <Link
                            href={`/dashboard/ask?conversation=${encodeURIComponent(conv.id)}`}
                            className="min-w-0 flex-1 truncate font-medium text-ink"
                          >
                            {displayTitle}
                          </Link>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono text-[11px] text-ink-400">
                              {formatShortDate(conv.updated_at)}
                            </span>
                            <button
                              type="button"
                              aria-label={`Rename conversation ${displayTitle}`}
                              onClick={() => {
                                setEditingConvId(conv.id)
                                setDraftTitle(displayTitle)
                              }}
                              className="rounded p-1 text-ink-400 transition-colors hover:bg-paper hover:text-ink"
                            >
                              <Pencil size={12} />
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {/* Documents */}
          <section className="min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-ink/10 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2 className="flex min-w-0 items-center gap-2 font-display text-base font-medium text-ink">
                <FileText size={16} className="shrink-0 text-brass-600" />
                <span>Documents</span>
              </h2>
              <Link href="/dashboard/documents" className="shrink-0 font-mono text-[11px] text-brass-600 hover:text-ink">
                Document workspace
              </Link>
            </div>
            {visibleDocuments.length === 0 ? (
              <p className="px-4 py-5 text-sm text-ink-400 sm:px-5">
                Have a contract or letter to review?{' '}
                <Link href="/dashboard/documents" className="font-medium text-brass-600 hover:underline">
                  Upload a PDF, DOCX, TXT, or scan
                </Link>
              </p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {visibleDocuments.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      href="/dashboard/documents"
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-paper/40 sm:px-5"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">{doc.original_filename}</span>
                      <span className="shrink-0 rounded bg-paper px-2 py-0.5 font-mono text-[10px] uppercase text-ink-400">
                        {doc.processing_status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Right Rail */}
        <div className="min-w-0 space-y-6">
          {/* Unread Notifications */}
          <section className="min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-ink/10 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2 className="flex min-w-0 items-center gap-2 font-display text-base font-medium text-ink">
                <Bell size={16} className="shrink-0 text-brass-600" />
                <span>Notifications</span>
              </h2>
              <Link href="/dashboard/notifications" className="shrink-0 font-mono text-[11px] text-brass-600 hover:text-ink">
                Inbox
              </Link>
            </div>
            {visibleNotifications.length === 0 ? (
              <p className="px-4 py-4 text-xs text-ink-400 sm:px-5">
                No unread alerts. Synchronize task and compliance reminders from Notifications.
              </p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {visibleNotifications.map((notif) => (
                  <li key={notif.id}>
                    <Link
                      href={notif.link_href || '/dashboard/notifications'}
                      className="block px-4 py-3 text-xs transition-colors hover:bg-paper/40 sm:px-5"
                    >
                      <p className="min-w-0 font-medium text-ink">{notif.title}</p>
                      {notif.body && <p className="mt-0.5 min-w-0 truncate text-ink-400">{notif.body}</p>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Saved Searches */}
          <section className="min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-ink/10 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2 className="flex min-w-0 items-center gap-2 font-display text-base font-medium text-ink">
                <Bookmark size={16} className="shrink-0 text-brass-600" />
                <span>Saved research</span>
              </h2>
              <Link href="/dashboard/search" className="shrink-0 font-mono text-[11px] text-brass-600 hover:text-ink">
                Search
              </Link>
            </div>
            {visibleSavedSearches.length === 0 ? (
              <p className="px-4 py-4 text-xs text-ink-400 sm:px-5">
                No saved statutory queries yet.
              </p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {visibleSavedSearches.map((saved) => (
                  <li key={saved.id}>
                    <Link
                      href={`/dashboard/search?q=${encodeURIComponent(saved.query)}`}
                      className="flex items-center justify-between gap-2 px-4 py-3 text-xs transition-colors hover:bg-paper/40 sm:px-5"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">{saved.title || saved.query}</span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-400">
                        {formatShortDate(saved.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Statutory Note */}
          <LegalFactOfTheDay />
        </div>
      </div>

      <footer className="mt-8 border-t border-ink/10 pt-4 text-xs text-ink-400">
        LegalLens provides Nigerian legal information and document organization tools, not legal advice.
      </footer>
    </div>
  )
}
