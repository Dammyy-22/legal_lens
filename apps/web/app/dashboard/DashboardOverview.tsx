'use client'

import Link from 'next/link'
import Image from 'next/image'
import {
  ArrowRight,
  ArrowUpRight,
  AlertTriangle,
  BriefcaseBusiness,
  Gavel,
  FilePenLine,
  BookOpenText,
  FileText,
  Landmark,
  MessageSquareText,
  Search,
  Scale,
  UserRoundSearch,
  FileSearch,
  MessageCircleQuestion,
  Bot,
  Bell,
  ClipboardCheck,
  Bookmark,
  CalendarClock,
  type LucideIcon,
} from 'lucide-react'
import { LegalFactOfTheDay } from '@/components/LegalFactOfTheDay'
import { Stagger, StaggerItem } from '@/components/motion/Reveal'

export interface DashboardActivitySnapshot {
  conversations: { id: string; title: string | null; updated_at: string }[]
  documents: { id: string; original_filename: string; processing_status: string; updated_at: string }[]
  matters: { id: string; title: string; status: string; practice_area: string | null; updated_at: string }[]
  upcomingTasks: { id: string; title: string; due_date: string | null; matter_id: string }[]
  savedSearches: { id: string; title: string; query: string; created_at: string }[]
  agentRuns: { id: string; agent_type: string; title: string; status: string; created_at: string }[]
  notifications: { id: string; category: string; title: string; body: string | null; link_href: string | null; created_at: string }[]
}

const TOOLS: {
  href: string
  Icon: LucideIcon
  title: string
  description: string
  category: string
}[] = [
  {
    href: '/dashboard/search',
    Icon: Search,
    title: 'Search the law',
    description: 'Find passages in the available verified legal sources.',
    category: 'Research',
  },
  {
    href: '/dashboard/constitution',
    Icon: Landmark,
    title: 'Read the Constitution',
    description: 'Browse its chapters, sections, and substantive text.',
    category: 'Primary source',
  },
  {
    href: '/dashboard/rights',
    Icon: Scale,
    title: 'Explore common situations',
    description: 'Practical first steps and links to relevant official services.',
    category: 'Guides',
  },
  {
    href: '/dashboard/lawyers',
    Icon: UserRoundSearch,
    title: 'Find a lawyer',
    description: 'Use the NBA directory and its licence verification service.',
    category: 'Support',
  },
  {
    href: '/dashboard/documents',
    Icon: FileText,
    title: 'Review a document',
    description: 'Upload a private file and ask questions about its text.',
    category: 'Your workspace',
  },
  {
    href: '/dashboard/matters',
    Icon: BriefcaseBusiness,
    title: 'Organize a matter',
    description: 'Keep private follow-up tasks and user-entered dates together.',
    category: 'Your workspace',
  },
  {
    href: '/dashboard/cases',
    Icon: Gavel,
    title: 'Research judgments',
    description: 'Search an external legal index; records are not yet verified in LegalLens.',
    category: 'External research',
  },
  {
    href: '/dashboard/drafting',
    Icon: FilePenLine,
    title: 'Document Generator',
    description: 'Draft Nigerian letters, contracts, NDAs, and compliance notices with AI.',
    category: 'Document Studio',
  },
  {
    href: '/dashboard/agents',
    Icon: Bot,
    title: 'AI Legal Agents',
    description: 'Run 10 specialized multi-step legal research, review, and citation agents.',
    category: 'AI Agents',
  },
  {
    href: '/dashboard/compliance',
    Icon: ClipboardCheck,
    title: 'Business Compliance',
    description: 'Run NDPA 2023 readiness assessments and manage compliance checklists.',
    category: 'Governance',
  },
]

const STARTING_QUESTIONS = [
  'What does the Constitution say about fair hearing?',
  'What should I check before responding to a legal notice?',
  'Which records should I keep for an employment dispute?',
]

