'use client'

import { FormEvent, useState } from 'react'
import Image from 'next/image'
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
import { LEGAL_IMAGES } from '@/lib/legal-images'
import { safeLocalRedirectPath } from '@/lib/safe-redirect'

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
      <header className="relative mb-7 overflow-hidden rounded-lg border border-ink/15 bg-ink p-5 text-white sm:p-6">
        <Image
          src={LEGAL_IMAGES.courthouseColumns.src}
          alt={LEGAL_IMAGES.courthouseColumns.alt}
          fill
          priority
          quality={75}
          sizes="(max-width: 1280px) 100vw, 1152px"
          className="object-cover object-center opacity-30"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-ink/95 via-ink/85 to-ink/60"
        />
        <div className="relative z-10">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
 <p className="font-mono text-[11px] text-brass-400">
                Overview
              </p>
              <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-white sm:text-3xl">
                {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
              </h1>
              <p className="mt-1 text-sm text-paper/80">
                Ask a question, review a document, or pick up right where you left off.
              </p>
            </div>
            <Link
              href="/dashboard/rights"
              className="inline-flex items-center gap-1.5 rounded-md border border-paper/20 bg-white/10 px-2.5 py-1 text-xs font-medium text-paper transition-colors hover:bg-white/20"
            >
              <AlertTriangle size={13} className="shrink-0 text-brass-400" />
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
              className="min-h-10 flex-1 rounded-md border border-white/20 bg-white px-3.5 py-2 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-brass-400"
            >
              Get cited answer <ArrowRight size={14} />
            </button>
          </form>

          <div className="mt-3 flex flex-wrap gap-2">
            {STARTING_QUESTIONS.map((q) => (
              <Link
                key={q}
                href={`/dashboard/ask?prompt=${encodeURIComponent(q)}`}
                className="rounded border border-paper/20 bg-white/10 px-2.5 py-1 text-xs text-paper/90 transition-colors hover:border-brass-400 hover:bg-white/15 hover:text-white"
              >
                {q}
              </Link>
            ))}
          </div>
        </div>
      </header>

      {/* Balanced 3-band workspace */}
      <div className="space-y-6">
        {/* Band 1: Primary Work (Conversations + Matters & Deadlines) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Conversations */}
          <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink/10 px-4 py-3.5 sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-paper text-brass-600">
                  <MessageSquareText size={16} />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-medium leading-tight text-ink">
                    Conversations
                  </h2>
                  <p className="text-xs text-ink-400">
                    Resume a thread or rename it for later
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard/ask"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-brass-600 transition-colors hover:text-ink"
              >
                Open assistant <ArrowRight size={12} />
              </Link>
            </div>

            {conversations.length === 0 ? (
              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                <p className="text-sm leading-6 text-ink-400">
                  No conversations yet. Ask a legal question above or start a fresh thread in the assistant.
                </p>
                <div>
                  <Link
                    href="/dashboard/ask"
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper"
                  >
                    Start a conversation <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-ink/10">
                {conversations.map((conv) => {
                  const displayTitle =
                    conv.title?.trim() && conv.title.trim().toLowerCase() !== 'untitled conversation'
                      ? conv.title.trim()
                      : 'Legal inquiry'
                  const isEditing = editingConvId === conv.id
                  return (
                    <li
                      key={conv.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-paper/40 sm:px-5"
                    >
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
                            className="min-w-0 flex-1 truncate font-medium text-ink hover:text-brass-600"
                          >
                            {displayTitle}
                          </Link>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="rounded bg-paper px-2 py-0.5 font-mono text-[10px] text-ink-400">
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

          {/* Matters & Deadlines */}
          <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink/10 px-4 py-3.5 sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-paper text-brass-600">
                  <BriefcaseBusiness size={16} />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-medium leading-tight text-ink">
                    Matters &amp; deadlines
                  </h2>
                  <p className="text-xs text-ink-400">
                    Active cases and upcoming due dates
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard/matters"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-brass-600 transition-colors hover:text-ink"
              >
                View all <ArrowRight size={12} />
              </Link>
            </div>

            {visibleMatters.length === 0 && visibleTasks.length === 0 ? (
              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                <p className="text-sm leading-6 text-ink-400">
                  Keep tasks, notes, and court dates organized in one private place instead of scattered notes.
                </p>
                <div>
                  <Link
                    href="/dashboard/matters"
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper"
                  >
                    Start a matter <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-ink/10">
                {visibleMatters.length > 0 && (
                  <>
 <p className="bg-paper/45 px-4 py-1.5 font-mono text-[10px] text-ink-400 sm:px-5">
                      Active matters
                    </p>
                    {visibleMatters.map((matter) => (
                      <Link
                        key={matter.id}
                        href="/dashboard/matters"
                        className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-paper/40 sm:px-5"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-ink">
                          {matter.title}
                        </span>
                        <span className="shrink-0 rounded-full bg-paper px-2.5 py-0.5 font-mono text-[10px] text-ink-600">
                          {matter.practice_area || 'General'}
                        </span>
                      </Link>
                    ))}
                  </>
                )}

                {visibleTasks.length > 0 && (
                  <>
 <p className="bg-paper/45 px-4 py-1.5 font-mono text-[10px] text-ink-400 sm:px-5">
                      Upcoming deadlines
                    </p>
                    {visibleTasks.map((task) => (
                      <Link
                        key={task.id}
                        href="/dashboard/matters"
                        className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-paper/40 sm:px-5"
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <CalendarClock size={14} className="shrink-0 text-brass-600" />
                          <span className="min-w-0 truncate font-medium text-ink">{task.title}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-seal/10 px-2.5 py-0.5 font-mono text-[10px] font-medium text-seal">
                          Due {formatShortDate(task.due_date)}
                        </span>
                      </Link>
                    ))}
                  </>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Band 2: Workspace Utilities (Documents + Saved Research + Notifications) */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* Documents */}
          <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink/10 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-paper text-brass-600">
                  <FileText size={15} />
                </span>
                <h2 className="font-display text-base font-medium text-ink">Documents</h2>
              </div>
              <Link
                href="/dashboard/documents"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-brass-600 transition-colors hover:text-ink"
              >
                Workspace <ArrowRight size={12} />
              </Link>
            </div>
            {visibleDocuments.length === 0 ? (
              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                <p className="text-xs leading-5 text-ink-400">
                  Review contracts, notices, or scans for hidden clauses and risks.
                </p>
                <div>
                  <Link
                    href="/dashboard/documents"
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-paper"
                  >
                    Upload document <ArrowRight size={12} />
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-ink/10">
                {visibleDocuments.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      href="/dashboard/documents"
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs transition-colors hover:bg-paper/40 sm:px-5"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">
                        {doc.original_filename}
                      </span>
 <span className="shrink-0 rounded bg-paper px-2 py-0.5 font-mono text-[10px] text-ink-400">
                        {doc.processing_status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Saved Research */}
          <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink/10 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-paper text-brass-600">
                  <Bookmark size={15} />
                </span>
                <h2 className="font-display text-base font-medium text-ink">Saved research</h2>
              </div>
              <Link
                href="/dashboard/search"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-brass-600 transition-colors hover:text-ink"
              >
                Search <ArrowRight size={12} />
              </Link>
            </div>
            {visibleSavedSearches.length === 0 ? (
              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                <p className="text-xs leading-5 text-ink-400">
                  Bookmark Nigerian statutes and sections you reference often.
                </p>
                <div>
                  <Link
                    href="/dashboard/search"
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-paper"
                  >
                    Search Nigerian law <ArrowRight size={12} />
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-ink/10">
                {visibleSavedSearches.map((saved) => (
                  <li key={saved.id}>
                    <Link
                      href={`/dashboard/search?q=${encodeURIComponent(saved.query)}`}
                      className="flex items-center justify-between gap-2 px-4 py-3 text-xs transition-colors hover:bg-paper/40 sm:px-5"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">
                        {saved.title || saved.query}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-400">
                        {formatShortDate(saved.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Unread Notifications */}
          <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-ink/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink/10 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-paper text-brass-600">
                  <Bell size={15} />
                </span>
                <h2 className="font-display text-base font-medium text-ink">Notifications</h2>
              </div>
              <Link
                href="/dashboard/notifications"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-brass-600 transition-colors hover:text-ink"
              >
                Inbox <ArrowRight size={12} />
              </Link>
            </div>
            {visibleNotifications.length === 0 ? (
              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                <p className="text-xs leading-5 text-ink-400">
                  You are caught up. Sync task and compliance reminders anytime.
                </p>
                <div>
                  <Link
                    href="/dashboard/notifications"
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-paper"
                  >
                    Open inbox <ArrowRight size={12} />
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-ink/10">
                {visibleNotifications.map((notif) => (
                  <li key={notif.id}>
                    <Link
                      href={notif.link_href ? safeLocalRedirectPath(notif.link_href, '/dashboard/notifications') : '/dashboard/notifications'}
                      className="block px-4 py-3 text-xs transition-colors hover:bg-paper/40 sm:px-5"
                    >
                      <p className="min-w-0 font-medium text-ink">{notif.title}</p>
                      {notif.body && (
                        <p className="mt-0.5 min-w-0 truncate text-ink-400">{notif.body}</p>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Band 3: Full-Width Constitutional Reference */}
        <LegalFactOfTheDay />
      </div>

      <footer className="mt-8 border-t border-ink/10 pt-4 text-xs text-ink-400">
        LegalLens provides Nigerian legal information and document organization tools, not legal advice.
      </footer>
    </div>
  )
}
