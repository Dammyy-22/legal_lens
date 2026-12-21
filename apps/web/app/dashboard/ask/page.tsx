'use client'

import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  Bookmark,
  Check,
  LoaderCircle,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pencil,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { askLegalQuestion, type AskCitation, type SupportedLanguage } from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'
import {
  deriveConversationTitle,
  getAnswerVerificationBadge,
  getClarifyingSuggestions,
} from '@/lib/legal-triage'
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  startVoiceDictation,
  stopSpeaking,
} from '@/lib/speech'
import { createClient } from '@/lib/supabase/client'

type ConversationSummary = {
  id: string
  title: string | null
  created_at: string
  updated_at: string
  is_saved?: boolean
  language?: string | null
}

type ThreadTurn = {
  id: string
  role: 'user' | 'assistant'
  content: string
  citations: AskCitation[]
  uncertain: boolean
  risk_level: 'standard' | 'high_risk'
  answer_mode?: 'generated' | 'source_extract'
  pii_redacted_count?: number
}

type ChunkRelationRow = {
  id: string
  section?: { label?: string; heading?: string | null } | Array<{ label?: string; heading?: string | null }> | null
  version?:
    | { source?: { title?: string; source_url?: string } | Array<{ title?: string; source_url?: string }> | null }
    | Array<{ source?: { title?: string; source_url?: string } | Array<{ title?: string; source_url?: string }> | null }>
    | null
}

