import { Buffer } from 'node:buffer'
import {
  buildChatBody,
  buildEmbeddingBody,
  buildVisionOcrBody,
  describePolicyFailure,
} from './openrouter-policy.mjs'
import {
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_OPENROUTER_FALLBACK_MODEL,
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_SECONDARY_FALLBACK_MODEL,
  extractUsage,
  isFallbackEligibleStatus,
  isRetryableProviderStatus,
} from './ai/policy.mjs'
import {
  redactMessagesPii,
  redactTextPii,
  restorePiiText,
} from './ai/pii-redaction.mjs'

export type OpenRouterMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type OpenRouterRequest = {
  messages: OpenRouterMessage[]
  maxTokens: number
  temperature?: number
  model?: string
  fallbackModel?: string
}

export type OpenRouterUsage = {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export type OpenRouterChatResult = {
  content: string
  model: string
  provider: 'openrouter'
  usage: OpenRouterUsage
  fallbackUsed: boolean
  latencyMs: number
  piiRedactedCount?: number
}

export type OpenRouterEmbeddingResult = {
  vectors: number[][]
  model: string
  provider: 'openrouter'
  usage: OpenRouterUsage
  latencyMs: number
}

export type OpenRouterVisionResult = {
  text: string
  model: string
  provider: 'openrouter'
  usage: OpenRouterUsage
  fallbackUsed: boolean
  latencyMs: number
}

export class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'OpenRouterError'
  }
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const OPENROUTER_TIMEOUT_MS = 25_000

function isTimeoutOrAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

async function fetchWithTransientRetry(
  url: string,
  init: Omit<RequestInit, 'signal'>,
): Promise<Response> {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
    })
    if (!response.ok && isRetryableProviderStatus(response.status)) {
      await new Promise((resolve) => setTimeout(resolve, 350))
      return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS) })
    }
    return response
  } catch (error) {
    if (isTimeoutOrAbortError(error)) {
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS) })
  }
}

function buildCandidateModels(
  primaryModel: string,
  configuredFallback?: string,
): string[] {
  const candidates = [
    primaryModel,
    configuredFallback?.trim(),
    DEFAULT_OPENROUTER_FALLBACK_MODEL,
    DEFAULT_OPENROUTER_SECONDARY_FALLBACK_MODEL,
  ]
  const unique: string[] = []
  for (const candidate of candidates) {
    if (candidate && !unique.includes(candidate)) {
      unique.push(candidate)
    }
    if (unique.length >= 3) break
  }
  return unique
}

async function readOpenRouterErrorDetail(response: Response): Promise<string> {
  try {
    const raw = await response.text()
    if (!raw) return ''
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: unknown } }
      const msg = parsed?.error?.message
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim().slice(0, 240)
      }
    } catch {
      // Fall back to bounded plain text if body is non-JSON.
    }
    return raw.trim().slice(0, 240)
  } catch {
    return ''
  }
}

async function callChatModel(
  apiKey: string,
  model: string,
  request: OpenRouterRequest,
): Promise<{ content: string; usage: OpenRouterUsage }> {
  const response = await fetchWithTransientRetry(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-OpenRouter-Title': 'LegalLens',
    },
    body: JSON.stringify(buildChatBody(model, request)),
  })

  if (!response.ok) {
    const detail = await readOpenRouterErrorDetail(response)
    const policyHint = describePolicyFailure(response.status, model)
    // Avoid logging raw upstream error body that could echo user prompt text (LL-LOW-07).
    if (policyHint) console.error(policyHint, `(status=${response.status}, model=${model})`)
    else console.error(`OpenRouter error (status=${response.status}, model=${model}, detailLen=${detail?.length ?? 0})`)
    throw new OpenRouterError(
      `OpenRouter returned HTTP ${response.status}`,
      response.status,
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new OpenRouterError('OpenRouter returned invalid JSON', response.status)
  }

  if (!payload || typeof payload !== 'object') {
    throw new OpenRouterError('OpenRouter returned an invalid response', response.status)
  }

  const choices = 'choices' in payload ? payload.choices : undefined
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new OpenRouterError('OpenRouter returned no completion choices', response.status)
  }

  const message = choices[0]?.message
  const content = message && typeof message === 'object' && 'content' in message
    ? message.content
    : undefined
  if (typeof content !== 'string' || !content.trim()) {
    throw new OpenRouterError('OpenRouter returned an empty completion', response.status)
  }

  return {
    content: content.trim(),
    usage: extractUsage(payload),
  }
}

