import { createClient } from 'npm:@supabase/supabase-js@2'
import { Buffer } from 'node:buffer'
import pdfParse from 'npm:pdf-parse@1.1.1'
import { Unzip, UnzipInflate } from 'npm:fflate@0.8.2'
import {
  chunkDocumentPages,
  decodeTextFile,
  docxXmlToText,
  MAX_CHUNKS,
  MAX_EXTRACTED_CHARACTERS,
  validateDocxArchiveSize,
} from './logic.mjs'
import {
  embedWithOpenRouterResult,
  extractImageTextWithOpenRouter,
  type OpenRouterVisionResult,
} from '../_shared/openrouter.ts'
import { checkConsent, CONSENT_PURPOSES } from '../_shared/consent.mjs'
import { checkDailyTokenBudget, recordAiUsage } from '../_shared/ai/providers.ts'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import {
  evaluateFeatureGuard,
  evaluateMaintenanceGuard,
  resolveProviderPolicy,
} from '../_shared/runtime-config.mjs'
import { isActiveAdminUser, loadRuntimeConfig } from '../_shared/runtime-config.ts'
import {
  enforceRateLimit,
  rateLimitHeaders,
  readBoundedJson,
} from '../_shared/rate-limit.mjs'

const MAX_FILE_BYTES = 15 * 1024 * 1024
const MAX_PDF_PAGES = 200
const MAX_OCR_PAGES = 10
const MIN_PAGE_TEXT_CHARACTERS = 40
const EMBEDDING_BATCH_SIZE = 32
const PROCESS_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()
const PROCESS_RATE_LIMIT = { maxRequests: 10, windowSeconds: 60 }

interface ExtractedDocumentText {
  pages: Array<{ page_number: number | null; text: string }>
  page_count: number | null
  character_count: number
}

interface UserDocument {
  id: string
  owner_id: string
  original_filename: string
  storage_path: string
  mime_type: string
  file_size_bytes: number
  processing_status: 'uploaded' | 'processing' | 'ready' | 'failed'
}

class DocumentProcessingError extends Error {
  readonly status: number

  constructor(message: string, status = 422) {
    super(message)
    this.status = status
  }
}

