'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Bot,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  Circle,
  CircleCheck,
  Clock,
  FileText,
  LoaderCircle,
  NotebookPen,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { runLegalAgent, type AgentRunResponse } from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'

interface MatterTask {
  id: string
  matter_id: string
  title: string
  due_date: string | null
  completed_at: string | null
}

interface MatterNote {
  id: string
  matter_id: string
  title: string
  content: string
  created_at: string
}

interface MatterTimelineEvent {
  id: string
  matter_id: string
  event_date: string
  title: string
  description: string | null
  event_type: 'filing' | 'hearing' | 'deadline' | 'correspondence' | 'evidence' | 'milestone' | 'other'
}

interface MatterDocumentLink {
  matter_id: string
  document_id: string
  role: 'evidence' | 'contract' | 'pleading' | 'correspondence' | 'other'
  notes: string | null
}

interface UserDocOption {
  id: string
  original_filename: string
  processing_status: string
}

interface LegalMatter {
  id: string
  title: string
  practice_area: string
  jurisdiction: string
  status: 'open' | 'closed'
  created_at: string
  tasks: MatterTask[]
  notes: MatterNote[]
  timeline: MatterTimelineEvent[]
  documents: MatterDocumentLink[]
}

type MatterTab = 'tasks' | 'notes' | 'timeline' | 'documents' | 'ai'

const PRACTICE_AREAS = [
  'General',
  'Employment',
  'Housing and tenancy',
  'Family',
  'Business and contracts',
  'Consumer',
  'Property',
  'Criminal',
  'Other',
]

const TIMELINE_TYPES: MatterTimelineEvent['event_type'][] = [
  'filing',
  'hearing',
  'deadline',
  'correspondence',
  'evidence',
  'milestone',
  'other',
]

const DOC_ROLES: MatterDocumentLink['role'][] = [
  'evidence',
  'contract',
  'pleading',
  'correspondence',
  'other',
]

