'use client'

import {
  FormEvent,
  KeyboardEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Bookmark,
  Briefcase,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Home,
  LoaderCircle,
  MessageSquarePlus,
  Mic,
  MicOff,
  PanelLeft,
  Pencil,
  Scale,
  Search,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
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
import { ChatMessageContent } from '@/components/chat/ChatMessageContent'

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
  created_at?: string
  pending?: boolean
}

type ChunkRelationRow = {
  id: string
  section?: { label?: string; heading?: string | null } | Array<{ label?: string; heading?: string | null }> | null
  version?:
    | { source?: { title?: string; source_url?: string } | Array<{ title?: string; source_url?: string }> | null }
    | Array<{ source?: { title?: string; source_url?: string } | Array<{ title?: string; source_url?: string }> | null }>
    | null
}

const LANGUAGE_OPTIONS: { value: SupportedLanguage; label: string; shortLabel: string; speechLang: string }[] = [
  { value: 'en', label: 'English', shortLabel: 'English', speechLang: 'en-NG' },
  { value: 'pcm', label: 'Nigerian Pidgin', shortLabel: 'Pidgin', speechLang: 'en-NG' },
  { value: 'yo', label: 'Yoruba', shortLabel: 'Yoruba', speechLang: 'yo-NG' },
  { value: 'ig', label: 'Igbo', shortLabel: 'Igbo', speechLang: 'ig-NG' },
  { value: 'ha', label: 'Hausa', shortLabel: 'Hausa', speechLang: 'ha-NG' },
]