Deno.serve(async (request: Request) => {
  const corsHeaders = buildCorsHeaders(request, 'POST, OPTIONS')
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const openRouterKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !openRouterKey) {
    console.error('Document processing environment is incomplete')
    return jsonResponse({ error: 'Document processing is not configured' }, 503, corsHeaders)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization) return jsonResponse({ error: 'Missing Authorization header' }, 401, corsHeaders)

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  })
  const {
    data: { user },
    error: authError,
  } = await caller.auth.getUser()
  if (authError || !user) return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders)

  const consent = await checkConsent(caller, CONSENT_PURPOSES.privateDocuments)
  if (!consent.ok) return jsonResponse(consent.body, consent.status, corsHeaders)

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const runtimeConfig = await loadRuntimeConfig(service)
  const isAdmin = await isActiveAdminUser(service, user.id, user.app_metadata?.role)
  const maintenanceCheck = evaluateMaintenanceGuard({ config: runtimeConfig, isAdmin })
  if (!maintenanceCheck.allowed) {
    return jsonResponse({ error: maintenanceCheck.error, code: maintenanceCheck.code }, maintenanceCheck.status, corsHeaders)
  }
  const docFlagCheck = evaluateFeatureGuard({ config: runtimeConfig, flagKey: 'document_workspace' })
  if (!docFlagCheck.allowed) {
    return jsonResponse({ error: docFlagCheck.error, code: docFlagCheck.code, flag: docFlagCheck.flag }, docFlagCheck.status, corsHeaders)
  }
  const openRouterPolicy = resolveProviderPolicy({ config: runtimeConfig, providerId: 'openrouter', env: Deno.env.toObject() })
  if (!openRouterPolicy.allowed) {
    return jsonResponse(
      { error: 'Primary AI provider is temporarily disabled by platform administrators.', code: 'provider_disabled' },
      503,
      corsHeaders,
    )
  }

  const rateLimit = await enforceRateLimit(
    service,
    user.id,
    'document_process',
    PROCESS_RATE_LIMIT,
    PROCESS_RATE_BUCKETS,
  )
  if (!rateLimit.allowed) {
    return jsonResponse(
      { error: 'Too many document processing requests. Please wait a minute before trying again.' },
      429,
      corsHeaders,
      rateLimitHeaders(rateLimit),
    )
  }

  const tokenBudget = await checkDailyTokenBudget(caller)
  if (!tokenBudget.allowed) {
    return jsonResponse(
      {
        error: 'Daily AI token limit reached. Please try again tomorrow.',
        code: 'token_budget_exceeded',
      },
      429,
      corsHeaders,
    )
  }

  const parsedBody = await readBoundedJson(request, 10_000)
  if (!parsedBody.ok) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status, corsHeaders)
  }
  const body = parsedBody.data as { document_id?: unknown }

  if (typeof body.document_id !== 'string' || !isUuid(body.document_id)) {
    return jsonResponse({ error: 'A valid document_id is required' }, 400, corsHeaders)
  }

  let claimedDocument: UserDocument | null = null

  try {
    const { data: document, error: lookupError } = await service
      .from('user_documents')
      .select('id, owner_id, original_filename, storage_path, mime_type, file_size_bytes, processing_status')
      .eq('id', body.document_id)
      .eq('owner_id', user.id)
      .maybeSingle()

    if (lookupError) throw new Error('Could not load document record')
    if (!document) return jsonResponse({ error: 'Document not found' }, 404, corsHeaders)
    if (document.processing_status === 'ready') {
      return jsonResponse({ document_id: document.id, status: 'ready' }, 200, corsHeaders)
    }

    const staleCutoffIso = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const nowIso = new Date().toISOString()
    let { data: claimed, error: claimError } = await service
      .from('user_documents')
      .update({
        processing_status: 'processing',
        processing_error: null,
        processing_started_at: nowIso,
      })
      .eq('id', document.id)
      .eq('owner_id', user.id)
      .or(
        `processing_status.in.(uploaded,failed),and(processing_status.eq.processing,processing_started_at.lt.${staleCutoffIso})`,
      )
      .select('id')
      .maybeSingle()

    // Backwards compatibility if audit_hardening_v2_migration.sql (processing_started_at) is not applied yet.
    if (claimError?.code === '42703') {
      const legacyClaim = await service
        .from('user_documents')
        .update({ processing_status: 'processing', processing_error: null })
        .eq('id', document.id)
        .eq('owner_id', user.id)
        .in('processing_status', ['uploaded', 'failed'])
        .select('id')
        .maybeSingle()
      claimed = legacyClaim.data
      claimError = legacyClaim.error
    }

    if (claimError) throw new Error('Could not start document processing')
    if (!claimed) {
      return jsonResponse({ error: 'Document is already being processed' }, 409, corsHeaders)
    }
    claimedDocument = document

    const expectedExt = extensionForMime(document.mime_type)
    const expectedPath = expectedExt ? `${user.id}/${document.id}.${expectedExt}` : null
    if (
      document.owner_id !== user.id ||
      document.file_size_bytes < 1 ||
      document.file_size_bytes > MAX_FILE_BYTES ||
      !expectedPath ||
      document.storage_path !== expectedPath
    ) {
      throw new DocumentProcessingError('Document metadata is invalid.')
    }

    const { data: object, error: downloadError } = await service.storage
      .from('user-documents')
      .download(document.storage_path)
    if (downloadError || !object) throw new Error('Could not download uploaded document')

    const bytes = new Uint8Array(await object.arrayBuffer())
    if (bytes.byteLength !== document.file_size_bytes || bytes.byteLength > MAX_FILE_BYTES) {
      throw new DocumentProcessingError('Uploaded document size does not match its record.')
    }

    let extracted = await extractDocumentText(bytes, document.mime_type)
    let ocrUsage: Omit<OpenRouterVisionResult, 'text' | 'provider'> | null = null
    if (document.mime_type === 'application/pdf') {
      extracted = await recognizeScannedPdfPages(bytes, extracted)
    } else if (document.mime_type === 'image/png' || document.mime_type === 'image/jpeg') {
      const recognized = await recognizeImageDocument(bytes, document.mime_type, openRouterKey)
      extracted = recognized.extracted
      ocrUsage = recognized.ocrUsage ?? null
    }
    if (ocrUsage) {
      await recordAiUsage(service, {
        userId: user.id,
        feature: 'process_user_document',
        provider: 'openrouter',
        model: ocrUsage.model,
        promptTokens: ocrUsage.usage.promptTokens,
        completionTokens: ocrUsage.usage.completionTokens,
        totalTokens: ocrUsage.usage.totalTokens,
        status: 'ok',
        fallbackUsed: ocrUsage.fallbackUsed,
        latencyMs: ocrUsage.latencyMs,
      })
    }
    let chunks: ReturnType<typeof chunkDocumentPages>
    try {
      chunks = chunkDocumentPages(extracted.pages)
    } catch (error) {
      throw new DocumentProcessingError(
        error instanceof Error ? error.message : 'Could not split document text safely.'
      )
    }
    if (chunks.length > MAX_CHUNKS) {
      throw new DocumentProcessingError(`This document exceeds the ${MAX_CHUNKS}-section processing limit.`)
    }

    const totalCharacters = chunks.reduce((sum, chunk) => sum + chunk.text.length, 0)
    if (totalCharacters > MAX_EXTRACTED_CHARACTERS) {
      throw new DocumentProcessingError('This document contains too much text to process safely.')
    }

    const estimatedEmbeddingTokens = Math.ceil(totalCharacters / 4)
    if (tokenBudget.remainingTokens < estimatedEmbeddingTokens) {
      throw new DocumentProcessingError(
        'Daily AI token budget exceeded for document indexing. Please try again tomorrow.',
        429,
      )
    }

    const embeddings: number[][] = []
    let embeddingModel = 'openai/text-embedding-3-small'
    let promptTokens = 0
    let completionTokens = 0
    let totalTokens = 0
    let embedLatencyMs = 0
    for (let start = 0; start < chunks.length; start += EMBEDDING_BATCH_SIZE) {
      const batch = chunks.slice(start, start + EMBEDDING_BATCH_SIZE).map((chunk) => chunk.text)
      const batchResult = await embedWithOpenRouterResult(openRouterKey, batch)
      embeddings.push(...batchResult.vectors)
      embeddingModel = batchResult.model
      promptTokens += batchResult.usage.promptTokens
      completionTokens += batchResult.usage.completionTokens
      totalTokens += batchResult.usage.totalTokens
      embedLatencyMs += batchResult.latencyMs
    }

    await recordAiUsage(service, {
      userId: user.id,
      feature: 'process_user_document',
      provider: 'openrouter',
      model: embeddingModel,
      promptTokens,
      completionTokens,
      totalTokens,
      status: 'ok',
      latencyMs: embedLatencyMs,
    })

    const { error: clearError } = await service
      .from('user_document_chunks')
      .delete()
      .eq('document_id', document.id)
      .eq('owner_id', user.id)
    if (clearError) throw new Error('Could not prepare document index')

    const rows = chunks.map((chunk, index) => ({
      document_id: document.id,
      owner_id: user.id,
      chunk_index: chunk.chunk_index,
      page_number: chunk.page_number,
      text: chunk.text,
      embedding: embeddings[index],
      embedding_model: embeddingModel,
    }))

    for (let start = 0; start < rows.length; start += 50) {
      const { error: insertError } = await service
        .from('user_document_chunks')
        .insert(rows.slice(start, start + 50))
      if (insertError) throw new Error('Could not save document index')
    }

    const checksum = await sha256(bytes)
    const { error: readyError } = await service
      .from('user_documents')
      .update({
        processing_status: 'ready',
        processing_error: null,
        page_count: extracted.page_count,
        character_count: extracted.character_count,
        checksum_sha256: checksum,
      })
      .eq('id', document.id)
      .eq('owner_id', user.id)
      .eq('processing_status', 'processing')
    if (readyError) throw new Error('Could not complete document indexing')

    return jsonResponse({
      document_id: document.id,
      status: 'ready',
      sections_indexed: rows.length,
      page_count: extracted.page_count,
    }, 200, corsHeaders)
  } catch (error) {
    console.error('Document processing failed:', error)
    if (claimedDocument) {
      const message =
        error instanceof DocumentProcessingError
          ? error.message
          : 'Document processing failed. Please try again.'
      const { error: updateError } = await service
        .from('user_document_chunks')
        .delete()
        .eq('document_id', claimedDocument.id)
        .eq('owner_id', user.id)
      if (updateError) console.error('Failed to clean partial document index:', updateError)

      const { error: statusError } = await service
        .from('user_documents')
        .update({ processing_status: 'failed', processing_error: message })
        .eq('id', claimedDocument.id)
        .eq('owner_id', user.id)
        .eq('processing_status', 'processing')
      if (statusError) console.error('Failed to record document processing failure:', statusError)
      const status = error instanceof DocumentProcessingError ? error.status : 502
      return jsonResponse({ error: message }, status, corsHeaders)
    }

    return jsonResponse({ error: 'Could not process document' }, 502, corsHeaders)
  }
})