export default function MattersPage() {
  const [matters, setMatters] = useState<LegalMatter[]>([])
  const [userDocs, setUserDocs] = useState<UserDocOption[]>([])
  const [title, setTitle] = useState('')
  const [practiceArea, setPracticeArea] = useState(PRACTICE_AREAS[0])

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all')
  const [activeTabs, setActiveTabs] = useState<Record<string, MatterTab>>({})

  const [taskTitles, setTaskTitles] = useState<Record<string, string>>({})
  const [taskDates, setTaskDates] = useState<Record<string, string>>({})

  const [noteTitles, setNoteTitles] = useState<Record<string, string>>({})
  const [noteBodies, setNoteBodies] = useState<Record<string, string>>({})

  const [eventDates, setEventDates] = useState<Record<string, string>>({})
  const [eventTitles, setEventTitles] = useState<Record<string, string>>({})
  const [eventTypes, setEventTypes] = useState<Record<string, MatterTimelineEvent['event_type']>>({})
  const [eventDescriptions, setEventDescriptions] = useState<Record<string, string>>({})

  const [linkDocIds, setLinkDocIds] = useState<Record<string, string>>({})
  const [linkRoles, setLinkRoles] = useState<Record<string, MatterDocumentLink['role']>>({})
  const [linkNotes, setLinkNotes] = useState<Record<string, string>>({})

  const [providerConsent, setProviderConsent] = useState(false)
  const [aiSummaries, setAiSummaries] = useState<Record<string, AgentRunResponse>>({})
  const [summarizingMatterId, setSummarizingMatterId] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [savingMatter, setSavingMatter] = useState(false)
  const [savingItemKey, setSavingItemKey] = useState<string | null>(null)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadMatters = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const supabase = createClient()
      const { data: matterRows, error: matterError } = await supabase
        .from('legal_matters')
        .select('id, title, practice_area, jurisdiction, status, created_at')
        .order('created_at', { ascending: false })
      if (matterError) throw matterError

      const { data: docsRows } = await supabase
        .from('user_documents')
        .select('id, original_filename, processing_status')
        .order('created_at', { ascending: false })
      if (Array.isArray(docsRows)) {
        setUserDocs(docsRows as UserDocOption[])
      }

      const rows = matterRows ?? []
      if (rows.length === 0) {
        setMatters([])
        return
      }

      const matterIds = rows.map((matter) => matter.id)
      const [taskRes, notesRes, timelineRes, linkRes] = await Promise.allSettled([
        supabase
          .from('legal_matter_tasks')
          .select('id, matter_id, title, due_date, completed_at')
          .in('matter_id', matterIds)
          .order('due_date', { ascending: true }),
        supabase
          .from('legal_matter_notes')
          .select('id, matter_id, title, content, created_at')
          .in('matter_id', matterIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('legal_matter_timeline')
          .select('id, matter_id, event_date, title, description, event_type')
          .in('matter_id', matterIds)
          .order('event_date', { ascending: true }),
        supabase
          .from('legal_matter_documents')
          .select('matter_id, document_id, role, notes')
          .in('matter_id', matterIds),
      ])

      const taskRows = taskRes.status === 'fulfilled' && !taskRes.value.error ? (taskRes.value.data ?? []) : []
      const noteRows = notesRes.status === 'fulfilled' && !notesRes.value.error ? (notesRes.value.data ?? []) : []
      const timelineRows = timelineRes.status === 'fulfilled' && !timelineRes.value.error ? (timelineRes.value.data ?? []) : []
      const linkRows = linkRes.status === 'fulfilled' && !linkRes.value.error ? (linkRes.value.data ?? []) : []

      setMatters(
        rows.map((matter) => ({
          ...matter,
          status: matter.status as LegalMatter['status'],
          tasks: (taskRows as MatterTask[]).filter((t) => t.matter_id === matter.id),
          notes: (noteRows as MatterNote[]).filter((n) => n.matter_id === matter.id),
          timeline: (timelineRows as MatterTimelineEvent[]).filter((e) => e.matter_id === matter.id),
          documents: (linkRows as MatterDocumentLink[]).filter((d) => d.matter_id === matter.id),
        })),
      )
    } catch (loadError) {
      console.error('Could not load legal matters:', loadError)
      setError('Unable to load your matters. Please refresh and try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      void loadMatters()
      hasCurrentConsent(CONSENT_PURPOSES.privateDocuments).then((current) => {
        if (active && current) setProviderConsent(true)
      })
    })
    return () => {
      active = false
    }
  }, [loadMatters])

  const filteredMatters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return matters.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false
      if (!q) return true
      return (
        m.title.toLowerCase().includes(q) ||
        m.practice_area.toLowerCase().includes(q) ||
        m.notes.some((n) => n.title.toLowerCase().includes(q)) ||
        m.tasks.some((t) => t.title.toLowerCase().includes(q))
      )
    })
  }, [matters, searchQuery, statusFilter])

  function getTab(matterId: string): MatterTab {
    return activeTabs[matterId] ?? 'tasks'
  }

  function setTab(matterId: string, next: MatterTab) {
    setActiveTabs((prev) => ({ ...prev, [matterId]: next }))
  }

  async function handleCreateMatter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setError('Enter a short matter name.')
      return
    }

    setSavingMatter(true)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!user) throw new Error('Your session has expired. Sign in and try again.')

      const { error: insertError } = await supabase.from('legal_matters').insert({
        owner_id: user.id,
        title: trimmedTitle,
        practice_area: practiceArea,
        jurisdiction: 'Nigeria',
      })
      if (insertError) throw insertError
      setTitle('')
      setNotice('Matter created.')
      await loadMatters()
    } catch (createError) {
      console.error('Could not create a legal matter:', createError)
      setError(createError instanceof Error ? createError.message : 'Unable to create this matter.')
    } finally {
      setSavingMatter(false)
    }
  }

  async function handleCreateTask(event: FormEvent<HTMLFormElement>, matterId: string) {
    event.preventDefault()
    const taskTitle = taskTitles[matterId]?.trim()
    if (!taskTitle) return

    setSavingItemKey(`task:${matterId}`)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const { error: insertError } = await supabase.from('legal_matter_tasks').insert({
        owner_id: user.id,
        matter_id: matterId,
        title: taskTitle,
        due_date: taskDates[matterId] || null,
      })
      if (insertError) throw insertError
      setTaskTitles((current) => ({ ...current, [matterId]: '' }))
      setTaskDates((current) => ({ ...current, [matterId]: '' }))
      setNotice('Task added.')
      await loadMatters()
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Unable to add this task.')
    } finally {
      setSavingItemKey(null)
    }
  }

  async function toggleTask(task: MatterTask) {
    setUpdatingId(task.id)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const { error: updateError } = await supabase
        .from('legal_matter_tasks')
        .update({ completed_at: task.completed_at ? null : new Date().toISOString() })
        .eq('id', task.id)
      if (updateError) throw updateError
      setNotice(task.completed_at ? 'Task reopened.' : 'Task marked complete.')
      await loadMatters()
    } catch {
      setError('Unable to update this task. Please try again.')
    } finally {
      setUpdatingId(null)
    }
  }

  async function toggleMatter(matter: LegalMatter) {
    setUpdatingId(matter.id)
    setError('')
    setNotice('')
    try {
      const supabase = createClient()
      const { error: updateError } = await supabase
        .from('legal_matters')
        .update({ status: matter.status === 'open' ? 'closed' : 'open', updated_at: new Date().toISOString() })
        .eq('id', matter.id)
      if (updateError) throw updateError
      setNotice(matter.status === 'open' ? 'Matter closed.' : 'Matter reopened.')
      await loadMatters()
    } catch {
      setError('Unable to update this matter. Please try again.')
    } finally {
      setUpdatingId(null)
    }
  }

  async function handleAddNote(event: FormEvent<HTMLFormElement>, matterId: string) {
    event.preventDefault()
    const nTitle = noteTitles[matterId]?.trim()
    const nBody = noteBodies[matterId]?.trim()
    if (!nTitle || !nBody) return

    setSavingItemKey(`note:${matterId}`)
    setError('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const { error: insertErr } = await supabase.from('legal_matter_notes').insert({
        matter_id: matterId,
        owner_id: user.id,
        title: nTitle,
        content: nBody,
      })
      if (insertErr) throw insertErr
      setNoteTitles((p) => ({ ...p, [matterId]: '' }))
      setNoteBodies((p) => ({ ...p, [matterId]: '' }))
      setNotice('Case note saved.')
      await loadMatters()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save case note.')
    } finally {
      setSavingItemKey(null)
    }
  }

  async function handleDeleteNote(noteId: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase.from('legal_matter_notes').delete().eq('id', noteId)
    if (delErr) {
      setError(delErr.message)
      return
    }
    await loadMatters()
  }

  async function handleAddTimeline(event: FormEvent<HTMLFormElement>, matterId: string) {
    event.preventDefault()
    const eDate = eventDates[matterId]
    const eTitle = eventTitles[matterId]?.trim()
    if (!eDate || !eTitle) return

    setSavingItemKey(`timeline:${matterId}`)
    setError('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const { error: insertErr } = await supabase.from('legal_matter_timeline').insert({
        matter_id: matterId,
        owner_id: user.id,
        event_date: eDate,
        title: eTitle,
        event_type: eventTypes[matterId] ?? 'milestone',
        description: eventDescriptions[matterId]?.trim() || null,
      })
      if (insertErr) throw insertErr
      setEventDates((p) => ({ ...p, [matterId]: '' }))
      setEventTitles((p) => ({ ...p, [matterId]: '' }))
      setEventDescriptions((p) => ({ ...p, [matterId]: '' }))
      setNotice('Timeline entry added.')
      await loadMatters()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add timeline entry.')
    } finally {
      setSavingItemKey(null)
    }
  }

  async function handleDeleteTimeline(entryId: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase.from('legal_matter_timeline').delete().eq('id', entryId)
    if (delErr) {
      setError(delErr.message)
      return
    }
    await loadMatters()
  }

  async function handleLinkDocument(event: FormEvent<HTMLFormElement>, matterId: string) {
    event.preventDefault()
    const docId = linkDocIds[matterId]
    if (!docId) return

    setSavingItemKey(`doc:${matterId}`)
    setError('')
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Your session has expired.')

      const { error: insertErr } = await supabase.from('legal_matter_documents').insert({
        matter_id: matterId,
        document_id: docId,
        owner_id: user.id,
        role: linkRoles[matterId] ?? 'evidence',
        notes: linkNotes[matterId]?.trim() || null,
      })
      if (insertErr) throw insertErr
      setLinkDocIds((p) => ({ ...p, [matterId]: '' }))
      setLinkNotes((p) => ({ ...p, [matterId]: '' }))
      setNotice('Document linked to matter.')
      await loadMatters()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to link document.')
    } finally {
      setSavingItemKey(null)
    }
  }

  async function handleUnlinkDocument(matterId: string, documentId: string) {
    const supabase = createClient()
    const { error: delErr } = await supabase
      .from('legal_matter_documents')
      .delete()
      .eq('matter_id', matterId)
      .eq('document_id', documentId)
    if (delErr) {
      setError(delErr.message)
      return
    }
    await loadMatters()
  }

  async function handleRunCaseSummary(matterId: string) {
    if (!providerConsent) {
      setError('Confirm AI consent under the AI Case Summary tab before generating a synthesis.')
      return
    }
    setSummarizingMatterId(matterId)
    setError('')
    try {
      await ensureConsent(CONSENT_PURPOSES.privateDocuments)
      const result = await runLegalAgent('case_analysis', { matter_id: matterId })
      setAiSummaries((prev) => ({ ...prev, [matterId]: result }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run Case Analysis Agent.')
    } finally {
      setSummarizingMatterId(null)
    }
  }

  const docNameById = useMemo(
    () => new Map(userDocs.map((d) => [d.id, d.original_filename])),
    [userDocs],
  )

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
 <p className="font-mono text-[11px] text-brass-600">
          Matters &amp; cases
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Keep every deadline and record in one place.
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-400">
          Organize tasks, case notes, timelines, and linked files so nothing slips through the cracks. Confirm court deadlines with your lawyer.
        </p>
      </header>

      {error && <p role="alert" className="mb-5 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">{error}</p>}
      {notice && <p role="status" className="mb-5 rounded-md border border-ink/15 bg-white p-3 text-sm text-ink">{notice}</p>}

      <form onSubmit={handleCreateMatter} className="mb-7 rounded-lg border border-ink/10 bg-white p-4 sm:p-5">
        <h2 className="font-display text-base font-medium text-ink">Create a matter</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-end">
          <label className="text-xs font-medium text-ink">
            Matter name
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
              required
              placeholder="For example: Lekki Tenancy Renewal & Deposit"
              className="mt-1 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
            />
          </label>
          <label className="text-xs font-medium text-ink">
            Practice area
            <select
              value={practiceArea}
              onChange={(event) => setPracticeArea(event.target.value)}
              className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-white px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
            >
              {PRACTICE_AREAS.map((area) => (
                <option key={area}>{area}</option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={savingMatter}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
          >
            {savingMatter ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}
            Start new matter
          </button>
        </div>
      </form>

      <section aria-labelledby="matters-heading">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="matters-heading" className="font-display text-lg font-medium text-ink">
            Your matters ({filteredMatters.length})
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative">
              <span className="sr-only">Filter matters</span>
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search matters"
                className="min-h-9 rounded-md border border-ink/15 bg-white py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
              />
            </label>
            <div className="flex gap-3 border-b border-ink/10 text-xs">
              {(['all', 'open', 'closed'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`border-b-2 pb-1.5 capitalize transition-colors ${
                    statusFilter === status
                      ? 'border-ink font-semibold text-ink'
                      : 'border-transparent text-ink-400 hover:text-ink'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && <p role="status" className="py-6 text-sm text-ink-400">Loading your private matters...</p>}
        {!loading && filteredMatters.length === 0 && !error && (
          <div className="rounded-lg border border-ink/10 bg-white p-8 text-center">
            <BriefcaseBusiness size={20} className="mx-auto text-brass-600" />
            <p className="mt-2 text-sm font-medium text-ink">No matching matters</p>
            <p className="mt-1 text-xs text-ink-400">
              {matters.length === 0
                ? 'Create a matter above to organize tasks, case notes, timeline entries, and linked files.'
                : 'Adjust your search or status filter.'}
            </p>
          </div>
        )}

        <ul className="space-y-4">
          {filteredMatters.map((matter) => {
            const tab = getTab(matter.id)
            const openTasks = matter.tasks.filter((task) => !task.completed_at).length
            return (
              <li key={matter.id} className="rounded-lg border border-ink/10 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-medium text-ink">{matter.title}</h3>
                      <span
 className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                          matter.status === 'open' ? 'bg-ink/5 text-ink-600' : 'bg-paper text-brass-600'
                        }`}
                      >
                        {matter.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-ink-400">
                      {matter.practice_area}, {openTasks} open {openTasks === 1 ? 'task' : 'tasks'},{' '}
                      {matter.notes.length} notes, {matter.timeline.length} events, {matter.documents.length} files
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleMatter(matter)}
                    disabled={updatingId === matter.id}
                    className="rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink-400 transition-colors hover:bg-paper hover:text-ink disabled:opacity-50"
                  >
                    {updatingId === matter.id ? 'Saving...' : matter.status === 'open' ? 'Close matter' : 'Reopen matter'}
                  </button>
                </div>

                {/* Hairline Matter Tabs */}
                <div className="mt-4 flex flex-nowrap gap-4 overflow-x-auto border-b border-ink/10 text-xs">
                  {[
                    { id: 'tasks', label: `Tasks (${matter.tasks.length})`, Icon: CircleCheck },
                    { id: 'notes', label: `Notes (${matter.notes.length})`, Icon: NotebookPen },
                    { id: 'timeline', label: `Timeline (${matter.timeline.length})`, Icon: Clock },
                    { id: 'documents', label: `Evidence (${matter.documents.length})`, Icon: FileText },
                    { id: 'ai', label: 'AI summary', Icon: Bot },
                  ].map(({ id, label, Icon }) => {
                    const active = tab === id
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTab(matter.id, id as MatterTab)}
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 pb-2 transition-colors ${
                          active
                            ? 'border-ink font-semibold text-ink'
                            : 'border-transparent text-ink-400 hover:text-ink'
                        }`}
                      >
                        <Icon size={13} />
                        {label}
                      </button>
                    )
                  })}
                </div>

                {tab === 'tasks' && (
                  <div className="mt-4">
                    {matter.tasks.length === 0 ? (
                      <p className="text-xs text-ink-400">
                        {matter.status === 'open'
                          ? 'No tasks added for this matter yet.'
                          : 'This matter is closed with no recorded tasks.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-ink/10 border-b border-ink/10">
                        {matter.tasks.map((task) => {
                          const overdue = Boolean(
                            task.due_date && task.due_date < localDateString() && !task.completed_at,
                          )
                          return (
                            <li key={task.id} className="flex items-center gap-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => void toggleTask(task)}
                                disabled={updatingId === task.id}
                                aria-label={task.completed_at ? `Reopen ${task.title}` : `Mark ${task.title} complete`}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-brass-600 hover:bg-paper disabled:opacity-50"
                              >
                                {updatingId === task.id ? (
                                  <LoaderCircle size={15} className="animate-spin" />
                                ) : task.completed_at ? (
                                  <CircleCheck size={17} />
                                ) : (
                                  <Circle size={17} />
                                )}
                              </button>
                              <span
                                className={`min-w-0 flex-1 text-sm ${
                                  task.completed_at ? 'text-ink-400 line-through' : 'text-ink'
                                }`}
                              >
                                {task.title}
                              </span>
                              {task.due_date && (
                                <span
                                  className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] ${
                                    overdue ? 'font-medium text-seal' : 'text-ink-400'
                                  }`}
                                >
                                  <CalendarDays size={13} />
                                  {overdue ? 'Past: ' : ''}
                                  {formatDate(task.due_date)}
                                </span>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    {matter.status === 'open' && (
                      <form
                        onSubmit={(event) => void handleCreateTask(event, matter.id)}
                        className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_11rem_auto]"
                      >
                        <input
                          aria-label={`New task title for ${matter.title}`}
                          value={taskTitles[matter.id] ?? ''}
                          onChange={(event) => setTaskTitles((c) => ({ ...c, [matter.id]: event.target.value }))}
                          maxLength={160}
                          required
                          placeholder="Add a follow-up task"
                          className="min-h-9 rounded-md border border-ink/15 px-3 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                        />
                        <input
                          type="date"
                          aria-label={`New task due date for ${matter.title}`}
                          value={taskDates[matter.id] ?? ''}
                          onChange={(event) => setTaskDates((c) => ({ ...c, [matter.id]: event.target.value }))}
                          className="min-h-9 rounded-md border border-ink/15 px-3 text-xs text-ink focus:border-brass focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={savingItemKey === `task:${matter.id}`}
                          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
                        >
                          <Plus size={14} /> Add task
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {tab === 'notes' && (
                  <div className="mt-4 space-y-4">
                    {matter.notes.length > 0 && (
                      <ul className="divide-y divide-ink/10 rounded-md border border-ink/10 bg-[#F8F7F4]">
                        {matter.notes.map((note) => (
                          <li key={note.id} className="p-3.5 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-medium text-ink">{note.title}</p>
                                <p className="font-mono text-[10px] text-ink-400">
                                  {new Date(note.created_at).toLocaleDateString()}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleDeleteNote(note.id)}
                                aria-label={`Delete note ${note.title}`}
                                className="rounded p-1 text-ink-400 hover:text-seal"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            <p className="mt-2 whitespace-pre-line break-words text-xs leading-6 text-ink-400">{note.content}</p>
                          </li>
                        ))}
                      </ul>
                    )}

                    <form onSubmit={(event) => void handleAddNote(event, matter.id)} className="space-y-2.5">
                      <input
                        aria-label={`Note heading for ${matter.title}`}
                        value={noteTitles[matter.id] ?? ''}
                        onChange={(event) => setNoteTitles((p) => ({ ...p, [matter.id]: event.target.value }))}
                        required
                        maxLength={160}
                        placeholder="Note heading (e.g. Call with landlord)"
                        className="min-h-9 w-full rounded-md border border-ink/15 px-3 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                      />
                      <textarea
                        aria-label={`Note content for ${matter.title}`}
                        value={noteBodies[matter.id] ?? ''}
                        onChange={(event) => setNoteBodies((p) => ({ ...p, [matter.id]: event.target.value }))}
                        required
                        rows={3}
                        maxLength={8000}
                        placeholder="Record factual observations, dates, and reference numbers"
                        className="w-full rounded-md border border-ink/15 p-3 text-sm text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingItemKey === `note:${matter.id}`}
                        className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-xs font-medium text-white hover:bg-ink-600"
                      >
                        <Plus size={14} /> Save note
                      </button>
                    </form>
                  </div>
                )}

                {tab === 'timeline' && (
                  <div className="mt-4 space-y-4">
                    {matter.timeline.length > 0 && (
                      <ol className="space-y-2 border-l-2 border-brass/50 pl-4">
                        {matter.timeline.map((ev) => (
                          <li key={ev.id} className="rounded-md border border-ink/10 bg-[#F8F7F4] p-3 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <div>
 <p className="font-mono text-[10px] text-brass-600">
                                  {formatDate(ev.event_date)} ({ev.event_type})
                                </p>
                                <p className="font-medium text-ink">{ev.title}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleDeleteTimeline(ev.id)}
                                aria-label={`Delete timeline event ${ev.title}`}
                                className="rounded p-1 text-ink-400 hover:text-seal"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            {ev.description && <p className="mt-1 text-xs text-ink-400">{ev.description}</p>}
                          </li>
                        ))}
                      </ol>
                    )}

                    <form
                      onSubmit={(event) => void handleAddTimeline(event, matter.id)}
                      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
                    >
                      <input
                        type="date"
                        aria-label={`Timeline event date for ${matter.title}`}
                        required
                        value={eventDates[matter.id] ?? ''}
                        onChange={(event) => setEventDates((p) => ({ ...p, [matter.id]: event.target.value }))}
                        className="min-h-9 rounded-md border border-ink/15 px-3 text-xs text-ink focus:border-brass focus:outline-none"
                      />
                      <select
                        aria-label={`Timeline event type for ${matter.title}`}
                        value={eventTypes[matter.id] ?? 'milestone'}
                        onChange={(event) =>
                          setEventTypes((p) => ({
                            ...p,
                            [matter.id]: event.target.value as MatterTimelineEvent['event_type'],
                          }))
                        }
                        className="min-h-9 rounded-md border border-ink/15 bg-white px-3 text-xs capitalize text-ink focus:border-brass focus:outline-none"
                      >
                        {TIMELINE_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        aria-label={`Timeline event title for ${matter.title}`}
                        maxLength={180}
                        value={eventTitles[matter.id] ?? ''}
                        onChange={(event) => setEventTitles((p) => ({ ...p, [matter.id]: event.target.value }))}
                        placeholder="Event title"
                        className="min-h-9 rounded-md border border-ink/15 px-3 text-xs text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none sm:col-span-2"
                      />
                      <input
                        aria-label={`Timeline event details for ${matter.title}`}
                        value={eventDescriptions[matter.id] ?? ''}
                        onChange={(event) =>
                          setEventDescriptions((p) => ({ ...p, [matter.id]: event.target.value }))
                        }
                        placeholder="Optional details"
                        className="min-h-9 rounded-md border border-ink/15 px-3 text-xs text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none sm:col-span-2 xl:col-span-3"
                      />
                      <button
                        type="submit"
                        disabled={savingItemKey === `timeline:${matter.id}`}
                        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-white hover:bg-ink-600"
                      >
                        <Plus size={14} /> Add event
                      </button>
                    </form>
                  </div>
                )}

                {tab === 'documents' && (
                  <div className="mt-4 space-y-4">
                    {matter.documents.length > 0 && (
                      <ul className="divide-y divide-ink/10 rounded-md border border-ink/10 bg-[#F8F7F4]">
                        {matter.documents.map((doc) => (
                          <li
                            key={doc.document_id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <p className="font-medium text-ink">
                                {docNameById.get(doc.document_id) ?? 'Private uploaded document'}
                              </p>
 <p className="font-mono text-[10px] text-brass-600">
                                {doc.role}
                                {doc.notes ? `: ${doc.notes}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleUnlinkDocument(matter.id, doc.document_id)}
                              className="rounded p-1 text-ink-400 hover:text-seal"
                              aria-label="Unlink document"
                            >
                              <Trash2 size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <form
                      onSubmit={(event) => void handleLinkDocument(event, matter.id)}
                      className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_9rem_auto]"
                    >
                      <select
                        required
                        aria-label={`Select document to link to ${matter.title}`}
                        value={linkDocIds[matter.id] ?? ''}
                        onChange={(event) => setLinkDocIds((p) => ({ ...p, [matter.id]: event.target.value }))}
                        className="min-h-9 rounded-md border border-ink/15 bg-white px-3 text-xs text-ink focus:border-brass focus:outline-none"
                      >
                        <option value="">Select uploaded document</option>
                        {userDocs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.original_filename} ({d.processing_status})
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={`Select role for document linked to ${matter.title}`}
                        value={linkRoles[matter.id] ?? 'evidence'}
                        onChange={(event) =>
                          setLinkRoles((p) => ({
                            ...p,
                            [matter.id]: event.target.value as MatterDocumentLink['role'],
                          }))
                        }
                        className="min-h-9 rounded-md border border-ink/15 bg-white px-3 text-xs capitalize text-ink focus:border-brass focus:outline-none"
                      >
                        {DOC_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        disabled={savingItemKey === `doc:${matter.id}` || userDocs.length === 0}
                        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                      >
                        <Plus size={14} /> Link file
                      </button>
                    </form>
                  </div>
                )}

                {tab === 'ai' && (
                  <div className="mt-4 space-y-4">
                    <label className="flex items-start gap-2 text-xs text-ink-400">
                      <input
                        type="checkbox"
                        checked={providerConsent}
                        onChange={(event) => setProviderConsent(event.target.checked)}
                        className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
                      />
                      <span>
                        I consent to sending this matter&apos;s notes, tasks, timeline, and linked document excerpts through zero-data-retention AI providers for case organization and gap analysis.
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={summarizingMatterId === matter.id || !providerConsent}
                      onClick={() => void handleRunCaseSummary(matter.id)}
                      className="inline-flex items-center gap-2 rounded-md bg-ink px-3.5 py-2 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
                    >
                      {summarizingMatterId === matter.id ? (
                        <LoaderCircle size={13} className="animate-spin" />
                      ) : (
                        <Bot size={13} />
                      )}
                      {summarizingMatterId === matter.id ? 'Summarizing matter...' : 'Generate AI case summary'}
                    </button>

                    {aiSummaries[matter.id] && (
                      <article className="rounded-md border border-ink/10 bg-[#F8F7F4] p-4">
                        <div className="mb-2.5 flex flex-wrap gap-1.5">
                          {aiSummaries[matter.id].steps.map((s) => (
                            <span
                              key={s.step}
                              className="rounded border border-ink/10 bg-white px-2 py-0.5 font-mono text-[10px] text-ink-400"
                            >
                              {s.step}. {s.status}
                            </span>
                          ))}
                        </div>
                        <p className="whitespace-pre-line text-sm leading-6 text-ink">
                          {aiSummaries[matter.id].output_text}
                        </p>
                      </article>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <p className="mt-7 flex items-start gap-2 text-xs leading-5 text-ink-400">
        <Check size={14} className="mt-0.5 shrink-0 text-brass-600" />
        Your private matter records are separate from the authoritative legal corpus unless you explicitly run AI Case Summary.
      </p>
    </div>
  )
}

function localDateString(): string {
  const today = new Date()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')
  return `${today.getFullYear()}-${month}-${day}`
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(year, month - 1, day))
}
