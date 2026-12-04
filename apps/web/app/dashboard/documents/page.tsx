'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  Download,
  Eye,
  FileSearch,
  FileText,
  GitCompareArrows,
  LoaderCircle,
  MessageCircleQuestion,
  Scale,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  analyzeUserDocument,
  askAboutUserDocument,
  type DocumentAnalysisResponse,
  type DocumentAnalysisType,
  type UserDocumentAnswer,
} from '@/lib/api-client'
import { CONSENT_PURPOSES, ensureConsent, hasCurrentConsent } from '@/lib/consent'
import { motion, useReducedMotion } from 'motion/react'
import { CountUp } from '@/components/motion/CountUp'

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const ACCEPTED_TYPES = {
  pdf: { mime: 'application/pdf', label: 'PDF' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'DOCX',
  },
  txt: { mime: 'text/plain', label: 'TXT' },
  png: { mime: 'image/png', label: 'PNG' },
  jpg: { mime: 'image/jpeg', label: 'JPEG' },
  jpeg: { mime: 'image/jpeg', label: 'JPEG' },
} as const

interface UserDocument {
  id: string
  original_filename: string
  mime_type: string
  file_size_bytes: number
  processing_status: 'uploaded' | 'processing' | 'ready' | 'failed'
  processing_error: string | null
  page_count: number | null
  created_at: string
  storage_path: string
}

interface DocumentChunkPreview {
  id: string
  chunk_index: number
  page_number: number | null
  text: string
}

interface SavedQuestionRow {
  id: string
  question: string
  answer: string
  created_at: string
}

interface SavedAnalysisRow {
  id: string
  analysis_type: string
  summary_text: string
  result_json: Record<string, unknown> | null
  created_at: string
}

type DocumentTab = 'qa' | 'analysis' | 'compare' | 'preview'

const DOCUMENT_REVIEW_PROMPTS = [
  {
    label: 'Summarize key terms',
    description: 'A neutral overview of relevant retrieved passages.',
    Icon: FileSearch,
    question:
      'Using only the retrieved passages from this uploaded document, give a concise, neutral summary of the key terms they contain. Group related points by topic, cite every factual statement, and say that these passages may not represent the entire document.',
  },
  {
    label: 'Find dates and deadlines',
    description: 'Surface dates and notice periods stated in the text.',
    Icon: CalendarDays,
    question:
      'Which dates, deadlines, notice periods, renewal periods, or other time-sensitive actions are expressly stated in the retrieved passages? Cite each item. Do not calculate or infer dates. If none appear in these passages, say so without implying they are absent from the entire document.',
  },
  {
    label: 'Review payment terms',
    description: 'Locate amounts, fees, deposits and payment timing.',
    Icon: FileText,
    question:
      'What payment amounts, fees, deposits, payment timing, or other financial obligations are expressly described in the retrieved passages? Cite each item, distinguish exact text from anything not stated, and do not infer terms from outside the document.',
  },
  {
    label: 'Prepare questions for a lawyer',
    description: 'Turn unclear wording into questions to discuss.',
    Icon: Scale,
    question:
      'Based only on the retrieved passages, list specific wording or terms the reader may want to clarify with a qualified lawyer. Cite each item. Do not assess legality, identify a breach, or suggest that a term is missing from the entire document.',
  },
] as const

const ANALYSIS_OPTIONS: { value: Exclude<DocumentAnalysisType, 'comparison'>; label: string; description: string }[] = [
  { value: 'summary', label: 'Executive summary', description: 'Synthesize scope, parties, obligations, and core terms.' },
  { value: 'contract_review', label: 'Contract review', description: 'Full clause-by-clause review under Nigerian law standards.' },
  { value: 'clauses', label: 'Clause extraction', description: 'Extract named clauses, obligations, and governing provisions.' },
  { value: 'risks', label: 'Risk identification', description: 'Flag ambiguous, one-sided, or high-exposure obligations.' },
  { value: 'missing_clauses', label: 'Missing clauses check', description: 'Identify expected protections absent from retrieved text.' },
]