export async function generateWithOpenRouterResult(
  apiKey: string,
  request: OpenRouterRequest,
): Promise<OpenRouterChatResult> {
  const primaryModel = request.model?.trim() || Deno.env.get('OPENROUTER_MODEL')?.trim() || DEFAULT_OPENROUTER_MODEL
  const configuredFallback = request.fallbackModel?.trim() || Deno.env.get('OPENROUTER_FALLBACK_MODEL')?.trim()
  const candidates = buildCandidateModels(primaryModel, configuredFallback)
  const startedAt = Date.now()
  const redacted = redactMessagesPii(request.messages)
  const sanitizedRequest: OpenRouterRequest = {
    ...request,
    messages: redacted.messages,
  }

  let lastError: unknown
  for (let idx = 0; idx < candidates.length; idx += 1) {
    const candidate = candidates[idx]
    try {
      const result = await callChatModel(apiKey, candidate, sanitizedRequest)
      return {
        content: restorePiiText(result.content, redacted.replacements),
        model: candidate,
        provider: 'openrouter',
        usage: result.usage,
        fallbackUsed: idx > 0,
        latencyMs: Date.now() - startedAt,
        piiRedactedCount: redacted.count,
      }
    } catch (error) {
      lastError = error
      if (error instanceof OpenRouterError && !isFallbackEligibleStatus(error.status)) {
        throw error
      }
      if (idx + 1 < candidates.length) {
        console.warn(`OpenRouter model "${candidate}" failed; trying ZDR fallback "${candidates[idx + 1]}".`)
      }
    }
  }
  throw lastError
}

export async function generateWithOpenRouter(
  apiKey: string,
  request: OpenRouterRequest,
): Promise<string> {
  const result = await generateWithOpenRouterResult(apiKey, request)
  return result.content
}

export async function embedWithOpenRouterResult(
  apiKey: string,
  input: string | string[],
): Promise<OpenRouterEmbeddingResult> {
  const model = Deno.env.get('OPENROUTER_EMBEDDING_MODEL')?.trim()
    || DEFAULT_EMBEDDING_MODEL
  const sanitizedInput = Array.isArray(input)
    ? input.map((entry) => redactTextPii(entry).text)
    : redactTextPii(input).text
  const startedAt = Date.now()
  const response = await fetchWithTransientRetry('https://openrouter.ai/api/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-OpenRouter-Title': 'LegalLens',
    },
    body: JSON.stringify(buildEmbeddingBody(model, sanitizedInput)),
  })

  if (!response.ok) {
    const policyHint = describePolicyFailure(response.status, model)
    if (policyHint) console.error(policyHint)
    throw new OpenRouterError(`OpenRouter embeddings returned HTTP ${response.status}`, response.status)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new OpenRouterError('OpenRouter embeddings returned invalid JSON', response.status)
  }

  const data = payload && typeof payload === 'object' && 'data' in payload
    ? payload.data
    : undefined
  if (!Array.isArray(data) || data.length !== (Array.isArray(input) ? input.length : 1)) {
    throw new OpenRouterError('OpenRouter embeddings returned an unexpected result count', response.status)
  }

  const vectors = new Array<number[]>(data.length)
  for (let position = 0; position < data.length; position += 1) {
    const item = data[position]
    const embedding = item && typeof item === 'object' && 'embedding' in item
      ? item.embedding
      : undefined
    const index = item && typeof item === 'object' && 'index' in item
      ? item.index
      : position
    if (
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= data.length ||
      !Array.isArray(embedding) ||
      embedding.length !== 1536 ||
      !embedding.every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      throw new OpenRouterError('OpenRouter returned an embedding incompatible with the 1536-dimension index', response.status)
    }
    const vector = embedding.filter((value): value is number =>
      typeof value === 'number' && Number.isFinite(value)
    )
    if (vector.length !== embedding.length || vectors[index]) {
      throw new OpenRouterError('OpenRouter returned invalid embedding values', response.status)
    }
    vectors[index] = vector
  }

  return {
    vectors,
    model,
    provider: 'openrouter',
    usage: extractUsage(payload),
    latencyMs: Date.now() - startedAt,
  }
}