async function extractDocumentText(
  bytes: Uint8Array,
  mimeType: string,
): Promise<ExtractedDocumentText> {
  if (mimeType === 'text/plain') {
    let text: string
    try {
      text = decodeTextFile(bytes)
    } catch (error) {
      throw new DocumentProcessingError(
        error instanceof Error ? error.message : 'Text file is invalid.'
      )
    }
    return { pages: [{ page_number: null, text }], page_count: null, character_count: text.length }
  }

  if (mimeType === 'application/pdf') {
    if (!hasPdfSignature(bytes)) throw new DocumentProcessingError('This file is not a valid PDF.')
    const pages: Array<{ page_number: number | null; text: string }> = []
    let pageNumber = 0
    let runningCharacters = 0
    let parsed: { numpages: number }
    const parsePromise = pdfParse(Buffer.from(bytes), {
      max: MAX_PDF_PAGES + 1,
      pagerender: async (page: { getTextContent(): Promise<{ items: Array<{ str?: string }> }> }) => {
        pageNumber += 1
        const content = await page.getTextContent()
        const text = content.items.map((item) => item.str ?? '').join(' ')
        runningCharacters += text.length
        if (runningCharacters > MAX_EXTRACTED_CHARACTERS) {
          throw new DocumentProcessingError('This PDF contains too much text to process safely.')
        }
        pages.push({ page_number: pageNumber, text })
        return text
      },
    })
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(
        () => reject(new DocumentProcessingError('PDF parsing timed out.', 408)),
        45_000,
      )
    })
    try {
      parsed = await Promise.race([parsePromise, timeoutPromise])
    } catch (error) {
      if (error instanceof DocumentProcessingError) throw error
      throw new DocumentProcessingError('Unable to read this PDF. Check that the file is not damaged or password-protected.')
    } finally {
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle)
    }
    if (parsed.numpages > MAX_PDF_PAGES) {
      throw new DocumentProcessingError(`PDFs are limited to ${MAX_PDF_PAGES} pages.`)
    }
    if (pageNumber !== parsed.numpages) {
      throw new DocumentProcessingError('Not all PDF pages could be read.')
    }
    const characterCount = pages.reduce((sum, page) => sum + page.text.length, 0)
    if (characterCount > MAX_EXTRACTED_CHARACTERS) {
      throw new DocumentProcessingError('This PDF contains too much text to process safely.')
    }
    return { pages, page_count: parsed.numpages, character_count: characterCount }
  }

  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    if (!hasZipSignature(bytes)) throw new DocumentProcessingError('This file is not a valid DOCX document.')
    try {
      validateDocxArchiveSize(bytes)
      // Streaming decompression counts ACTUAL emitted bytes so spoofed ZIP headers cannot bypass limits (LL-HIGH-09).
      const maxXmlBytes = MAX_EXTRACTED_CHARACTERS * 4
      const chunks: Uint8Array[] = []
      let emittedBytes = 0
      let foundDocumentXml = false
      let overflowed = false

      const unzipper = new Unzip((file) => {
        if (file.name !== 'word/document.xml') return
        foundDocumentXml = true
        file.ondata = (err, chunk, _final) => {
          if (err) throw err
          if (overflowed) return
          emittedBytes += chunk.byteLength
          if (emittedBytes > maxXmlBytes) {
            overflowed = true
            chunks.length = 0
            return
          }
          chunks.push(chunk)
        }
        file.start()
      })
      unzipper.register(UnzipInflate)
      unzipper.push(bytes, true)

      if (overflowed) {
        throw new DocumentProcessingError('DOCX expands beyond the safe processing limit.')
      }
      if (!foundDocumentXml || emittedBytes === 0) {
        throw new DocumentProcessingError('DOCX file is missing its document body.')
      }
      const xmlBytes = new Uint8Array(emittedBytes)
      let cursor = 0
      for (const chunk of chunks) {
        xmlBytes.set(chunk, cursor)
        cursor += chunk.byteLength
      }
      const xml = new TextDecoder('utf-8', { fatal: true }).decode(xmlBytes)
      const text = docxXmlToText(xml)
      return { pages: [{ page_number: null, text }], page_count: null, character_count: text.length }
    } catch (error) {
      if (error instanceof DocumentProcessingError) throw error
      throw new DocumentProcessingError('Unable to read this DOCX file.')
    }
  }

  if (mimeType === 'image/png' || mimeType === 'image/jpeg') {
    const validImage = mimeType === 'image/png' ? hasPngSignature(bytes) : hasJpegSignature(bytes)
    if (!validImage) throw new DocumentProcessingError('This file is not a valid PNG or JPEG image.')
    const dims = getImageDimensions(bytes, mimeType)
    if (dims && dims.width * dims.height > 30_000_000) {
      throw new DocumentProcessingError('Image resolution exceeds safe processing limits (30 megapixels).', 413)
    }
    return { pages: [{ page_number: 1, text: '' }], page_count: 1, character_count: 0 }
  }

  throw new DocumentProcessingError('Only PDF, DOCX, TXT, PNG, and JPEG documents are supported.')
}