const LANGUAGE_OPTIONS: { value: SupportedLanguage; label: string; speechLang: string }[] = [
  { value: 'en', label: 'English', speechLang: 'en-NG' },
  { value: 'pcm', label: 'Nigerian Pidgin', speechLang: 'en-NG' },
  { value: 'yo', label: 'Yoruba', speechLang: 'yo-NG' },
  { value: 'ig', label: 'Igbo', speechLang: 'ig-NG' },
  { value: 'ha', label: 'Hausa', speechLang: 'ha-NG' },
]

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function AskPageContent() {
  const searchParams = useSearchParams()
  const initialPrompt = searchParams.get('prompt') ?? ''
  const initialConversationId = searchParams.get('conversation') ?? undefined

  const [question, setQuestion] = useState(initialPrompt)
  const [language, setLanguage] = useState<SupportedLanguage>('en')
  const [mode, setMode] = useState<'assistant' | 'issue_analysis'>('assistant')
  const [plainLanguage, setPlainLanguage] = useState(false)
  const [providerConsent, setProviderConsent] = useState(false)
  const [conversationId, setConversationId] = useState<string | undefined>(undefined)
  const [turns, setTurns] = useState<ThreadTurn[]>([])
  const [recentConversations, setRecentConversations] = useState<ConversationSummary[]>([])
  const [threadFilter, setThreadFilter] = useState<'all' | 'saved'>('all')
  const [supportsSaveColumn, setSupportsSaveColumn] = useState(true)
  const [loadingThread, setLoadingThread] = useState(false)
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null)
  const [threadTitleDraft, setThreadTitleDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const [speechInSupported, setSpeechInSupported] = useState(false)
  const [speechOutSupported, setSpeechOutSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null)
  const stopDictationRef = useRef<(() => void) | null>(null)

  // Honor saved Settings assistant preferences (preferred_language & default_plain_language — LL-MED-17).
  useEffect(() => {
    let active = true
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!active || !data.user) return
        const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>
        if (
          meta.preferred_language === 'en' ||
          meta.preferred_language === 'pcm' ||
          meta.preferred_language === 'yo' ||
          meta.preferred_language === 'ig' ||
          meta.preferred_language === 'ha'
        ) {
          setLanguage(meta.preferred_language)
        }
        if (meta.default_plain_language === true) {
          setPlainLanguage(true)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const refreshConversations = useCallback(async () => {
    const supabase = createClient()
    const res = await supabase
      .from('conversations')
      .select('id, title, created_at, updated_at, is_saved, language')
      .order('updated_at', { ascending: false })
      .limit(15)

    let rows: ConversationSummary[] = []
    if (res.error && res.error.code === '42703') {
      setSupportsSaveColumn(false)
      const fallback = await supabase
        .from('conversations')
        .select('id, title, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(15)
      if (Array.isArray(fallback.data)) {
        rows = fallback.data as ConversationSummary[]
      }
    } else if (Array.isArray(res.data)) {
      rows = res.data as ConversationSummary[]
    }

    const isUntitled = (t: string | null | undefined) => {
      const cleaned = (t ?? '').trim().toLowerCase()
      return !cleaned || cleaned === 'untitled conversation'
    }

    const untitled = rows.filter((c) => isUntitled(c.title))
    if (untitled.length > 0) {
      const { data: firstMsgs } = await supabase
        .from('messages')
        .select('conversation_id, content, created_at')
        .in('conversation_id', untitled.map((c) => c.id))
        .eq('role', 'user')
        .order('created_at', { ascending: true })

      const firstByConv = new Map<string, string>()
      if (Array.isArray(firstMsgs)) {
        for (const msg of firstMsgs) {
          if (!firstByConv.has(msg.conversation_id) && typeof msg.content === 'string') {
            firstByConv.set(msg.conversation_id, msg.content)
          }
        }
      }

      const updates: Array<PromiseLike<unknown>> = []
      rows = rows.map((c) => {
        if (!isUntitled(c.title)) return c
        const firstText = firstByConv.get(c.id)
        const derived = firstText ? deriveConversationTitle(firstText) : 'Legal inquiry'
        updates.push(supabase.from('conversations').update({ title: derived }).eq('id', c.id))
        return { ...c, title: derived }
      })
      if (updates.length > 0) {
        void Promise.allSettled(updates)
      }
    }

    setRecentConversations(rows)
  }, [])

  const loadConversation = useCallback(async (targetId: string) => {
    setLoadingThread(true)
    setError(null)
    try {
      const supabase = createClient()
      const { data: msgRows, error: msgError } = await supabase
        .from('messages')
        .select('id, role, content, risk_level, is_uncertain, created_at')
        .eq('conversation_id', targetId)
        .order('created_at', { ascending: true })
        .limit(40)
      if (msgError) throw msgError

      const safeMessages = (msgRows ?? []).filter(
        (m): m is {
          id: string
          role: 'user' | 'assistant'
          content: string
          risk_level: 'standard' | 'high_risk'
          is_uncertain: boolean
          created_at: string
        } => m.role === 'user' || m.role === 'assistant',
      )

      const assistantIds = safeMessages.filter((m) => m.role === 'assistant').map((m) => m.id)
      const citationMap = new Map<string, AskCitation[]>()

      if (assistantIds.length > 0) {
        const { data: citeRows } = await supabase
          .from('citations')
          .select('message_id, chunk_id')
          .in('message_id', assistantIds)

        const chunkIds = [...new Set((citeRows ?? []).map((row) => row.chunk_id).filter(Boolean))]
        const chunkMetaMap = new Map<string, AskCitation>()

        if (chunkIds.length > 0) {
          const { data: chunkRows } = await supabase
            .from('document_chunks')
            .select(
              'id, section:legal_sections(label, heading), version:legal_source_versions(source:legal_sources(title, source_url))',
            )
            .in('id', chunkIds)

          for (const row of (chunkRows ?? []) as ChunkRelationRow[]) {
            const section = firstRelation(row.section)
            const version = firstRelation(row.version)
            const source = firstRelation(version?.source)
            chunkMetaMap.set(row.id, {
              chunk_id: row.id,
              source_title: source?.title ?? 'Verified legal source',
              section_label: section?.label ?? 'Section',
              section_heading: section?.heading ?? null,
              source_url: source?.source_url ?? '',
            })
          }
        }

        for (const cite of citeRows ?? []) {
          const meta = chunkMetaMap.get(cite.chunk_id)
          if (!meta) continue
          const existing = citationMap.get(cite.message_id) ?? []
          existing.push(meta)
          citationMap.set(cite.message_id, existing)
        }
      }

      setConversationId(targetId)
      setTurns(
        safeMessages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          citations: citationMap.get(m.id) ?? [],
          uncertain: Boolean(m.is_uncertain),
          risk_level: m.risk_level === 'high_risk' ? 'high_risk' : 'standard',
        })),
      )
    } catch (loadErr) {
      setError(loadErr instanceof Error ? loadErr.message : 'Unable to load conversation history.')
    } finally {
      setLoadingThread(false)
    }
  }, [])

  useEffect(() => {
    let active = true

    Promise.resolve().then(() => {
      if (!active) return
      setSpeechInSupported(isSpeechRecognitionSupported())
      setSpeechOutSupported(isSpeechSynthesisSupported())

      hasCurrentConsent(CONSENT_PURPOSES.legalQa).then((current) => {
        if (active && current) setProviderConsent(true)
      })

      void refreshConversations()
      if (initialConversationId) {
        void loadConversation(initialConversationId)
      }
    })

    return () => {
      active = false
      stopDictationRef.current?.()
      stopSpeaking()
    }
  }, [initialConversationId, loadConversation, refreshConversations])

  function startNewConversation() {
    stopSpeaking()
    setSpeakingTurnId(null)
    setConversationId(undefined)
    setTurns([])
    setError(null)
  }

  function handleToggleDictation() {
    if (listening) {
      stopDictationRef.current?.()
      stopDictationRef.current = null
      setListening(false)
      return
    }

    const speechLang = LANGUAGE_OPTIONS.find((item) => item.value === language)?.speechLang ?? 'en-NG'
    const stop = startVoiceDictation({
      lang: speechLang,
      onTranscript: (transcript) => {
        if (transcript) {
          setQuestion((prev) => `${prev ? `${prev.trim()} ` : ''}${transcript}`.slice(0, 2000))
        }
      },
      onError: (msg) => {
        setError(msg)
        setListening(false)
      },
      onEnd: () => {
        setListening(false)
      },
    })

    if (!stop) {
      setError('Voice dictation is not available in this browser.')
      return
    }
    stopDictationRef.current = stop
    setListening(true)
  }

  function handleSpeakTurn(turn: ThreadTurn) {
    if (speakingTurnId === turn.id) {
      stopSpeaking()
      setSpeakingTurnId(null)
      return
    }
    const ok = speakText(turn.content, () => setSpeakingTurnId(null))
    if (ok) setSpeakingTurnId(turn.id)
  }

  async function handleToggleSaved(conv: ConversationSummary) {
    if (!supportsSaveColumn) return
    const nextSaved = !conv.is_saved
    const supabase = createClient()
    const { error: updateErr } = await supabase
      .from('conversations')
      .update({ is_saved: nextSaved })
      .eq('id', conv.id)
    if (updateErr) {
      setError(updateErr.message)
      return
    }
    setRecentConversations((prev) =>
      prev.map((item) => (item.id === conv.id ? { ...item, is_saved: nextSaved } : item)),
    )
  }

  async function handleRenameThread(id: string) {
    const trimmed = threadTitleDraft.trim().slice(0, 120)
    if (!trimmed) {
      setEditingThreadId(null)
      return
    }
    const supabase = createClient()
    const { error: updErr } = await supabase
      .from('conversations')
      .update({ title: trimmed })
      .eq('id', id)
    if (updErr) {
      setError(updErr.message)
      return
    }
    setRecentConversations((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title: trimmed } : item)),
    )
    setEditingThreadId(null)
  }

  async function handleDeleteConversation(id: string) {
    const supabase = createClient()
    const { error: deleteErr } = await supabase.from('conversations').delete().eq('id', id)
    if (deleteErr) {
      setError(deleteErr.message)
      return
    }
    setRecentConversations((prev) => prev.filter((item) => item.id !== id))
    if (conversationId === id) {
      startNewConversation()
    }
  }

  async function submitQuestionText(rawQuestion: string, clearComposer = false) {
    const trimmedQuestion = rawQuestion.trim()
    if (trimmedQuestion.length < 3 || loading) return
    if (!providerConsent) {
      setQuestion(trimmedQuestion)
      setError('Please confirm consent to AI processing before submitting your question.')
      return
    }

    if (listening) {
      stopDictationRef.current?.()
      stopDictationRef.current = null
      setListening(false)
    }

    setLoading(true)
    setError(null)
    try {
      await ensureConsent(CONSENT_PURPOSES.legalQa)
      const answer = await askLegalQuestion(trimmedQuestion, conversationId, {
        language,
        mode,
        plainLanguage,
      })
      setConversationId(answer.conversation_id)
      setTurns((prev) => [
        ...prev,
        {
          id: `user-${Date.now()}`,
          role: 'user',
          content: trimmedQuestion,
          citations: [],
          uncertain: false,
          risk_level: 'standard',
        },
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: answer.answer,
          citations: answer.citations,
          uncertain: answer.uncertain,
          risk_level: answer.risk_level,
          answer_mode: answer.answer_mode,
          pii_redacted_count: answer.pii_redacted_count,
        },
      ])
      if (clearComposer) setQuestion('')
      void refreshConversations()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Question failed')
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await submitQuestionText(question, true)
  }

  const displayedConversations =
    threadFilter === 'saved' && supportsSaveColumn
      ? recentConversations.filter((c) => Boolean(c.is_saved))
      : recentConversations

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-ink/10 pb-5">
        <div>
 <p className="font-mono text-[11px] text-brass-600">
            AI legal assistant
          </p>
          <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
            Get a clear answer backed by Nigerian law.
          </h1>
          <p className="mt-1 text-sm text-ink-400">
            Ask in English, Pidgin, Yoruba, Igbo, or Hausa and check the exact sections cited.
          </p>
        </div>
        {conversationId && (
          <button
            type="button"
            onClick={startNewConversation}
            className="inline-flex items-center gap-2 rounded-md border border-ink/15 bg-white px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper"
          >
            <MessageSquarePlus size={14} />
            New thread
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[240px_minmax(0,1fr)]">
        {/* Left Thread Rail */}
        <aside aria-label="Recent conversations" className="order-2 min-w-0 rounded-lg border border-ink/10 bg-white xl:order-1">
          <div className="flex items-center justify-between border-b border-ink/10 px-4 py-3">
 <span className="font-mono text-[10px] text-ink-400">
              Threads
            </span>
            {supportsSaveColumn && (
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setThreadFilter('all')}
                  className={`pb-0.5 transition-colors ${
                    threadFilter === 'all'
                      ? 'border-b-2 border-ink font-medium text-ink'
                      : 'text-ink-400 hover:text-ink'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setThreadFilter('saved')}
                  className={`pb-0.5 transition-colors ${
                    threadFilter === 'saved'
                      ? 'border-b-2 border-ink font-medium text-ink'
                      : 'text-ink-400 hover:text-ink'
                  }`}
                >
                  Saved
                </button>
              </div>
            )}
          </div>

          {displayedConversations.length === 0 ? (
            <p className="px-4 py-5 text-xs text-ink-400">
              {threadFilter === 'saved'
                ? 'No bookmarked threads yet.'
                : 'Your past questions will appear here.'}
            </p>
          ) : (
            <ul className="max-h-56 divide-y divide-ink/10 overflow-y-auto xl:max-h-none">
              {displayedConversations.map((conv) => {
                const isSelected = conv.id === conversationId
                const label =
                  conv.title?.trim() && conv.title.trim().toLowerCase() !== 'untitled conversation'
                    ? conv.title.trim()
                    : 'Legal inquiry'
                const isEditing = editingThreadId === conv.id
                return (
                  <li
                    key={conv.id}
                    className={`flex items-center justify-between gap-1 border-l-2 px-3 py-2.5 text-xs ${
                      isSelected ? 'border-l-brass bg-paper/50' : 'border-l-transparent hover:bg-paper/30'
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          void handleRenameThread(conv.id)
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1"
                      >
                        <input
                          aria-label="Thread title"
                          autoFocus
                          value={threadTitleDraft}
                          maxLength={120}
                          onChange={(e) => setThreadTitleDraft(e.target.value)}
                          className="min-h-7 min-w-0 flex-1 rounded border border-ink/20 bg-white px-2 text-xs text-ink focus:border-brass focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Save thread title"
                          className="rounded p-1 text-ink hover:bg-paper"
                        >
                          <Check size={12} />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel thread rename"
                          onClick={() => setEditingThreadId(null)}
                          className="rounded p-1 text-ink-400 hover:text-ink"
                        >
                          <X size={12} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={loadingThread || loading}
                          onClick={() => void loadConversation(conv.id)}
                          className={`min-w-0 flex-1 truncate text-left ${
                            isSelected ? 'font-medium text-ink' : 'text-ink-400 hover:text-ink'
                          }`}
                        >
                          {label}
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingThreadId(conv.id)
                              setThreadTitleDraft(label)
                            }}
                            aria-label={`Rename conversation ${label}`}
                            className="rounded p-1 text-ink-400 transition-colors hover:text-ink"
                          >
                            <Pencil size={12} />
                          </button>
                          {supportsSaveColumn && (
                            <button
                              type="button"
                              onClick={() => void handleToggleSaved(conv)}
                              aria-label={conv.is_saved ? 'Remove bookmark' : 'Save conversation'}
                              className={`rounded p-1 transition-colors ${
                                conv.is_saved ? 'text-brass-600' : 'text-ink-400 hover:text-ink'
                              }`}
                            >
                              <Bookmark size={12} fill={conv.is_saved ? 'currentColor' : 'none'} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteConversation(conv.id)}
                            aria-label={`Delete conversation ${label}`}
                            className="rounded p-1 text-ink-400 transition-colors hover:text-seal"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </aside>

        {/* Right Conversation & Composer */}
        <div className="order-1 min-w-0 space-y-5 xl:order-2">
          {loadingThread && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-ink/10 bg-white p-4 text-sm text-ink-400">
              <LoaderCircle size={15} className="animate-spin" />
              Loading conversation history...
            </div>
          )}

          {turns.length > 0 && (
            <div className="space-y-4">
              {turns.map((turn, turnIndex) => {
                if (turn.role === 'user') {
                  return (
                    <div
                      key={turn.id}
                      className="rounded-lg border border-ink/15 bg-[#F2EFE8] px-4 py-3 text-sm leading-relaxed text-ink"
                    >
 <p className="mb-1 font-mono text-[10px] text-ink-400">
                        Question
                      </p>
                      <p className="whitespace-pre-line break-words">{turn.content}</p>
                    </div>
                  )
                }

                const priorUserTurn = [...turns.slice(0, turnIndex)].reverse().find((t) => t.role === 'user')
                const conversationHistoryText = turns
                  .slice(0, turnIndex + 1)
                  .map((t) => t.content)
                  .join('\n')
                const badge = getAnswerVerificationBadge(turn, priorUserTurn?.content ?? '')
                const badgeStyle =
                  badge.tone === 'verified'
                    ? 'border-ink/15 bg-paper text-ink'
                    : badge.tone === 'caution'
                      ? 'border-brass/40 bg-paper/70 text-brass-600'
                      : 'border-seal/30 bg-seal/5 text-seal'
                const isLatestAssistant = turnIndex === turns.length - 1
                const clarifying =
                  isLatestAssistant && !loading && turn.risk_level !== 'high_risk'
                    ? getClarifyingSuggestions(priorUserTurn?.content ?? '', conversationHistoryText)
                    : null

                return (
                  <article
                    key={turn.id}
                    className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
 <span className="font-mono text-[10px] text-brass-600">
                          LegalLens response
                        </span>
                        <span
                          title={badge.detail}
 className={`rounded border px-2 py-0.5 font-mono text-[10px] ${badgeStyle}`}
                        >
                          {badge.label}
                        </span>
                        {Boolean(turn.pii_redacted_count && turn.pii_redacted_count > 0) && (
                          <span className="inline-flex items-center gap-1 rounded border border-ink/10 bg-[#F8F7F4] px-2 py-0.5 text-[10px] text-ink-400">
                            <ShieldCheck size={11} className="text-brass-600" />
                            Sensitive details masked
                          </span>
                        )}
                      </div>
                      {speechOutSupported && (
                        <button
                          type="button"
                          onClick={() => handleSpeakTurn(turn)}
                          className="inline-flex items-center gap-1.5 rounded border border-ink/15 px-2.5 py-1 text-xs text-ink-400 transition-colors hover:text-ink"
                        >
                          {speakingTurnId === turn.id ? <VolumeX size={13} /> : <Volume2 size={13} />}
                          {speakingTurnId === turn.id ? 'Stop' : 'Listen'}
                        </button>
                      )}
                    </div>

                    {turn.risk_level === 'high_risk' && (
                      <div className="mb-4 flex items-start gap-2 rounded-md border border-seal/25 bg-seal/5 p-3 text-xs text-seal">
                        <AlertTriangle size={16} className="shrink-0" />
                        <span>
                          Urgent safety notice: prioritize immediate physical safety and contact qualified local legal support.
                        </span>
                      </div>
                    )}

                    <p className="whitespace-pre-line break-words text-sm leading-7 text-ink">{turn.content}</p>

                    {turn.answer_mode === 'source_extract' ? (
                      <p className="mt-4 rounded-md border border-brass/25 bg-paper/50 p-3 text-xs text-ink-400">
                        Direct verified source excerpts returned without AI synthesis.
                      </p>
                    ) : turn.uncertain ? (
                      <p className="mt-4 text-xs text-ink-400">
                        Partial citation coverage detected. Check the primary text directly before relying on this point.
                      </p>
                    ) : null}

                    {turn.citations.length > 0 && (
                      <div className="mt-5 border-t border-ink/10 pt-4">
 <p className="mb-2.5 font-mono text-[10px] text-brass-600">
                          Sources cited
                        </p>
                        <ul className="space-y-1.5 text-xs text-ink-400">
                          {turn.citations.map((citation) => (
                            <li
                              key={`${turn.id}-${citation.chunk_id}`}
                              className="border-l-2 border-brass/50 pl-3"
                            >
                              <span className="text-ink">
                                {citation.source_title}, {citation.section_label}
                              </span>
                              {citation.section_heading ? `: ${citation.section_heading}` : ''}
                              {/^https?:\/\//i.test(citation.source_url) && (
                                <>
                                  {', '}
                                  <a
                                    href={citation.source_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-brass-600 underline underline-offset-2 hover:text-ink"
                                  >
                                    Source link
                                  </a>
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {clarifying && (
                      <div className="mt-5 rounded-md border border-ink/10 bg-[#F8F7F4] p-3.5">
                        <p className="text-xs font-medium text-ink">{clarifying.prompt}</p>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {clarifying.chips.map((chip) => (
                            <button
                              key={chip.label}
                              type="button"
                              onClick={() => void submitQuestionText(chip.followUp, false)}
                              className="rounded-md border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-brass hover:bg-paper"
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {isLatestAssistant && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3 text-xs text-ink-400">
                        <span>{badge.detail}</span>
                        <Link
                          href="/dashboard/intake"
                          className="font-medium text-brass-600 hover:text-ink hover:underline"
                        >
                          Prepare a brief for a lawyer
                        </Link>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          {loading && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-lg border border-ink/10 bg-white p-4 text-sm text-ink-400"
            >
              <span className="flex items-end gap-1" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="ask-dot h-1.5 w-1.5 rounded-full bg-brass"
                    style={{ animationDelay: `${i * 150}ms` }}
                  />
                ))}
              </span>
              Checking verified sources and preparing response...
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
              {error}
            </p>
          )}

          <form onSubmit={handleSubmit} className="rounded-lg border border-ink/15 bg-white p-4 sm:p-5">
            <div className="mb-3 grid grid-cols-1 gap-3 border-b border-ink/10 pb-3 sm:grid-cols-2">
              <div>
 <label htmlFor="assistant-mode" className="block font-mono text-[10px] text-ink-400">
                  Response format
                </label>
                <select
                  id="assistant-mode"
                  value={mode}
                  onChange={(event) => setMode(event.target.value as 'assistant' | 'issue_analysis')}
                  className="mt-1 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-3 py-1.5 text-xs font-medium text-ink focus:border-brass focus:outline-none"
                >
                  <option value="assistant">Legal explanation &amp; guidance</option>
                  <option value="issue_analysis">Structured legal issue analysis</option>
                </select>
              </div>
              <div>
 <label htmlFor="assistant-language" className="block font-mono text-[10px] text-ink-400">
                  Language
                </label>
                <select
                  id="assistant-language"
                  value={language}
                  onChange={(event) => setLanguage(event.target.value as SupportedLanguage)}
                  className="mt-1 w-full rounded-md border border-ink/15 bg-[#F8F7F4] px-3 py-1.5 text-xs font-medium text-ink focus:border-brass focus:outline-none"
                >
                  {LANGUAGE_OPTIONS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label htmlFor="legal-question" className="sr-only">
              Your legal question
            </label>
            <textarea
              id="legal-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder={
                turns.length > 0
                  ? 'Ask a follow-up question in this thread'
                  : 'For example: What does Section 36 of the Constitution say about fair hearing?'
              }
              rows={4}
              maxLength={2000}
              className="w-full resize-y rounded-md bg-transparent text-base leading-relaxed text-ink placeholder:text-ink-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-600 sm:text-sm"
            />

            <label className="mt-2 flex items-center gap-2 border-t border-ink/10 pt-3 text-xs text-ink">
              <input
                type="checkbox"
                checked={plainLanguage}
                onChange={(event) => setPlainLanguage(event.target.checked)}
                className="rounded border-ink/25 text-ink focus:ring-brass"
              />
              <span>Explain in simple, everyday language</span>
            </label>

            <label className="mt-2 flex items-start gap-2.5 border-t border-ink/10 pt-3 text-xs leading-relaxed text-ink-400">
              <input
                type="checkbox"
                checked={providerConsent}
                onChange={(event) => setProviderConsent(event.target.checked)}
                className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
              />
              <span>
                I consent to processing my query through zero-data-retention AI providers (withdrawable anytime in Settings). Avoid including personal names or account numbers.
              </span>
            </label>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] text-ink-400">{question.length}/2000</span>
                {speechInSupported && (
                  <button
                    type="button"
                    onClick={handleToggleDictation}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      listening
                        ? 'border-seal bg-seal/10 text-seal'
                        : 'border-ink/15 bg-white text-ink-400 hover:text-ink'
                    }`}
                  >
                    {listening ? <MicOff size={13} /> : <Mic size={13} />}
                    {listening ? 'Stop mic' : 'Dictate'}
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={loading || !providerConsent || question.trim().length < 3}
                className="inline-flex min-h-10 items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {loading ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}
                {loading ? 'Checking sources...' : turns.length > 0 ? 'Ask Follow-Up' : 'Get Cited Answer'}
              </button>
            </div>
          </form>

          <p className="text-xs text-ink-400">
            LegalLens gives legal information, not legal advice. Speak with a qualified Nigerian lawyer before making legal decisions.
          </p>
        </div>
      </div>
    </div>
  )
}

export default function AskPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-6 py-12 text-sm text-ink-400">
          Loading AI Legal Assistant...
        </div>
      }
    >
      <AskPageContent />
    </Suspense>
  )
}