export async function embedWithOpenRouter(
  apiKey: string,
  input: string | string[],
): Promise<number[][]> {
  const result = await embedWithOpenRouterResult(apiKey, input)
  return result.vectors
}

const VISION_OCR_PROMPT =
  'Transcribe all readable text from this document image verbatim in reading order. Preserve headings, numbering, dates, and clauses. Output only the extracted text with no commentary or Markdown code fences.'

async function callVisionModel(
  apiKey: string,
  model: string,
  dataUrl: string,
): Promise<{ text: string; usage: OpenRouterUsage }> {
  const response = await fetchWithTransientRetry(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-OpenRouter-Title': 'LegalLens',
    },
    body: JSON.stringify(buildVisionOcrBody(model, dataUrl, VISION_OCR_PROMPT, 4096)),
  })

  if (!response.ok) {
    const detail = await readOpenRouterErrorDetail(response)
    const policyHint = describePolicyFailure(response.status, model)
    if (policyHint) console.error(policyHint, detail ? `Detail: ${detail}` : '')
    else if (detail) console.error(`OpenRouter vision error (${response.status}, ${model}): ${detail}`)
    throw new OpenRouterError(
      `OpenRouter vision returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      response.status,
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new OpenRouterError('OpenRouter vision returned invalid JSON', response.status)
  }

  const choices = payload && typeof payload === 'object' && 'choices' in payload ? payload.choices : undefined
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new OpenRouterError('OpenRouter vision returned no completion choices', response.status)
  }

  const message = choices[0]?.message
  const content = message && typeof message === 'object' && 'content' in message ? message.content : undefined
  if (typeof content !== 'string' || !content.trim()) {
    throw new OpenRouterError('OpenRouter vision returned an empty response', response.status)
  }

  return {
    text: content.trim(),
    usage: extractUsage(payload),
  }
}

export async function extractImageTextWithOpenRouter(
  apiKey: string,
  bytes: Uint8Array,
  mimeType: 'image/png' | 'image/jpeg',
  options: { model?: string; fallbackModel?: string } = {},
): Promise<OpenRouterVisionResult> {
  const primaryModel = options.model?.trim()
    || Deno.env.get('OPENROUTER_VISION_MODEL')?.trim()
    || Deno.env.get('OPENROUTER_MODEL')?.trim()
    || DEFAULT_OPENROUTER_MODEL
  const configuredFallback = options.fallbackModel?.trim() || Deno.env.get('OPENROUTER_FALLBACK_MODEL')?.trim()
  const candidates = buildCandidateModels(primaryModel, configuredFallback)
  const dataUrl = `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`
  const startedAt = Date.now()

  let lastError: unknown
  for (let idx = 0; idx < candidates.length; idx += 1) {
    const candidate = candidates[idx]
    try {
      const result = await callVisionModel(apiKey, candidate, dataUrl)
      return {
        text: result.text,
        model: candidate,
        provider: 'openrouter',
        usage: result.usage,
        fallbackUsed: idx > 0,
        latencyMs: Date.now() - startedAt,
      }
    } catch (error) {
      lastError = error
      if (error instanceof OpenRouterError && !isFallbackEligibleStatus(error.status)) {
        throw error
      }
      if (idx + 1 < candidates.length) {
        console.warn(`OpenRouter vision model "${candidate}" failed; trying ZDR fallback "${candidates[idx + 1]}".`)
      }
    }
  }
  throw lastError
}