const WORKFLOW_STEPS: {
  href: string
  Icon: LucideIcon
  title: string
  description: string
}[] = [
  {
    href: '/dashboard/ask',
    Icon: MessageCircleQuestion,
    title: 'Get oriented',
    description: 'Describe the issue in plain language.',
  },
  {
    href: '/dashboard/search',
    Icon: FileSearch,
    title: 'Check the source',
    description: 'Read the available verified passages.',
  },
  {
    href: '/dashboard/rights',
    Icon: Scale,
    title: 'Explore next steps',
    description: 'Review a practical guide for your situation.',
  },
  {
    href: '/dashboard/lawyers',
    Icon: UserRoundSearch,
    title: 'Find professional help',
    description: 'Prepare to contact a qualified lawyer.',
  },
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
  const firstName = fullName?.trim().split(/\s+/)[0] || null
  const hasAnyActivity =
    activity.conversations.length > 0 ||
    activity.documents.length > 0 ||
    activity.matters.length > 0 ||
    activity.upcomingTasks.length > 0 ||
    activity.savedSearches.length > 0 ||
    activity.agentRuns.length > 0 ||
    activity.notifications.length > 0

  return (
    <div className="workspace-enter mx-auto max-w-6xl px-5 py-8 sm:px-8 md:py-12">
      <header className="mb-9">
        <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.16em] text-brass-600">
          Your legal workspace
        </p>
        <h1 className="font-display text-4xl font-medium leading-tight tracking-[-0.04em] text-ink sm:text-5xl">
          {firstName ? `Welcome, ${firstName}` : 'Welcome'}
        </h1>
        <p className="mt-3 max-w-2xl leading-7 text-ink-400">
          Explore Nigerian legal sources, get oriented on a question, and keep
          the source trail close as you decide what to do next.
        </p>
      </header>

      <section aria-label="Legal research" className="image-card group relative mb-8 h-44 overflow-hidden rounded-2xl border border-ink-100 bg-ink shadow-sm sm:h-52">
        <Image
          src="https://images.unsplash.com/photo-1505664194779-8beaceb93744?auto=format&fit=crop&w=2400&q=90"
          alt="Law books in a legal library"
          fill
          priority
          quality={90}
          sizes="(max-width: 768px) 100vw, 1100px"
          className="motion-image object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/50 to-transparent" />
        <div className="absolute inset-y-0 left-6 right-6 flex max-w-lg flex-col justify-center sm:left-8 sm:right-8">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-brass-400">Research with context</p>
          <p className="mt-2 font-display text-2xl font-medium leading-tight text-white sm:text-3xl">Keep the law and its sources in view.</p>
        </div>
      </section>

      <div className="mb-10">
        <LegalFactOfTheDay />
      </div>

      <aside className="mb-8 flex flex-col gap-3 rounded-xl border border-seal/20 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-seal/5 text-seal">
            <AlertTriangle size={18} />
          </span>
          <p className="text-sm leading-6 text-ink-400">
            <strong className="font-semibold text-ink">Urgent situation?</strong>{' '}
            If someone is in immediate danger, prioritize safety and contact local emergency support. For detention or arrest guidance, start here.
          </p>
        </div>
        <Link
          href="/dashboard/rights"
          className="inline-flex min-h-10 shrink-0 items-center gap-2 self-start rounded-lg border border-seal/20 px-3 py-2 text-sm font-medium text-seal transition-colors hover:bg-seal/5 sm:self-auto"
        >
          Rights guides <ArrowRight size={15} />
        </Link>
      </aside>

      <section aria-labelledby="live-workspace-heading" className="mb-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-brass-600">
              Live workspace activity
            </p>
            <h2 id="live-workspace-heading" className="mt-1 font-display text-2xl font-medium tracking-tight text-ink">
              {hasAnyActivity ? 'Pick up where you left off' : 'Your workspace feed'}
            </h2>
          </div>
          <Link
            href="/dashboard/notifications"
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-brass/50"
          >
            <Bell size={14} className="text-brass-600" />
            {activity.notifications.length > 0
              ? `${activity.notifications.length} unread alert${activity.notifications.length === 1 ? '' : 's'}`
              : 'Notifications'}
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {/* Recent conversations */}
          <div className="flex flex-col rounded-xl border border-ink-100 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-display text-base font-medium text-ink">
                <MessageSquareText size={16} className="text-brass-600" />
                Recent conversations
              </span>
              <Link href="/dashboard/ask" className="font-mono text-[11px] text-brass-600 hover:text-ink">
                Open chat
              </Link>
            </div>
            {activity.conversations.length === 0 ? (
              <p className="text-xs leading-5 text-ink-400">
                No conversations yet. Start a plain-language question in the AI Assistant.
              </p>
            ) : (
              <ul className="space-y-2">
                {activity.conversations.map((conv) => (
                  <li key={conv.id}>
                    <Link
                      href={`/dashboard/ask?conversation=${encodeURIComponent(conv.id)}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-ink-100/80 bg-paper/40 px-3 py-2 text-xs transition-colors hover:border-brass/40 hover:bg-paper"
                    >
                      <span className="truncate font-medium text-ink">{conv.title || 'Untitled conversation'}</span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-400">
                        {formatShortDate(conv.updated_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Recent documents */}
          <div className="flex flex-col rounded-xl border border-ink-100 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-display text-base font-medium text-ink">
                <FileText size={16} className="text-brass-600" />
                Recent documents
              </span>
              <Link href="/dashboard/documents" className="font-mono text-[11px] text-brass-600 hover:text-ink">
                Workspace
              </Link>
            </div>
            {activity.documents.length === 0 ? (
              <p className="text-xs leading-5 text-ink-400">
                No uploaded documents yet. Upload PDF, DOCX, TXT, or scanned images to review clauses and risks.
              </p>
            ) : (
              <ul className="space-y-2">
                {activity.documents.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      href="/dashboard/documents"
                      className="flex items-center justify-between gap-2 rounded-lg border border-ink-100/80 bg-paper/40 px-3 py-2 text-xs transition-colors hover:border-brass/40 hover:bg-paper"
                    >
                      <span className="truncate font-medium text-ink">{doc.original_filename}</span>
                      <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-400 ring-1 ring-ink-100">
                        {doc.processing_status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Active matters & deadlines */}
          <div className="flex flex-col rounded-xl border border-ink-100 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-display text-base font-medium text-ink">
                <BriefcaseBusiness size={16} className="text-brass-600" />
                Active matters &amp; deadlines
              </span>
              <Link href="/dashboard/matters" className="font-mono text-[11px] text-brass-600 hover:text-ink">
                All matters
              </Link>
            </div>
            {activity.matters.length === 0 && activity.upcomingTasks.length === 0 ? (
              <p className="text-xs leading-5 text-ink-400">
                No active matters or dated deadlines yet. Create a matter to organize notes, tasks, and documents.
              </p>
            ) : (
              <div className="space-y-2">
                {activity.matters.slice(0, 2).map((matter) => (
                  <Link
                    key={matter.id}
                    href="/dashboard/matters"
                    className="flex items-center justify-between gap-2 rounded-lg border border-ink-100/80 bg-paper/40 px-3 py-2 text-xs transition-colors hover:border-brass/40 hover:bg-paper"
                  >
                    <span className="truncate font-medium text-ink">{matter.title}</span>
                    <span className="shrink-0 font-mono text-[10px] text-brass-600">
                      {matter.practice_area || 'General'}
                    </span>
                  </Link>
                ))}
                {activity.upcomingTasks.slice(0, 2).map((task) => (
                  <Link
                    key={task.id}
                    href="/dashboard/matters"
                    className="flex items-center justify-between gap-2 rounded-lg border border-brass/20 bg-brass/5 px-3 py-1.5 text-xs text-ink"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <CalendarClock size={13} className="shrink-0 text-brass-600" />
                      <span className="truncate">{task.title}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-ink-400">
                      {formatShortDate(task.due_date)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Saved searches */}
          <div className="flex flex-col rounded-xl border border-ink-100 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-display text-base font-medium text-ink">
                <Bookmark size={16} className="text-brass-600" />
                Saved research
              </span>
              <Link href="/dashboard/search" className="font-mono text-[11px] text-brass-600 hover:text-ink">
                Search law
              </Link>
            </div>
            {activity.savedSearches.length === 0 ? (
              <p className="text-xs leading-5 text-ink-400">
                No saved searches yet. Save queries in Legal Research to revisit statutes and sections quickly.
              </p>
            ) : (
              <ul className="space-y-2">
                {activity.savedSearches.map((saved) => (
                  <li key={saved.id}>
                    <Link
                      href={`/dashboard/search?q=${encodeURIComponent(saved.query)}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-ink-100/80 bg-paper/40 px-3 py-2 text-xs transition-colors hover:border-brass/40 hover:bg-paper"
                    >
                      <span className="truncate font-medium text-ink">{saved.title || saved.query}</span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-400">
                        {formatShortDate(saved.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Recent AI agent runs */}
          <div className="flex flex-col rounded-xl border border-ink-100 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-display text-base font-medium text-ink">
                <Bot size={16} className="text-brass-600" />
                Recent AI agent runs
              </span>
              <Link href="/dashboard/agents" className="font-mono text-[11px] text-brass-600 hover:text-ink">
                All agents
              </Link>
            </div>
            {activity.agentRuns.length === 0 ? (
              <p className="text-xs leading-5 text-ink-400">
                No agent runs yet. Run specialized agents for citation verification, contract review, or compliance checks.
              </p>
            ) : (
              <ul className="space-y-2">
                {activity.agentRuns.map((run) => (
                  <li key={run.id}>
                    <Link
                      href="/dashboard/agents"
                      className="flex items-center justify-between gap-2 rounded-lg border border-ink-100/80 bg-paper/40 px-3 py-2 text-xs transition-colors hover:border-brass/40 hover:bg-paper"
                    >
                      <span className="truncate font-medium capitalize text-ink">
                        {run.agent_type.replace(/_/g, ' ')}
                      </span>
                      <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-400 ring-1 ring-ink-100">
                        {run.status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Unread notifications */}
          <div className="flex flex-col rounded-xl border border-ink-100 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-display text-base font-medium text-ink">
                <Bell size={16} className="text-brass-600" />
                Unread notifications
              </span>
              <Link href="/dashboard/notifications" className="font-mono text-[11px] text-brass-600 hover:text-ink">
                View inbox
              </Link>
            </div>
            {activity.notifications.length === 0 ? (
              <p className="text-xs leading-5 text-ink-400">
                You are all caught up. Sync upcoming task and compliance deadlines from the Notifications inbox.
              </p>
            ) : (
              <ul className="space-y-2">
                {activity.notifications.map((notif) => (
                  <li key={notif.id}>
                    <Link
                      href="/dashboard/notifications"
                      className="block rounded-lg border border-ink-100/80 bg-paper/40 px-3 py-2 text-xs transition-colors hover:border-brass/40 hover:bg-paper"
                    >
                      <span className="block truncate font-medium text-ink">{notif.title}</span>
                      {notif.body && <span className="mt-0.5 block truncate text-[11px] text-ink-400">{notif.body}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="workflow-heading" className="mb-10 rounded-2xl border border-ink-100 bg-white p-5 sm:p-7">
        <div className="mb-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-brass-600">A practical path</p>
          <h2 id="workflow-heading" className="mt-1 font-display text-2xl font-medium tracking-tight text-ink">
            From a question to a better-informed next step
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-400">
            Move at your own pace. LegalLens provides information, not legal advice; seek a qualified lawyer for decisions about your situation.
          </p>
        </div>
        <ol className="grid gap-4 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-4">
          {WORKFLOW_STEPS.map(({ href, Icon, title, description }, index) => (
            <li key={href} className="workflow-step h-full" style={{ animationDelay: `${index * 80}ms` }}>
              <Link
                href={href}
                className="group flex h-full flex-col justify-between gap-4 rounded-xl border border-ink-100 bg-paper/40 p-5 transition-all hover:-translate-y-0.5 hover:border-brass/40 hover:bg-white hover:shadow-[0_10px_24px_rgba(20,38,30,0.07)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-brass-400">
                    {index + 1}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-brass-600 ring-1 ring-ink-100/80 transition-colors group-hover:bg-paper">
                      <Icon size={16} />
                    </span>
                    <ArrowRight size={15} className="shrink-0 text-ink-400/60 transition-all group-hover:translate-x-0.5 group-hover:text-brass-600" aria-hidden="true" />
                  </div>
                </div>
                <div>
                  <span className="block font-display text-base font-medium leading-snug text-ink">
                    {title}
                  </span>
                  <span className="mt-1.5 block text-xs leading-5 text-ink-400">{description}</span>
                </div>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="relative mb-10 overflow-hidden rounded-2xl bg-ink text-paper shadow-[0_16px_44px_rgba(20,38,30,0.13)]">
        <div className="absolute -right-24 -top-36 h-80 w-80 rounded-full border border-brass/20" />
        <div className="absolute -right-8 -top-20 h-60 w-60 rounded-full border border-brass/15" />
        <div className="relative max-w-3xl px-6 py-8 sm:px-9 sm:py-10">
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.18em] text-brass-400">
            Start with a question
          </p>
          <h2 className="max-w-2xl font-display text-3xl font-medium leading-tight tracking-[-0.035em] sm:text-4xl">
            What would you like to understand?
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-6 text-paper/70 sm:text-base">
            Ask in plain language. Review the explanation alongside its
            citations and source material.
          </p>
          <Link
            href="/dashboard/ask"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-brass px-4 py-3 text-sm font-semibold text-ink transition-colors hover:bg-brass-400"
          >
            <MessageSquareText size={17} /> Ask a legal question <ArrowRight size={16} />
          </Link>
        </div>
      </section>

      <section aria-labelledby="tools-heading" className="mb-10">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-brass-600">Explore</p>
            <h2 id="tools-heading" className="mt-1 font-display text-2xl font-medium tracking-tight text-ink">
              Your tools
            </h2>
          </div>
          <BookOpenText size={21} className="mb-1 text-brass-600" />
        </div>
        <Stagger className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
          {TOOLS.map(({ href, Icon, title, description, category }) => (
            <StaggerItem key={href} className="h-full">
            <Link
              href={href}
              className="group flex h-full min-h-40 flex-col rounded-xl border border-ink-100 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-brass/50 hover:shadow-[0_12px_28px_rgba(20,38,30,0.08)] active:translate-y-0"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper text-brass-600 transition-colors group-hover:bg-ink group-hover:text-brass-400">
                  <Icon size={20} strokeWidth={1.8} />
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-400">{category}</span>
              </div>
              <span className="mt-4 flex items-center justify-between gap-3 font-display text-lg font-medium tracking-tight text-ink">
                {title}
                <ArrowUpRight size={16} className="shrink-0 text-ink-100 transition-colors group-hover:text-brass-600" />
              </span>
              <span className="mt-1 text-sm leading-6 text-ink-400">{description}</span>
            </Link>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      <section aria-labelledby="question-ideas-heading" className="mb-10 rounded-xl border border-ink-100 bg-white p-5 sm:p-7">
        <div className="mb-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-brass-600">Need a starting point?</p>
          <h2 id="question-ideas-heading" className="mt-1 font-display text-xl font-medium text-ink">
            Questions you can explore
          </h2>
        </div>
        <ul className="grid gap-2 lg:grid-cols-3">
          {STARTING_QUESTIONS.map((question) => (
            <li key={question}>
              <Link
                href={`/dashboard/ask?prompt=${encodeURIComponent(question)}`}
                className="flex h-full items-center justify-between gap-3 rounded-lg border border-ink-100 bg-paper/50 p-3.5 text-sm leading-5 text-ink-400 transition-colors hover:border-brass/40 hover:bg-paper hover:text-ink"
              >
                {question}
                <ArrowRight size={15} className="shrink-0 text-brass-600" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <aside className="flex flex-col gap-3 rounded-xl border border-brass/25 bg-white p-4 text-sm leading-6 text-ink-400 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <p>
          <strong className="font-semibold text-ink">A note on legal information:</strong>{' '}
          LegalLens is not a law firm and does not provide legal advice.
        </p>
        <Link href="/dashboard/lawyers" className="inline-flex shrink-0 items-center gap-1 font-medium text-brass-600 hover:text-ink">
          Find legal support <ArrowRight size={15} />
        </Link>
      </aside>
    </div>
  )
}