async function recognizeImageDocument(
  bytes: Uint8Array,
  mimeType: 'image/png' | 'image/jpeg',
  openRouterKey: string,
): Promise<{
  extracted: ExtractedDocumentText
  ocrUsage?: Omit<OpenRouterVisionResult, 'text' | 'provider'>
}> {
  const gatewayUrl = Deno.env.get('UNLIMITED_OCR_GATEWAY_URL')
  const gatewayKey = Deno.env.get('UNLIMITED_OCR_GATEWAY_KEY')
  if (!gatewayUrl || !gatewayKey) {
    if (bytes.byteLength > 5 * 1024 * 1024) {
      throw new DocumentProcessingError('Image exceeds the 5 MiB limit for cloud Vision OCR.', 413)
    }
    try {
      const vision = await extractImageTextWithOpenRouter(openRouterKey, bytes, mimeType)
      const text = vision.text.trim()
      if (!text) {
        throw new DocumentProcessingError('No readable text could be extracted from this image.', 422)
      }
      if (text.length > MAX_EXTRACTED_CHARACTERS) {
        throw new DocumentProcessingError('This image contains too much text to process safely.')
      }
      return {
        extracted: { pages: [{ page_number: 1, text }], page_count: 1, character_count: text.length },
        ocrUsage: {
          model: vision.model,
          usage: vision.usage,
          fallbackUsed: vision.fallbackUsed,
          latencyMs: vision.latencyMs,
        },
      }
    } catch (error) {
      if (error instanceof DocumentProcessingError) throw error
      console.error('OpenRouter Vision OCR failed:', error)
      throw new DocumentProcessingError('Image text extraction via OpenRouter is temporarily unavailable.', 502)
    }
  }

  let gatewayBase: URL
  try {
    gatewayBase = new URL(gatewayUrl)
  } catch {
    throw new DocumentProcessingError('OCR gateway configuration is invalid.', 503)
  }
  if (
    (gatewayBase.protocol !== 'https:' &&
      !['localhost', '127.0.0.1'].includes(gatewayBase.hostname)) ||
    gatewayBase.username ||
    gatewayBase.password
  ) {
    throw new DocumentProcessingError('OCR gateway must use HTTPS.', 503)
  }

  let response: Response
  try {
    const url = new URL('/v1/ocr/image', gatewayBase)
    const requestBytes = new Uint8Array(bytes.byteLength)
    requestBytes.set(bytes)
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gatewayKey}`,
        'Content-Type': mimeType,
      },
      body: requestBytes.buffer,
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    console.error('Unlimited-OCR image request failed:', error)
    throw new DocumentProcessingError('Image OCR is temporarily unavailable.', 502)
  }

  if (!response.ok) {
    throw new DocumentProcessingError('Image OCR is temporarily unavailable.', 502)
  }

  let result: { text?: unknown }
  try {
    result = await response.json()
  } catch {
    throw new DocumentProcessingError('Unlimited-OCR gateway returned an invalid response.', 502)
  }
  if (typeof result.text !== 'string' || !result.text.trim()) {
    throw new DocumentProcessingError('No readable text could be extracted from this image.', 422)
  }
  const text = result.text.trim()
  if (text.length > MAX_EXTRACTED_CHARACTERS) {
    throw new DocumentProcessingError('This image contains too much text to process safely.')
  }
  return {
    extracted: { pages: [{ page_number: 1, text }], page_count: 1, character_count: text.length },
  }
}

async function recognizeScannedPdfPages(
  bytes: Uint8Array,
  extracted: ExtractedDocumentText,
): Promise<ExtractedDocumentText> {
  const pageNumbers: number[] = []
  for (const page of extracted.pages) {
    if (
      page.page_number !== null &&
      page.text.trim().length < MIN_PAGE_TEXT_CHARACTERS
    ) {
      pageNumbers.push(page.page_number)
    }
  }
  if (pageNumbers.length === 0) return extracted
  if (pageNumbers.length > MAX_OCR_PAGES) {
    throw new DocumentProcessingError(
      `OCR is limited to ${MAX_OCR_PAGES} scanned pages per document.`, 413
    )
  }

  const gatewayUrl = Deno.env.get('UNLIMITED_OCR_GATEWAY_URL')
  const gatewayKey = Deno.env.get('UNLIMITED_OCR_GATEWAY_KEY')
  if (!gatewayUrl || !gatewayKey) {
    throw new DocumentProcessingError(
      'This PDF appears to be a scanned image with no selectable text. Configure a scanned-PDF OCR gateway or upload pages as PNG or JPEG images to extract text with OpenRouter.',
      503,
    )
  }

  let gatewayBase: URL
  try {
    gatewayBase = new URL(gatewayUrl)
  } catch {
    throw new DocumentProcessingError('Scanned PDF OCR gateway configuration is invalid.', 503)
  }
  if (
    (gatewayBase.protocol !== 'https:' &&
      !['localhost', '127.0.0.1'].includes(gatewayBase.hostname)) ||
    gatewayBase.username ||
    gatewayBase.password
  ) {
    throw new DocumentProcessingError('Scanned PDF OCR gateway must use HTTPS.', 503)
  }

  let response: Response
  try {
    const url = new URL('/v1/ocr/pdf', gatewayBase)
    url.searchParams.set('pages', pageNumbers.join(','))
    const requestBytes = new Uint8Array(bytes.byteLength)
    requestBytes.set(bytes)
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gatewayKey}`,
        'Content-Type': 'application/pdf',
      },
      body: requestBytes.buffer,
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    console.error('Unlimited-OCR gateway request failed:', error)
    throw new DocumentProcessingError('Scanned PDF OCR is temporarily unavailable.', 502)
  }

  if (!response.ok) {
    console.error('Unlimited-OCR gateway returned status:', response.status)
    throw new DocumentProcessingError(
      response.status === 413
        ? 'A scanned page exceeds the OCR processing limits.'
        : 'Scanned PDF OCR is temporarily unavailable.',
      response.status === 413 ? 422 : 502,
    )
  }

  let result: { pages?: unknown }
  try {
    result = await response.json()
  } catch {
    throw new DocumentProcessingError('Unlimited-OCR gateway returned an invalid response.', 502)
  }
  if (!Array.isArray(result.pages)) {
    throw new DocumentProcessingError('Unlimited-OCR gateway returned an invalid response.', 502)
  }

  const recognizedPages = new Map<number, string>()
  for (const page of result.pages) {
    if (
      !page ||
      typeof page !== 'object' ||
      !('page_number' in page) ||
      !('text' in page) ||
      typeof page.page_number !== 'number' ||
      !Number.isInteger(page.page_number) ||
      !pageNumbers.includes(page.page_number) ||
      typeof page.text !== 'string' ||
      recognizedPages.has(page.page_number)
    ) {
      throw new DocumentProcessingError('Unlimited-OCR gateway returned invalid page data.', 502)
    }
    recognizedPages.set(page.page_number, page.text)
  }
  if (recognizedPages.size !== pageNumbers.length) {
    throw new DocumentProcessingError('Unlimited-OCR gateway returned an incomplete response.', 502)
  }

  const pages = extracted.pages.map((page) => ({
    ...page,
    text: page.page_number !== null && recognizedPages.has(page.page_number)
      ? recognizedPages.get(page.page_number) ?? page.text
      : page.text,
  }))
  const characterCount = pages.reduce((sum, page) => sum + page.text.length, 0)
  if (characterCount > MAX_EXTRACTED_CHARACTERS) {
    throw new DocumentProcessingError('This PDF contains too much text to process safely.')
  }
  return { ...extracted, pages, character_count: characterCount }
}

function extensionForMime(mimeType: string): string | null {
  if (mimeType === 'application/pdf') return 'pdf'
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx'
  if (mimeType === 'image/png') return 'png'
  if (mimeType === 'image/jpeg') return 'jpg'
  if (mimeType === 'text/plain') return 'txt'
  return null
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  const prefix = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 1024)))
  return prefix.includes('%PDF-')
}

function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 &&
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
}

function hasPngSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
}

function getImageDimensions(bytes: Uint8Array, mimeType: 'image/png' | 'image/jpeg'): { width: number; height: number } | null {
  if (mimeType === 'image/png' && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
  }
  if (mimeType === 'image/jpeg') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1
        continue
      }
      const marker = bytes[offset + 1]
      if (marker === 0xc0 || marker === 0xc2) {
        return { height: view.getUint16(offset + 5, false), width: view.getUint16(offset + 7, false) }
      }
      const len = view.getUint16(offset + 2, false)
      if (len < 2) break
      offset += 2 + len
    }
  }
  return null
}

function hasJpegSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice())
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function jsonResponse(
  body: unknown,
  status = 200,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, 'Content-Type': 'application/json' },
  })
}