const STARTER_PROMPTS = [
  {
    title: 'Police stop rights',
    prompt: 'I am stopped by the police in Nigeria. What are my rights and what should I do?',
    Icon: Shield,
  },
  {
    title: 'Tenancy & quit notice',
    prompt: 'How much notice must a landlord give before asking a yearly tenant to quit in Nigeria?',
    Icon: Home,
  },
  {
    title: 'Workplace termination',
    prompt: 'What notice period applies when an employer terminates a contract under the Nigerian Labour Act?',
    Icon: Briefcase,
  },
  {
    title: 'Consumer refund rights',
    prompt: 'What are my rights to a refund or replacement for a faulty product under the FCCPA 2018?',
    Icon: ShoppingBag,
  },
]

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function formatMessageTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function calendarDayKey(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function formatDateDivider(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const yestKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`
  const targetKey = calendarDayKey(iso)
  if (targetKey === todayKey) return 'Today'
  if (targetKey === yestKey) return 'Yesterday'
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: now.getFullYear() === d.getFullYear() ? undefined : 'numeric' })
}

function formatRelativeTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const diffMs = Date.now() - d.getTime()
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return 'Now'
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  const now = new Date()
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (calendarDayKey(iso) === `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`) {
    return 'Yesterday'
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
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
  const [threadSearch, setThreadSearch] = useState('')
  const [threadsOpen, setThreadsOpen] = useState(false)
  const [supportsSaveColumn, setSupportsSaveColumn] = useState(true)
  const [loadingThread, setLoadingThread] = useState(false)
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null)
  const [threadTitleDraft, setThreadTitleDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const [speechInSupported, setSpeechInSupported] = useState(false)
  const [speechOutSupported, setSpeechOutSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null)
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null)
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({})
  const [showScrollDown, setShowScrollDown] = useState(false)

  const stopDictationRef = useRef<(() => void) | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isNearBottomRef = useRef(true)
  const turnSeqRef = useRef(0)
  const pendingStarterRef = useRef<string | null>(null)
  const recentConversationsRef = useRef<ConversationSummary[]>([])

  useEffect(() => {
    recentConversationsRef.current = recentConversations
  }, [recentConversations])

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

  // Auto-grow composer textarea up to 160px.
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 160)
    el.style.height = `${nextHeight}px`
  }, [question])

  // Close mobile thread drawer on Escape.
  useEffect(() => {
    if (!threadsOpen) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setThreadsOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [threadsOpen])

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    bottomAnchorRef.current?.scrollIntoView({ behavior, block: 'end' })
    isNearBottomRef.current = true
    setShowScrollDown(false)
  }, [])

  const handleStreamScroll = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight
    const nearBottom = distanceFromBottom <= 160
    isNearBottomRef.current = nearBottom
    setShowScrollDown(!nearBottom && turns.length > 0)
  }, [turns.length])

  // Auto-scroll when new turns arrive or typing indicator opens while near bottom.
  useEffect(() => {
    if (turns.length === 0 && !loading) return
    if (isNearBottomRef.current || loading) {
      scrollToBottom(turns.length <= 2 ? 'auto' : 'smooth')
    }
  }, [turns.length, loading, scrollToBottom])

  const refreshConversations = useCallback(async () => {
    const supabase = createClient()
    const res = await supabase
      .from('conversations')
      .select('id, title, created_at, updated_at, is_saved, language')
      .order('updated_at', { ascending: false })
      .limit(25)

    let rows: ConversationSummary[] = []
    if (res.error && res.error.code === '42703') {
      setSupportsSaveColumn(false)
      const fallback = await supabase
        .from('conversations')
        .select('id, title, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(25)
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
    setFailedPrompt(null)
    setThreadsOpen(false)
    try {
      const supabase = createClient()
      const { data: msgRows, error: msgError } = await supabase
        .from('messages')
        .select('id, role, content, risk_level, is_uncertain, created_at')
        .eq('conversation_id', targetId)
        .order('created_at', { ascending: true })
        .limit(60)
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

      const matchConv = recentConversationsRef.current.find((c) => c.id === targetId)
      if (
        matchConv?.language === 'en' ||
        matchConv?.language === 'pcm' ||
        matchConv?.language === 'yo' ||
        matchConv?.language === 'ig' ||
        matchConv?.language === 'ha'
      ) {
        setLanguage(matchConv.language)
      }

      isNearBottomRef.current = true
      setConversationId(targetId)
      setTurns(
        safeMessages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          citations: citationMap.get(m.id) ?? [],
          uncertain: Boolean(m.is_uncertain),
          risk_level: m.risk_level === 'high_risk' ? 'high_risk' : 'standard',
          created_at: m.created_at,
        })),
      )
      setExpandedSources({})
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
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      stopSpeaking()
    }
  }, [initialConversationId, loadConversation, refreshConversations])

  function startNewConversation() {
    stopSpeaking()
    setSpeakingTurnId(null)
    setConversationId(undefined)
    setTurns([])
    setExpandedSources({})
    setError(null)
    setFailedPrompt(null)
    setThreadsOpen(false)
    setShowScrollDown(false)
    textareaRef.current?.focus()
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
    const speechLang = LANGUAGE_OPTIONS.find((item) => item.value === language)?.speechLang ?? 'en-NG'
    const ok = speakText(turn.content, () => setSpeakingTurnId(null), speechLang)
    if (ok) setSpeakingTurnId(turn.id)
  }

  async function handleCopyTurn(turn: ThreadTurn) {
    try {
      await navigator.clipboard.writeText(turn.content)
      setCopiedTurnId(turn.id)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        setCopiedTurnId((current) => (current === turn.id ? null : current))
      }, 2000)
    } catch {
      setError('Unable to copy response to clipboard.')
    }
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

  async function submitQuestionText(
    rawQuestion: string,
    clearComposer = false,
    options?: { bypassConsentStateCheck?: boolean },
  ) {
    const trimmedQuestion = rawQuestion.trim()
    if (trimmedQuestion.length < 3 || loading) return
    if (!providerConsent && !options?.bypassConsentStateCheck) {
      setQuestion(trimmedQuestion)
      setError('Please confirm consent to AI processing before sending your question.')
      return
    }

    if (listening) {
      stopDictationRef.current?.()
      stopDictationRef.current = null
      setListening(false)
    }

    turnSeqRef.current += 1
    const optimisticId = `pending-user-${turnSeqRef.current}`
    const sentAt = new Date().toISOString()

    // Optimistically display the user's message bubble right away like WhatsApp/ChatGPT.
    isNearBottomRef.current = true
    setTurns((prev) => [
      ...prev,
      {
        id: optimisticId,
        role: 'user',
        content: trimmedQuestion,
        citations: [],
        uncertain: false,
        risk_level: 'standard',
        created_at: sentAt,
        pending: true,
      },
    ])
    if (clearComposer) setQuestion('')
    setLoading(true)
    setError(null)
    setFailedPrompt(null)

    try {
      await ensureConsent(CONSENT_PURPOSES.legalQa)
      const answer = await askLegalQuestion(trimmedQuestion, conversationId, {
        language,
        mode,
        plainLanguage,
      })
      const receivedAt = new Date().toISOString()
      turnSeqRef.current += 1
      const userTurnId = `user-${turnSeqRef.current}`
      turnSeqRef.current += 1
      const assistantTurnId = `assistant-${turnSeqRef.current}`
      setConversationId(answer.conversation_id)
      setTurns((prev) => [
        ...prev.map((t) =>
          t.id === optimisticId ? { ...t, id: userTurnId, pending: false } : t,
        ),
        {
          id: assistantTurnId,
          role: 'assistant',
          content: answer.answer,
          citations: answer.citations,
          uncertain: answer.uncertain,
          risk_level: answer.risk_level,
          answer_mode: answer.answer_mode,
          pii_redacted_count: answer.pii_redacted_count,
          created_at: receivedAt,
        },
      ])
      void refreshConversations()
    } catch (submitError) {
      setTurns((prev) => prev.filter((t) => t.id !== optimisticId))
      if (clearComposer) setQuestion(trimmedQuestion)
      setFailedPrompt(trimmedQuestion)
      setError(submitError instanceof Error ? submitError.message : 'Question failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await submitQuestionText(question, true)
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (!loading && providerConsent && question.trim().length >= 3) {
        void submitQuestionText(question, true)
      }
    }
  }

  function handleStarterClick(promptText: string) {
    if (loading) return
    setQuestion(promptText)
    if (providerConsent) {
      pendingStarterRef.current = null
      void submitQuestionText(promptText, true)
    } else {
      pendingStarterRef.current = promptText
      setError('Tick the AI processing consent box below to send this question.')
      textareaRef.current?.focus()
    }
  }

  const displayedConversations = useMemo(() => {
    const base =
      threadFilter === 'saved' && supportsSaveColumn
        ? recentConversations.filter((c) => Boolean(c.is_saved))
        : recentConversations
    const q = threadSearch.trim().toLowerCase()
    if (!q) return base
    return base.filter((c) => (c.title ?? 'Legal inquiry').toLowerCase().includes(q))
  }, [recentConversations, supportsSaveColumn, threadFilter, threadSearch])

  const activeConversation = useMemo(
    () => recentConversations.find((c) => c.id === conversationId) ?? null,
    [recentConversations, conversationId],
  )

  const activeTitle =
    activeConversation?.title?.trim() &&
    activeConversation.title.trim().toLowerCase() !== 'untitled conversation'
      ? activeConversation.title.trim()
      : 'LegalLens AI'

  const renderThreadList = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-ink/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-base font-medium text-ink">Chats</h2>
          <span className="rounded-full bg-ink/10 px-2 py-0.5 font-mono text-[10px] text-ink-400">
            {recentConversations.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={startNewConversation}
            className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-ink-600"
          >
            <MessageSquarePlus size={13} />
            New
          </button>
          <button
            type="button"
            aria-label="Close chat history"
            onClick={() => setThreadsOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink-400 hover:bg-ink/5 hover:text-ink xl:hidden"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="space-y-2.5 border-b border-ink/10 px-3 py-3">
        <div className="relative">
          <Search
            size={14}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
          />
          <input
            type="search"
            aria-label="Search chats"
            value={threadSearch}
            onChange={(event) => setThreadSearch(event.target.value)}
            placeholder="Search chats..."
            className="h-9 w-full rounded-full border border-ink/10 bg-[#F4F1EA] pl-9 pr-3 text-xs text-ink placeholder:text-ink-400 focus:border-brass focus:bg-white focus-visible:outline-2 focus-visible:outline-brass-600"
          />
        </div>
        {supportsSaveColumn && (
          <div className="grid grid-cols-2 gap-1 rounded-full bg-[#EFECE4] p-1 text-xs">
            <button
              type="button"
              onClick={() => setThreadFilter('all')}
              className={`rounded-full py-1 font-medium transition-colors ${
                threadFilter === 'all'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-ink-400 hover:text-ink'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setThreadFilter('saved')}
              className={`rounded-full py-1 font-medium transition-colors ${
                threadFilter === 'saved'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-ink-400 hover:text-ink'
              }`}
            >
              Saved
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {displayedConversations.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs font-medium text-ink">
              {threadSearch.trim()
                ? 'No matching chats'
                : threadFilter === 'saved'
                  ? 'No saved chats yet'
                  : 'No conversations yet'}
            </p>
            <p className="mt-1 text-[11px] text-ink-400">
              {threadSearch.trim()
                ? 'Try a different keyword.'
                : 'Start a new legal question to see it here.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-1">
            {displayedConversations.map((conv) => {
              const isSelected = conv.id === conversationId
              const label =
                conv.title?.trim() && conv.title.trim().toLowerCase() !== 'untitled conversation'
                  ? conv.title.trim()
                  : 'Legal inquiry'
              const isEditing = editingThreadId === conv.id
              const timeLabel = formatRelativeTime(conv.updated_at || conv.created_at)

              return (
                <li
                  key={conv.id}
                  className={`group rounded-xl border-l-2 transition-colors ${
                    isSelected
                      ? 'border-l-brass bg-white shadow-sm ring-1 ring-ink/10'
                      : 'border-l-transparent hover:bg-white/65'
                  }`}
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        void handleRenameThread(conv.id)
                      }}
                      className="flex items-center gap-1 p-2"
                    >
                      <input
                        aria-label="Chat title"
                        autoFocus
                        value={threadTitleDraft}
                        maxLength={120}
                        onChange={(e) => setThreadTitleDraft(e.target.value)}
                        className="min-h-8 min-w-0 flex-1 rounded-lg border border-ink/20 bg-white px-2.5 text-xs text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600"
                      />
                      <button
                        type="submit"
                        aria-label="Save chat title"
                        className="rounded-lg p-1.5 text-ink hover:bg-paper"
                      >
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="Cancel rename"
                        onClick={() => setEditingThreadId(null)}
                        className="rounded-lg p-1.5 text-ink-400 hover:text-ink"
                      >
                        <X size={13} />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-1 px-2.5 py-2">
                      <button
                        type="button"
                        disabled={loadingThread || loading}
                        onClick={() => void loadConversation(conv.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`truncate text-[13px] leading-snug ${
                              isSelected ? 'font-semibold text-ink' : 'font-medium text-ink-400 group-hover:text-ink'
                            }`}
                          >
                            {label}
                          </span>
                          {timeLabel && (
                            <span className="shrink-0 font-mono text-[10px] text-ink-400">
                              {timeLabel}
                            </span>
                          )}
                        </div>
                      </button>
                      <div
                        className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                          isSelected || conv.is_saved
                            ? 'opacity-100'
                            : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setEditingThreadId(conv.id)
                            setThreadTitleDraft(label)
                          }}
                          aria-label={`Rename conversation ${label}`}
                          className="rounded-md p-1 text-ink-400 hover:bg-paper hover:text-ink"
                        >
                          <Pencil size={12} />
                        </button>
                        {supportsSaveColumn && (
                          <button
                            type="button"
                            onClick={() => void handleToggleSaved(conv)}
                            aria-label={conv.is_saved ? 'Remove bookmark' : 'Save conversation'}
                            className={`rounded-md p-1 hover:bg-paper ${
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
                          className="rounded-md p-1 text-ink-400 hover:bg-paper hover:text-seal"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex h-[calc(100dvh-4rem)] overflow-hidden bg-[#F5F2EB] lg:h-dvh">
      {/* Desktop Chat History Rail */}
      <aside
        aria-label="Recent conversations"
        className="hidden w-72 shrink-0 flex-col border-r border-ink/10 bg-[#F8F6F1] xl:flex"
      >
        {renderThreadList()}
      </aside>

      {/* Mobile & Tablet Slide-Over Chat History Drawer */}
      {threadsOpen && (
        <div
          aria-hidden="true"
          onClick={() => setThreadsOpen(false)}
          className="fixed inset-0 z-40 bg-ink/35 backdrop-blur-[1px] xl:hidden"
        />
      )}
      <aside
        role={threadsOpen ? 'dialog' : undefined}
        aria-modal={threadsOpen ? true : undefined}
        aria-label="Recent conversations"
        className={`fixed inset-y-0 right-0 z-50 w-[min(20rem,88vw)] border-l border-ink/10 bg-[#F8F6F1] shadow-xl transition-[transform,visibility] duration-150 ease-out xl:hidden ${
          threadsOpen ? 'visible translate-x-0' : 'invisible pointer-events-none translate-x-full'
        }`}
      >
        {renderThreadList()}
      </aside>

      {/* Main Conversational Column */}
      <section className="relative flex min-w-0 flex-1 flex-col">
        {/* Compact WhatsApp/ChatGPT-style Chat Header */}
        <header className="z-10 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ink/10 bg-white/95 px-3 backdrop-blur sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setThreadsOpen(true)}
              aria-label="Open chat history"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-ink/10 bg-[#F8F7F4] text-ink transition-colors hover:bg-paper xl:hidden"
            >
              <PanelLeft size={16} />
            </button>
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-paper shadow-sm">
              <Scale size={17} strokeWidth={1.75} aria-hidden="true" />
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-600"
              />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-[15px] font-medium leading-tight text-ink">
                {activeTitle}
              </h1>
              <p className="truncate text-[11px] leading-tight text-ink-400">
                Verified Nigerian law · Zero-data-retention
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {conversationId && (
              <button
                type="button"
                onClick={startNewConversation}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-paper xl:hidden"
              >
                <MessageSquarePlus size={14} />
                <span className="hidden sm:inline">New chat</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Chat Message Stream */}
        <div
          ref={scrollContainerRef}
          onScroll={handleStreamScroll}
          className="relative flex-1 overflow-y-auto bg-[#F4F1EA] bg-paper-grain bg-grain px-3 py-5 sm:px-6"
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-2">
            {loadingThread && (
              <div
                role="status"
                className="mx-auto inline-flex items-center gap-2 rounded-full border border-ink/10 bg-white px-4 py-2 text-xs font-medium text-ink-400 shadow-sm"
              >
                <LoaderCircle size={14} className="animate-spin text-brass-600" />
                Loading conversation...
              </div>
            )}

            {/* ChatGPT-style Empty State */}
            {turns.length === 0 && !loading && !loadingThread && (
              <div className="flex flex-col items-center justify-center px-2 py-8 text-center sm:py-14">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink text-paper shadow-md">
                  <Scale size={26} strokeWidth={1.6} aria-hidden="true" />
                </div>
                <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-brass/30 bg-white px-3 py-1 font-mono text-[10px] text-brass-600">
                  <Sparkles size={11} aria-hidden="true" />
                  Grounded in Nigerian legislation
                </p>
                <h2 className="mt-3 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
                  Ask anything about Nigerian law
                </h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-400">
                  Get clear, cited explanations in English, Pidgin, Yoruba, Igbo, or Hausa. Every answer checks verified statutory passages first.
                </p>

                <div className="mt-7 grid w-full max-w-2xl grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                  {STARTER_PROMPTS.map(({ title, prompt, Icon }) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => handleStarterClick(prompt)}
                      className="group flex items-start gap-3 rounded-2xl border border-ink/10 bg-white p-3.5 shadow-[0_1px_2px_rgba(20,38,30,0.04)] transition-all hover:border-brass/60 hover:shadow-sm"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-paper text-brass-600 transition-colors group-hover:bg-ink group-hover:text-paper">
                        <Icon size={15} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-ink">{title}</span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-ink-400">
                          {prompt}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Message Bubbles */}
            {turns.map((turn, turnIndex) => {
              const prevTurn = turnIndex > 0 ? turns[turnIndex - 1] : null
              const dayKey = calendarDayKey(turn.created_at)
              const prevDayKey = calendarDayKey(prevTurn?.created_at)
              const showDateDivider = Boolean(dayKey && dayKey !== prevDayKey)
              const timeText = formatMessageTime(turn.created_at)

              if (turn.role === 'user') {
                return (
                  <div key={turn.id} className="space-y-3">
                    {showDateDivider && (
                      <div className="flex justify-center py-1">
                        <span className="rounded-full border border-ink/10 bg-white/90 px-3 py-0.5 font-mono text-[10px] font-medium text-ink-400 shadow-sm">
                          {formatDateDivider(turn.created_at)}
                        </span>
                      </div>
                    )}
                    <div className="chat-bubble-in flex justify-end">
                      <div className="max-w-[88%] rounded-2xl rounded-br-sm bg-ink px-4 py-2.5 text-white shadow-[0_1px_2px_rgba(20,38,30,0.18)] sm:max-w-[75%]">
                        <p className="whitespace-pre-line break-words text-[14.5px] leading-relaxed">
                          {turn.content}
                        </p>
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-white/65">
                          {timeText && <span>{timeText}</span>}
                          <CheckCheck
                            size={13}
                            aria-label={turn.pending ? 'Sending' : 'Delivered'}
                            className={turn.pending ? 'text-white/50' : 'text-brass-400'}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              }

              const priorUserTurn = [...turns.slice(0, turnIndex)].reverse().find((t) => t.role === 'user')
              const userConversationText = turns
                .slice(0, turnIndex + 1)
                .filter((t) => t.role === 'user')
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
              const sourcesOpen = expandedSources[turn.id] ?? isLatestAssistant
              const clarifying =
                isLatestAssistant && !loading && turn.risk_level !== 'high_risk'
                  ? getClarifyingSuggestions(priorUserTurn?.content ?? '', userConversationText)
                  : null

              return (
                <div key={turn.id} className="space-y-3">
                  {showDateDivider && (
                    <div className="flex justify-center py-1">
                      <span className="rounded-full border border-ink/10 bg-white/90 px-3 py-0.5 font-mono text-[10px] font-medium text-ink-400 shadow-sm">
                        {formatDateDivider(turn.created_at)}
                      </span>
                    </div>
                  )}
                  <div className="chat-bubble-in flex items-start gap-2.5 sm:gap-3">
                    <div
                      aria-hidden="true"
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-paper shadow-sm"
                    >
                      <Scale size={15} strokeWidth={1.75} />
                    </div>

                    <div className="min-w-0 max-w-[92%] flex-1 sm:max-w-[88%]">
                      <article className="rounded-2xl rounded-tl-sm border border-ink/10 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(20,38,30,0.06)] sm:px-5 sm:py-4">
                        {/* Compact metadata pills */}
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <span
                            title={badge.detail}
                            className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium ${badgeStyle}`}
                          >
                            {badge.label}
                          </span>
                          {Boolean(turn.pii_redacted_count && turn.pii_redacted_count > 0) && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-ink/10 bg-[#F8F7F4] px-2.5 py-0.5 text-[10px] text-ink-400">
                              <ShieldCheck size={11} className="text-brass-600" />
                              Sensitive details masked
                            </span>
                          )}
                        </div>

                        {turn.risk_level === 'high_risk' && (
                          <div className="mb-3.5 flex items-start gap-2 rounded-xl border border-seal/25 bg-seal/5 p-3 text-xs leading-relaxed text-seal">
                            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                            <span>
                              Urgent safety notice: prioritize immediate physical safety and contact qualified local legal support.
                            </span>
                          </div>
                        )}

                        <ChatMessageContent content={turn.content} />

                        {turn.answer_mode === 'source_extract' ? (
                          <p className="mt-3.5 rounded-xl border border-brass/25 bg-paper/55 px-3.5 py-2.5 text-xs text-ink-400">
                            Direct verified source excerpts returned without AI synthesis.
                          </p>
                        ) : turn.uncertain ? (
                          <p className="mt-3.5 rounded-xl border border-ink/10 bg-[#F8F7F4] px-3.5 py-2 text-xs text-ink-400">
                            Partial citation coverage detected. Check the primary text directly before relying on this point.
                          </p>
                        ) : null}

                        {/* Collapsible / Clean Sources Cited Drawer */}
                        {turn.citations.length > 0 && (
                          <div className="mt-4 rounded-xl border border-ink/10 bg-[#FAF9F6]">
                            <button
                              type="button"
                              aria-expanded={sourcesOpen}
                              onClick={() =>
                                setExpandedSources((prev) => ({ ...prev, [turn.id]: !sourcesOpen }))
                              }
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-paper/60"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <BookOpen size={13} className="text-brass-600" aria-hidden="true" />
                                Sources cited
                                <span className="rounded-full bg-ink/10 px-1.5 py-0.5 font-mono text-[10px] text-ink-400">
                                  {turn.citations.length}
                                </span>
                              </span>
                              <ChevronRight
                                size={14}
                                className={`text-ink-400 transition-transform ${sourcesOpen ? 'rotate-90' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                            {sourcesOpen && (
                              <ul className="space-y-1.5 border-t border-ink/10 px-3 py-2.5 text-xs text-ink-400">
                                {turn.citations.map((citation) => (
                                  <li
                                    key={`${turn.id}-${citation.chunk_id}`}
                                    className="flex flex-wrap items-baseline gap-x-1.5 border-l-2 border-brass/60 pl-2.5 leading-snug"
                                  >
                                    <span className="font-medium text-ink">
                                      {citation.source_title}, {citation.section_label}
                                    </span>
                                    {citation.section_heading && <span>— {citation.section_heading}</span>}
                                    {/^https?:\/\//i.test(citation.source_url) && (
                                      <a
                                        href={citation.source_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-0.5 font-medium text-brass-600 hover:text-ink hover:underline"
                                      >
                                        Source
                                        <ExternalLink size={10} aria-hidden="true" />
                                      </a>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}

                        {/* Sleek Action Bar */}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-2.5 text-xs text-ink-400">
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyTurn(turn)}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-ink-400 transition-colors hover:bg-paper hover:text-ink"
                            >
                              {copiedTurnId === turn.id ? (
                                <Check size={12} className="text-emerald-700" />
                              ) : (
                                <Copy size={12} />
                              )}
                              {copiedTurnId === turn.id ? 'Copied' : 'Copy'}
                            </button>
                            {speechOutSupported && (
                              <button
                                type="button"
                                onClick={() => handleSpeakTurn(turn)}
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-ink-400 transition-colors hover:bg-paper hover:text-ink"
                              >
                                {speakingTurnId === turn.id ? <VolumeX size={12} /> : <Volume2 size={12} />}
                                {speakingTurnId === turn.id ? 'Stop' : 'Listen'}
                              </button>
                            )}
                            {timeText && (
                              <span className="px-1.5 font-mono text-[10px] text-ink-400">{timeText}</span>
                            )}
                          </div>
                          {isLatestAssistant && (
                            <Link
                              href="/dashboard/intake"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-brass-600 transition-colors hover:text-ink hover:underline"
                            >
                              Prepare a lawyer brief →
                            </Link>
                          )}
                        </div>
                      </article>

                      {/* Floating Follow-Up Chips */}
                      {clarifying && clarifying.chips.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          {clarifying.chips.map((chip) => (
                            <button
                              key={chip.label}
                              type="button"
                              onClick={() => void submitQuestionText(chip.followUp, false)}
                              className="rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink shadow-[0_1px_2px_rgba(20,38,30,0.04)] transition-colors hover:border-brass hover:bg-paper"
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}

            {/* Animated Typing Indicator Bubble */}
            {loading && (
              <div
                role="status"
                aria-live="polite"
                className="chat-bubble-in flex items-start gap-2.5 sm:gap-3"
              >
                <div
                  aria-hidden="true"
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-paper shadow-sm"
                >
                  <Scale size={15} strokeWidth={1.75} />
                </div>
                <div className="inline-flex items-center gap-2.5 rounded-2xl rounded-tl-sm border border-ink/10 bg-white px-4 py-3 text-xs text-ink-400 shadow-[0_1px_2px_rgba(20,38,30,0.06)]">
                  <span className="flex items-center gap-1" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="ask-dot h-1.5 w-1.5 rounded-full bg-brass"
                        style={{ animationDelay: `${i * 150}ms` }}
                      />
                    ))}
                  </span>
                  Checking verified Nigerian sources...
                </div>
              </div>
            )}

            <div ref={bottomAnchorRef} />
          </div>
        </div>

        {/* WhatsApp-style Floating Scroll-to-Bottom Button */}
        {showScrollDown && (
          <button
            type="button"
            aria-label="Scroll to latest message"
            onClick={() => scrollToBottom('smooth')}
            className="absolute bottom-36 right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-ink/15 bg-white text-ink shadow-md transition-transform hover:scale-105 hover:bg-paper sm:right-8"
          >
            <ChevronDown size={18} />
          </button>
        )}

        {/* Docked Floating Pill Composer */}
        <div className="shrink-0 border-t border-ink/10 bg-[#F8F7F4]/95 px-3 pb-2.5 pt-2.5 backdrop-blur sm:px-6">
          <div className="mx-auto w-full max-w-3xl space-y-2">
            {error && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-xl border border-seal/25 bg-seal/5 px-3.5 py-2 text-xs text-seal"
              >
                <span className="min-w-0 flex-1 leading-relaxed">{error}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {failedPrompt && !loading && (
                    <button
                      type="button"
                      onClick={() => void submitQuestionText(failedPrompt, false)}
                      className="rounded-full border border-seal/30 bg-white px-2.5 py-1 text-[11px] font-medium text-seal transition-colors hover:bg-seal/10"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss error"
                    onClick={() => {
                      setError(null)
                      setFailedPrompt(null)
                    }}
                    className="shrink-0 rounded p-0.5 hover:bg-seal/10"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            )}

            {!providerConsent && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-brass/35 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-ink-400 shadow-sm">
                <input
                  type="checkbox"
                  checked={providerConsent}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setProviderConsent(checked)
                    if (checked) {
                      setError(null)
                      const queuedPrompt = pendingStarterRef.current
                      if (queuedPrompt && !loading) {
                        pendingStarterRef.current = null
                        void submitQuestionText(queuedPrompt, true, { bypassConsentStateCheck: true })
                      }
                    }
                  }}
                  className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
                />
                <span>
                  <strong className="font-medium text-ink">AI processing consent:</strong> I agree to process my query through zero-data-retention AI providers (withdrawable anytime in{' '}
                  <Link href="/dashboard/settings" className="font-medium text-brass-600 underline underline-offset-2">
                    Settings
                  </Link>
                  ). Avoid including personal names or account numbers.
                </span>
              </label>
            )}

            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-ink/15 bg-white px-3 pb-2 pt-2.5 shadow-[0_2px_10px_rgba(20,38,30,0.06)] transition-shadow focus-within:border-brass focus-within:ring-2 focus-within:ring-brass/20"
            >
              <label htmlFor="legal-question" className="sr-only">
                Your legal question
              </label>
              <textarea
                ref={textareaRef}
                id="legal-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  turns.length > 0
                    ? 'Message LegalLens AI... (Shift+Enter for new line)'
                    : 'Ask a question about Nigerian law...'
                }
                rows={1}
                maxLength={2000}
                className="max-h-40 w-full resize-none bg-transparent px-1 text-base leading-relaxed text-ink placeholder:text-ink-400 focus:outline-none sm:text-[14.5px]"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-2">
                {/* Left compact pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    id="assistant-mode"
                    aria-label="Response format"
                    value={mode}
                    onChange={(event) => setMode(event.target.value as 'assistant' | 'issue_analysis')}
                    className="h-7 rounded-full border border-ink/10 bg-[#F4F1EA] px-2.5 text-[11px] font-medium text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600"
                  >
                    <option value="assistant">Guidance</option>
                    <option value="issue_analysis">Issue analysis</option>
                  </select>

                  <select
                    id="assistant-language"
                    aria-label="Language"
                    value={language}
                    onChange={(event) => setLanguage(event.target.value as SupportedLanguage)}
                    className="h-7 rounded-full border border-ink/10 bg-[#F4F1EA] px-2.5 text-[11px] font-medium text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600"
                  >
                    {LANGUAGE_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.shortLabel}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    aria-pressed={plainLanguage}
                    onClick={() => setPlainLanguage((prev) => !prev)}
                    className={`h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                      plainLanguage
                        ? 'border-brass/60 bg-paper text-ink'
                        : 'border-ink/10 bg-[#F4F1EA] text-ink-400 hover:text-ink'
                    }`}
                  >
                    Simple language
                  </button>
                </div>

                {/* Right circular action buttons */}
                <div className="ml-auto flex items-center gap-1.5">
                  {question.length > 1400 && (
                    <span className="pr-1 font-mono text-[10px] text-ink-400">
                      {question.length}/2000
                    </span>
                  )}
                  {speechInSupported && (
                    <button
                      type="button"
                      onClick={handleToggleDictation}
                      aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
                      title={listening ? 'Stop mic' : 'Dictate'}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                        listening
                          ? 'animate-pulse border-seal bg-seal/10 text-seal'
                          : 'border-ink/10 bg-[#F4F1EA] text-ink-400 hover:text-ink'
                      }`}
                    >
                      {listening ? <MicOff size={15} /> : <Mic size={15} />}
                    </button>
                  )}
                  <button
                    type="submit"
                    aria-label={loading ? 'Sending question' : 'Send message'}
                    disabled={loading || !providerConsent || question.trim().length < 3}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    {loading ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={17} strokeWidth={2.2} />}
                  </button>
                </div>
              </div>
            </form>

            <p className="text-center text-[11px] text-ink-400">
              LegalLens provides legal information, not legal advice. Verify citations or consult a qualified Nigerian lawyer.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}

export default function AskPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[calc(100dvh-4rem)] items-center justify-center bg-[#F4F1EA] text-sm text-ink-400 lg:h-dvh">
          Loading AI Legal Assistant...
        </div>
      }
    >
      <AskPageContent />
    </Suspense>
  )
}