export default function DocumentsPage() {
  const reduceMotion = useReducedMotion()
  const [documents, setDocuments] = useState<UserDocument[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const [selectedDocumentId, setSelectedDocumentId] = useState('')
  const [workspaceTab, setWorkspaceTab] = useState<DocumentTab>('qa')
  const [file, setFile] = useState<File | null>(null)
  const [providerConsent, setProviderConsent] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<UserDocumentAnswer | null>(null)
  const [questionHistory, setQuestionHistory] = useState<SavedQuestionRow[]>([])

  const [analysisType, setAnalysisType] = useState<Exclude<DocumentAnalysisType, 'comparison'>>('contract_review')
  const [analysisResult, setAnalysisResult] = useState<DocumentAnalysisResponse | null>(null)
  const [analysisHistory, setAnalysisHistory] = useState<SavedAnalysisRow[]>([])
  const [analyzing, setAnalyzing] = useState(false)

  const [comparedDocumentId, setComparedDocumentId] = useState('')
  const [comparisonResult, setComparisonResult] = useState<DocumentAnalysisResponse | null>(null)
  const [comparing, setComparing] = useState(false)

  const [previewChunks, setPreviewChunks] = useState<DocumentChunkPreview[]>([])
  const [loadingPreview, setLoadingPreview] = useState(false)

  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [asking, setAsking] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)

  const selectedDocument = useMemo(
    () => documents.find((document) => document.id === selectedDocumentId) ?? null,
    [documents, selectedDocumentId],
  )

  const readyDocuments = useMemo(
    () => documents.filter((document) => document.processing_status === 'ready'),
    [documents],
  )

  const loadDocuments = useCallback(async () => {
    setLoading(true)
    try {
      const supabase = createClient()
      const { data, error: queryError } = await supabase
        .from('user_documents')
        .select('id, original_filename, mime_type, file_size_bytes, processing_status, processing_error, page_count, created_at, storage_path')
        .order('created_at', { ascending: false })

      if (queryError) throw queryError

      const rows = (data ?? []) as UserDocument[]
      setDocuments(rows)
      setSelectedDocumentId((current) =>
        rows.some((document) => document.id === current)
          ? current
          : rows.find((document) => document.processing_status === 'ready')?.id ?? '',
      )
    } catch (loadErr) {
      console.error('Could not load user documents:', loadErr)
      setError('Unable to load your documents. Please refresh and try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadSelectedDocumentDetails = useCallback(async (documentId: string) => {
    if (!documentId) {
      setQuestionHistory([])
      setAnalysisHistory([])
      setPreviewChunks([])
      return
    }
    setLoadingPreview(true)
    const supabase = createClient()
    const [qRes, aRes, cRes] = await Promise.allSettled([
      supabase
        .from('user_document_questions')
        .select('id, question, answer, created_at')
        .eq('document_id', documentId)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('document_analyses')
        .select('id, analysis_type, summary_text, result_json, created_at')
        .eq('document_id', documentId)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('user_document_chunks')
        .select('id, chunk_index, page_number, text')
        .eq('document_id', documentId)
        .order('chunk_index', { ascending: true })
        .limit(40),
    ])

    if (qRes.status === 'fulfilled' && !qRes.value.error && Array.isArray(qRes.value.data)) {
      setQuestionHistory(qRes.value.data as SavedQuestionRow[])
    } else {
      setQuestionHistory([])
    }

    if (aRes.status === 'fulfilled' && !aRes.value.error && Array.isArray(aRes.value.data)) {
      setAnalysisHistory(aRes.value.data as SavedAnalysisRow[])
    } else {
      setAnalysisHistory([])
    }

    if (cRes.status === 'fulfilled' && !cRes.value.error && Array.isArray(cRes.value.data)) {
      setPreviewChunks(cRes.value.data as DocumentChunkPreview[])
    } else {
      setPreviewChunks([])
    }
    setLoadingPreview(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadDocuments()
    })
    hasCurrentConsent(CONSENT_PURPOSES.privateDocuments).then((current) => {
      if (active && current) setProviderConsent(true)
    })
    return () => {
      active = false
    }
  }, [loadDocuments])

  useEffect(() => {
    let active = true
    if (!selectedDocumentId) return
    Promise.resolve().then(() => {
      if (active) void loadSelectedDocumentDetails(selectedDocumentId)
    })
    return () => {
      active = false
    }
  }, [loadSelectedDocumentDetails, selectedDocumentId])

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!file) {
      setError('Choose a PDF, DOCX, TXT, PNG, or JPEG file to upload.')
      return
    }
    if (!providerConsent) {
      setError('Confirm that your document text may be processed by our service providers.')
      return
    }
    if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
      setError('Files must be smaller than 15 MB.')
      return
    }

    const extension = file.name.split('.').pop()?.toLowerCase() as keyof typeof ACCEPTED_TYPES | undefined
    const typeInfo = extension ? ACCEPTED_TYPES[extension] : undefined
    const browserMime = file.type.toLowerCase()
    const mimeOk =
      !browserMime ||
      browserMime === typeInfo?.mime ||
      (typeInfo?.mime === 'image/jpeg' && browserMime === 'image/jpg')

    if (!typeInfo || !mimeOk) {
      setError('Only PDF, DOCX, TXT, PNG, and JPEG files are supported.')
      return
    }

    setUploading(true)
    let supabase: ReturnType<typeof createClient> | null = null
    let reservation: {
      document_id: string
      storage_path: string
      token: string
    } | null = null
    let uploadSucceeded = false

    try {
      supabase = createClient()
      await ensureConsent(CONSENT_PURPOSES.privateDocuments)
      const { data, error: reservationError } = await supabase.functions.invoke(
        'create-user-document-upload',
        {
          body: {
            filename: file.name,
            mime_type: typeInfo.mime,
            file_size_bytes: file.size,
          },
        },
      )
      if (reservationError) {
        throw new Error(await functionErrorMessage(reservationError, 'Could not prepare a secure upload.'))
      }
      if (
        !data ||
        typeof data.document_id !== 'string' ||
        typeof data.storage_path !== 'string' ||
        typeof data.token !== 'string'
      ) {
        throw new Error('The upload service returned an invalid reservation. Please try again.')
      }
      const uploadReservation = {
        document_id: data.document_id,
        storage_path: data.storage_path,
        token: data.token,
      }
      reservation = uploadReservation

      const { error: uploadError } = await supabase.storage
        .from('user-documents')
        .uploadToSignedUrl(uploadReservation.storage_path, uploadReservation.token, file, {
          contentType: typeInfo.mime,
        })

      if (uploadError) {
        throw new Error(`The file could not be uploaded: ${uploadError.message}`)
      }

      uploadSucceeded = true
      setSelectedDocumentId(uploadReservation.document_id)
      setFile(null)
      if (fileInput.current) fileInput.current.value = ''

      try {
        const { error: processingError } = await supabase.functions.invoke('process-user-document', {
          body: { document_id: uploadReservation.document_id },
        })
        if (processingError) {
          throw new Error(
            await functionErrorMessage(
              processingError,
              'Document uploaded, but processing could not be confirmed.',
            ),
          )
        }
      } catch (processingError) {
        console.error('Document was uploaded but processing did not complete:', processingError)
        setError(
          `${processingError instanceof Error ? processingError.message : 'Document processing could not be confirmed.'} The file is saved; check its status below and retry processing if needed.`,
        )
      }
    } catch (uploadFlowError) {
      console.error('Document upload failed:', uploadFlowError)
      setError(
        uploadFlowError instanceof Error
          ? uploadFlowError.message
          : 'The document could not be uploaded. Please try again.',
      )

      if (reservation && !uploadSucceeded && supabase) {
        try {
          await supabase.storage.from('user-documents').remove([reservation.storage_path])
        } catch (cleanupError) {
          console.error('Could not clean up a failed upload object:', cleanupError)
        }
        try {
          await supabase.from('user_documents').delete().eq('id', reservation.document_id)
        } catch (cleanupError) {
          console.error('Could not release failed upload reservation:', cleanupError)
        }
      }
    } finally {
      if (uploadSucceeded) await loadDocuments()
      setUploading(false)
    }
  }

  async function handleAsk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await askDocument(selectedDocument?.id, question)
  }

  async function askDocument(documentId: string | undefined, prompt: string) {
    if (!documentId || prompt.trim().length < 3) return
    if (!providerConsent) {
      setError('Please tick the AI consent checkbox above before asking questions.')
      return
    }

    setAsking(true)
    setError('')
    setAnswer(null)
    try {
      await ensureConsent(CONSENT_PURPOSES.privateDocuments)
      const result = await askAboutUserDocument(documentId, prompt.trim())
      setAnswer(result)
      setQuestion('')
      void loadSelectedDocumentDetails(documentId)
    } catch (askError) {
      setError(askError instanceof Error ? askError.message : 'Unable to ask about this document.')
    } finally {
      setAsking(false)
    }
  }

  async function handleRunAnalysis(selectedType: Exclude<DocumentAnalysisType, 'comparison'>) {
    if (!selectedDocument) return
    if (!providerConsent) {
      setError('Please tick the AI consent checkbox above before analyzing this document.')
      return
    }
    setAnalysisType(selectedType)
    setAnalyzing(true)
    setError('')
    try {
      await ensureConsent(CONSENT_PURPOSES.privateDocuments)
      const result = await analyzeUserDocument(selectedDocument.id, selectedType)
      setAnalysisResult(result)
      void loadSelectedDocumentDetails(selectedDocument.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document analysis failed.')
    } finally {
      setAnalyzing(false)
    }
  }

  async function handleCompareDocuments() {
    if (!selectedDocument || !comparedDocumentId || comparedDocumentId === selectedDocument.id) return
    if (!providerConsent) {
      setError('Please tick the AI consent checkbox above before comparing documents.')
      return
    }
    setComparing(true)
    setError('')
    try {
      await ensureConsent(CONSENT_PURPOSES.privateDocuments)
      const result = await analyzeUserDocument(selectedDocument.id, 'comparison', comparedDocumentId)
      setComparisonResult(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document comparison failed.')
    } finally {
      setComparing(false)
    }
  }

  function handleExportAnalysis(title: string, payload: DocumentAnalysisResponse | SavedAnalysisRow) {
    const body = `# Document Analysis (${payload.analysis_type})\nDocument: ${title}\n\n${payload.summary_text}`
    const blob = new Blob([body], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `legallens-analysis-${Date.now()}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function handleRetry(documentId: string) {
    setError('')
    try {
      if (providerConsent) await ensureConsent(CONSENT_PURPOSES.privateDocuments)
      const supabase = createClient()
      const { error: processingError } = await supabase.functions.invoke('process-user-document', {
        body: { document_id: documentId },
      })
      if (processingError) {
        throw new Error(await functionErrorMessage(processingError, 'Unable to retry document processing.'))
      }
    } catch (retryErr) {
      console.error('Could not retry document processing:', retryErr)
      setError(retryErr instanceof Error ? retryErr.message : 'Unable to retry document processing.')
    } finally {
      await loadDocuments()
    }
  }

  async function handleDelete(document: UserDocument) {
    if (!window.confirm(`Permanently delete "${document.original_filename}" and its Q&A history?`)) return

    setDeleting(document.id)
    setError('')
    const supabase = createClient()
    const { error: storageError } = await supabase.storage
      .from('user-documents')
      .remove([document.storage_path])
    if (storageError) {
      setError('Could not delete the stored file. The document record was kept.')
      setDeleting(null)
      return
    }

    const { error: deleteError } = await supabase
      .from('user_documents')
      .delete()
      .eq('id', document.id)
    if (deleteError) {
      setError('The stored file was removed, but its document record could not be deleted.')
      setDeleting(null)
      return
    }

    setDocuments((current) => current.filter((item) => item.id !== document.id))
    if (selectedDocumentId === document.id) {
      setSelectedDocumentId('')
      setAnswer(null)
      setAnalysisResult(null)
      setComparisonResult(null)
    }
    setDeleting(null)
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 md:py-14">
      <div className="mb-3 flex items-center gap-3">
        <FileText size={26} className="text-brass-600" />
        <p className="font-mono text-xs uppercase tracking-widest text-brass-600">Document intelligence workspace</p>
      </div>
      <h1 className="mb-3 font-display text-4xl text-ink">My documents</h1>
      <p className="mb-8 max-w-3xl leading-relaxed text-ink-400">
        Upload PDFs, DOCX files, plain text, or scanned PNG/JPEG documents. Extract text with OCR,
        preview extracted sections, ask questions, run contract risk &amp; clause analyses, or compare two files.
      </p>

      <div className="mb-8 rounded-lg border border-brass-600/20 bg-white p-4 text-sm text-ink-400">
        Your files are private to your account. Scanned PDFs and PNG/JPEG document images are routed through the
        configured OCR service for text extraction; extracted passages are indexed and analyzed via zero-data-retention
        AI providers. Maximum file size: 15 MB.
      </div>

      {error && (
        <div role="alert" className="mb-6 rounded-lg border border-seal/25 bg-seal/5 p-4 text-sm text-seal">
          {error}
        </div>
      )}

      <form
        onSubmit={handleUpload}
        onDragOver={(event) => {
          if (uploading) return
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          const dropped = event.dataTransfer.files?.[0]
          if (uploading || !dropped) return
          if (fileInput.current) fileInput.current.files = event.dataTransfer.files
          setFile(dropped)
        }}
        className={`mb-10 space-y-4 rounded-lg border border-dashed border-ink-100 bg-white p-5 transition-all duration-200 ${dragging ? 'dropzone-active' : ''}`}
      >
        {dragging && (
          <p role="status" className="font-mono text-xs uppercase tracking-widest text-brass-600">
            Release to select this file
          </p>
        )}
        {file && !dragging && (
          <p className="workflow-step rounded-lg bg-paper px-3 py-2 text-sm text-ink">
            Selected: <span className="font-medium">{file.name}</span>
          </p>
        )}
        <label htmlFor="user-document-file" className="block text-sm font-medium text-ink">
          Choose a PDF, DOCX, TXT, PNG, or JPEG file
        </label>
        <input
          ref={fileInput}
          id="user-document-file"
          type="file"
          accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,image/png,image/jpeg"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          disabled={uploading}
          className="block w-full text-sm text-ink-400 file:mr-4 file:rounded-lg file:border-0 file:bg-paper file:px-4 file:py-2 file:text-ink"
        />
        <label className="flex items-start gap-3 text-sm text-ink-400">
          <input
            type="checkbox"
            checked={providerConsent}
            onChange={(event) => setProviderConsent(event.target.checked)}
            disabled={uploading}
            className="mt-1"
          />
          <span>
            I agree that extracted document text may be processed through zero-data-retention AI providers
            for indexing, Q&amp;A, and clause analysis, and scanned pages/images may be extracted via the
            configured OCR gateway. I can withdraw consent in Settings.
          </span>
        </label>
        <button
          type="submit"
          disabled={uploading || !file || !providerConsent}
          className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 font-medium text-paper disabled:opacity-40"
        >
          {uploading ? <LoaderCircle size={16} className="animate-spin" /> : <Upload size={16} />}
          {uploading ? 'Uploading and indexing…' : 'Upload and process'}
        </button>
      </form>

      <section aria-labelledby="documents-heading" className="mb-10">
        <h2 id="documents-heading" className="mb-4 font-display text-2xl text-ink">Your files</h2>
        {!loading && documents.length > 0 && (
          <p className="mb-4 text-sm text-ink-400">
            <CountUp value={documents.length} className="font-medium text-ink" />{' '}
            {documents.length === 1 ? 'file' : 'files'} ·{' '}
            <CountUp value={readyDocuments.length} className="font-medium text-ink" /> ready
          </p>
        )}
        {loading && <p className="text-sm text-ink-400">Loading documents…</p>}
        {!loading && !error && documents.length === 0 && (
          <p className="rounded-lg border border-ink-100 bg-white p-5 text-sm text-ink-400">
            No documents uploaded yet.
          </p>
        )}
        <ul className="space-y-3">
          {documents.map((document) => (
            <motion.li
              key={document.id}
              layout={!reduceMotion}
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.2, 0.75, 0.25, 1] }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink-100 bg-white p-4 transition-colors hover:border-brass/40"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">{document.original_filename}</p>
                <p className="mt-1 flex items-center gap-2 text-xs text-ink-400">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2 w-2 rounded-full ${
                      document.processing_status === 'ready'
                        ? 'bg-ink-600'
                        : document.processing_status === 'failed'
                          ? 'bg-seal'
                          : 'status-dot-processing bg-brass'
                    }`}
                  />
                  <span>
                    {(document.file_size_bytes / (1024 * 1024)).toFixed(1)} MB
                    {document.page_count ? ` · ${document.page_count} pages` : ''}
                    {' · '}
                    {document.processing_status === 'ready' ? 'Ready' : document.processing_status}
                  </span>
                </p>
                {document.processing_error && (
                  <p className="mt-2 text-xs text-seal">{document.processing_error}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {document.processing_status === 'ready' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDocumentId(document.id)
                      setAnswer(null)
                      setAnalysisResult(null)
                      setComparisonResult(null)
                    }}
                    aria-pressed={selectedDocumentId === document.id}
                    className={`rounded-lg px-3 py-2 text-sm font-medium ${
                      selectedDocumentId === document.id
                        ? 'bg-ink text-paper'
                        : 'border border-ink-100 text-ink hover:border-brass/40'
                    }`}
                  >
                    Inspect
                  </button>
                )}
                {(document.processing_status === 'uploaded' || document.processing_status === 'failed') && (
                  <button
                    type="button"
                    onClick={() => void handleRetry(document.id)}
                    className="rounded-lg border border-ink-100 px-3 py-2 text-sm text-ink"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDelete(document)}
                  disabled={deleting === document.id}
                  aria-label={`Delete ${document.original_filename}`}
                  className="rounded-lg p-2 text-seal hover:bg-seal/5 disabled:opacity-50"
                >
                  {deleting === document.id ? <LoaderCircle size={17} className="animate-spin" /> : <Trash2 size={17} />}
                </button>
              </div>
            </motion.li>
          ))}
        </ul>
      </section>

      {selectedDocument && selectedDocument.processing_status === 'ready' && (
        <section aria-labelledby="document-question-heading" className="rounded-2xl border border-ink-100 bg-white p-5 sm:p-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">Selected document</p>
              <h2 id="document-question-heading" className="font-display text-2xl text-ink">
                {selectedDocument.original_filename}
              </h2>
            </div>
            <div role="tablist" aria-label="Document tools" className="flex flex-wrap gap-1.5">
              {[
                { id: 'qa', label: 'Ask Q&A', Icon: MessageCircleQuestion },
                { id: 'analysis', label: 'AI Analysis', Icon: Sparkles },
                { id: 'compare', label: 'Compare', Icon: GitCompareArrows },
                { id: 'preview', label: 'Preview text', Icon: Eye },
              ].map(({ id, label, Icon }) => {
                const active = workspaceTab === id
                return (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setWorkspaceTab(id as DocumentTab)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active ? 'bg-ink text-white' : 'border border-ink-100 bg-paper/50 text-ink-400 hover:text-ink'
                    }`}
                  >
                    <Icon size={13} />
                    {label}
                  </button>
                )
              })}
            </div>
          </div>

          {workspaceTab === 'qa' && (
            <>
              <div className="mb-5 grid gap-3 sm:grid-cols-2">
                {DOCUMENT_REVIEW_PROMPTS.map(({ label, description, Icon, question: reviewQuestion }) => (
                  <button
                    key={label}
                    type="button"
                    disabled={asking}
                    onClick={() => {
                      setQuestion(reviewQuestion)
                      void askDocument(selectedDocument.id, reviewQuestion)
                    }}
                    className="group flex min-h-20 items-start gap-3 rounded-lg border border-ink-100 bg-paper/30 p-4 text-left transition-all hover:border-brass/40 hover:bg-white disabled:opacity-60"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-brass-600 ring-1 ring-ink-100/70">
                      <Icon size={18} />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-ink">{label}</span>
                      <span className="mt-1 block text-xs leading-5 text-ink-400">{description}</span>
                    </span>
                  </button>
                ))}
              </div>

              <form onSubmit={handleAsk} className="rounded-lg border border-ink-100 bg-paper/20 p-4">
                <label htmlFor="document-question" className="mb-2 block text-sm font-medium text-ink">
                  Ask about a specific clause or topic
                </label>
                <textarea
                  id="document-question"
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  maxLength={2000}
                  rows={3}
                  placeholder="Ask what this document says about a topic, clause, date, or obligation."
                  className="w-full resize-y bg-transparent leading-relaxed text-ink placeholder:text-ink-400 focus:outline-none"
                />
                <div className="flex items-center justify-between gap-4 border-t border-ink-100 pt-3">
                  <span className="text-xs text-ink-400">{question.length}/2000</span>
                  <button
                    type="submit"
                    disabled={asking || question.trim().length < 3 || !providerConsent}
                    className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper disabled:opacity-40"
                  >
                    {asking ? <LoaderCircle size={15} className="animate-spin" /> : <MessageCircleQuestion size={15} />}
                    {asking ? 'Checking document' : 'Ask about document'}
                  </button>
                </div>
              </form>

              {answer && (
                <article className="mt-5 rounded-lg border border-brass/30 bg-paper/40 p-5">
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{answer.answer}</p>
                  {answer.citations.length > 0 && (
                    <div className="mt-4 border-t border-ink-100 pt-3">
                      <p className="mb-1.5 font-mono text-[10px] uppercase tracking-widest text-brass-600">
                        Passages used
                      </p>
                      <ul className="space-y-1 text-xs text-ink-400">
                        {answer.citations.map((citation) => (
                          <li key={citation.chunk_id}>{citation.label}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              )}

              {questionHistory.length > 0 && (
                <div className="mt-6 border-t border-ink-100 pt-5">
                  <h3 className="font-mono text-xs uppercase tracking-widest text-brass-600">Previous Q&amp;A</h3>
                  <ul className="mt-3 space-y-3">
                    {questionHistory.slice(0, 5).map((item) => (
                      <li key={item.id} className="rounded-lg border border-ink-100 bg-paper/30 p-3.5 text-sm">
                        <p className="font-medium text-ink">Q: {item.question}</p>
                        <p className="mt-1.5 whitespace-pre-line text-xs leading-6 text-ink-400">{item.answer}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {workspaceTab === 'analysis' && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ANALYSIS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={analyzing || !providerConsent}
                    onClick={() => void handleRunAnalysis(opt.value)}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      analysisType === opt.value
                        ? 'border-ink bg-ink text-white'
                        : 'border-ink-100 bg-paper/40 text-ink hover:border-brass/50'
                    } disabled:opacity-50`}
                  >
                    <p className="text-sm font-semibold">{opt.label}</p>
                    <p className={`mt-1 text-xs leading-5 ${analysisType === opt.value ? 'text-white/75' : 'text-ink-400'}`}>
                      {opt.description}
                    </p>
                  </button>
                ))}
              </div>

              {analyzing && (
                <div role="status" className="flex items-center gap-2 rounded-lg border border-brass/30 bg-paper/50 p-4 text-sm text-ink-400">
                  <LoaderCircle size={16} className="animate-spin" />
                  Running {analysisType.replace(/_/g, ' ')} analysis…
                </div>
              )}

              {analysisResult && (
                <article className="rounded-xl border border-brass/30 bg-paper/30 p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wide text-brass-600">
                      <ShieldAlert size={14} /> {analysisResult.analysis_type.replace(/_/g, ' ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleExportAnalysis(selectedDocument.original_filename, analysisResult)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-ink-100 bg-white px-3 py-1 text-xs font-medium text-ink hover:border-brass/50"
                    >
                      <Download size={13} /> Export (.md)
                    </button>
                  </div>
                  <p className="whitespace-pre-line text-sm leading-7 text-ink">{analysisResult.summary_text}</p>
                </article>
              )}

              {analysisHistory.length > 0 && (
                <div className="border-t border-ink-100 pt-4">
                  <h3 className="font-mono text-xs uppercase tracking-widest text-brass-600">Saved analyses</h3>
                  <ul className="mt-3 space-y-2.5">
                    {analysisHistory.map((item) => (
                      <li key={item.id} className="rounded-lg border border-ink-100 bg-paper/30 p-3.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] uppercase text-brass-600">
                            {item.analysis_type.replace(/_/g, ' ')} · {new Date(item.created_at).toLocaleDateString()}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleExportAnalysis(selectedDocument.original_filename, item)}
                            className="inline-flex items-center gap-1 text-xs text-ink-400 hover:text-ink"
                          >
                            <Download size={12} /> Export
                          </button>
                        </div>
                        <p className="mt-2 line-clamp-4 whitespace-pre-line text-xs leading-6 text-ink-400">
                          {item.summary_text}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {workspaceTab === 'compare' && (
            <div className="space-y-4">
              {readyDocuments.length < 2 ? (
                <p className="text-sm text-ink-400">
                  Upload and process at least two documents to compare clauses and obligations side by side.
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <label className="flex-1 text-xs font-medium text-ink-400">
                      Compare {selectedDocument.original_filename} against:
                      <select
                        value={comparedDocumentId}
                        onChange={(event) => setComparedDocumentId(event.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-ink-100 bg-paper/50 px-3 text-sm text-ink focus:border-brass focus:outline-none"
                      >
                        <option value="">Select second ready document…</option>
                        {readyDocuments
                          .filter((d) => d.id !== selectedDocument.id)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.original_filename}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={!comparedDocumentId || comparing || !providerConsent}
                      onClick={() => void handleCompareDocuments()}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
                    >
                      {comparing ? <LoaderCircle size={15} className="animate-spin" /> : <GitCompareArrows size={15} />}
                      {comparing ? 'Comparing…' : 'Compare documents'}
                    </button>
                  </div>

                  {comparisonResult && (
                    <article className="rounded-xl border border-brass/30 bg-paper/30 p-5">
                      <p className="whitespace-pre-line text-sm leading-7 text-ink">{comparisonResult.summary_text}</p>
                    </article>
                  )}
                </>
              )}
            </div>
          )}

          {workspaceTab === 'preview' && (
            <div className="space-y-3">
              {loadingPreview ? (
                <p className="text-sm text-ink-400">Loading extracted text chunks…</p>
              ) : previewChunks.length === 0 ? (
                <p className="text-sm text-ink-400">No extracted text chunks found for this document.</p>
              ) : (
                previewChunks.map((chunk) => (
                  <div key={chunk.id} className="rounded-lg border border-ink-100 bg-paper/40 p-4">
                    <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wide text-brass-600">
                      Passage {chunk.chunk_index + 1}
                      {chunk.page_number ? ` · Page ${chunk.page_number}` : ''}
                    </p>
                    <p className="whitespace-pre-line text-xs leading-6 text-ink">{chunk.text}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

async function functionErrorMessage(
  error: { message: string; context?: unknown },
  fallback: string,
): Promise<string> {
  if (error.context instanceof Response) {
    try {
      const body: unknown = await error.context.clone().json()
      if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
        return body.error
      }
    } catch {
      return `${fallback} (HTTP ${error.context.status})`
    }
    return `${fallback} (HTTP ${error.context.status})`
  }
  return error.message || fallback
}
