// Pure-JS AI provider governance policy, routing defaults, and usage helpers.
// Kept free of Deno APIs so `node --test` can verify routing and privacy invariants.

export const DATA_CLASSES = Object.freeze({
  A_PUBLIC: 'class_a_public',
  B_PRIVATE_DOC: 'class_b_private_doc',
  C_USER_PII: 'class_c_user_pii',
  D_SECRET: 'class_d_secret',
})

export const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-4.1-mini'
export const DEFAULT_OPENROUTER_FAST_MODEL = 'openai/gpt-4.1-nano'
export const DEFAULT_OPENROUTER_VISION_MODEL = DEFAULT_OPENROUTER_MODEL
export const DEFAULT_OPENROUTER_FALLBACK_MODEL = 'anthropic/claude-haiku-4.5'
export const DEFAULT_OPENROUTER_SECONDARY_FALLBACK_MODEL = 'google/gemini-2.5-flash'
export const DEFAULT_EMBEDDING_MODEL = 'openai/text-embedding-3-small'

export const DEFAULT_GROQ_GUARD_MODEL = 'meta-llama/llama-prompt-guard-2-86m'
export const DEFAULT_GROQ_FAST_MODEL = 'openai/gpt-oss-20b'
export const DEFAULT_GROQ_CLASS_A_FALLBACK = 'openai/gpt-oss-120b'
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'

export function canUseGroq(dataClass, groqZdrConfirmed = false) {
  if (dataClass === DATA_CLASSES.D_SECRET) return false
  if (dataClass === DATA_CLASSES.A_PUBLIC) return true
  if (dataClass === DATA_CLASSES.B_PRIVATE_DOC || dataClass === DATA_CLASSES.C_USER_PII) {
    return Boolean(groqZdrConfirmed)
  }
  return false
}

export function canUseGemini(dataClass, geminiZdrConfirmed = false) {
  if (dataClass === DATA_CLASSES.D_SECRET) return false
  if (dataClass === DATA_CLASSES.A_PUBLIC) return true
  if (dataClass === DATA_CLASSES.B_PRIVATE_DOC || dataClass === DATA_CLASSES.C_USER_PII) {
    return Boolean(geminiZdrConfirmed)
  }
  return false
}

export function isRetryableProviderStatus(status) {
  return typeof status === 'number' && (status === 408 || status === 429 || status >= 500)
}

export function isFallbackEligibleStatus(status) {
  return isRetryableProviderStatus(status) || status === 404
}

function normalizeNonNegativeInt(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return Math.floor(value)
}

export function extractUsage(payload) {
  const usage = payload && typeof payload === 'object' && 'usage' in payload
    ? payload.usage
    : null
  if (!usage || typeof usage !== 'object') {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  }

  const promptTokens = normalizeNonNegativeInt(usage.prompt_tokens) ?? 0
  const completionTokens = normalizeNonNegativeInt(usage.completion_tokens) ?? 0
  const parsedTotal = normalizeNonNegativeInt(usage.total_tokens)
  const totalTokens = parsedTotal !== null
    ? parsedTotal
    : promptTokens + completionTokens

  return { promptTokens, completionTokens, totalTokens }
}

export function sliceForPromptGuard(text, maxChars = 1400, maxSlices = 6) {
  if (typeof text !== 'string') return []
  const trimmed = text.trim()
  if (!trimmed || maxChars < 1 || maxSlices < 1) return []

  const slices = []
  for (let i = 0; i < trimmed.length && slices.length < maxSlices; i += maxChars) {
    const chunk = trimmed.slice(i, i + maxChars).trim()
    if (chunk) slices.push(chunk)
  }
  return slices
}

export function classifyPromptGuardOutput(content) {
  const raw = typeof content === 'string' ? content.trim() : ''
  const upper = raw.toUpperCase()
  if (/\b(INJECTION|JAILBREAK|MALICIOUS)\b/.test(upper)) {
    return { blocked: true, label: raw || 'INJECTION' }
  }
  if (/\b(BENIGN|SAFE)\b/.test(upper)) {
    return { blocked: false, label: raw || 'BENIGN' }
  }
  return { blocked: false, label: raw || 'UNKNOWN' }
}

export function buildGroqChatBody(model, request) {
  return {
    model,
    messages: request.messages,
    max_tokens: request.maxTokens,
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
  }
}

const MODEL_PRICING_PER_MILLION = Object.freeze({
  'openai/gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'openai/gpt-4.1': { input: 2.0, output: 8.0 },
  'openai/gpt-4.1-nano': { input: 0.1, output: 0.4 },
  'openai/gpt-4o-mini': { input: 0.15, output: 0.6 },
  'anthropic/claude-haiku-4.5': { input: 1.0, output: 5.0 },
  'anthropic/claude-4.6-sonnet': { input: 3.0, output: 15.0 },
  'anthropic/claude-4.5-sonnet': { input: 3.0, output: 15.0 },
  'google/gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'google/gemini-2.5-pro-preview-06-05': { input: 1.25, output: 10.0 },
  'openai/text-embedding-3-small': { input: 0.02, output: 0 },
  'text-embedding-3-small': { input: 0.02, output: 0 },
  'openai/gpt-oss-20b': { input: 0.05, output: 0.2 },
  'openai/gpt-oss-120b': { input: 0.15, output: 0.6 },
  'meta-llama/llama-prompt-guard-2-86m': { input: 0.02, output: 0 },
  'meta-llama/llama-prompt-guard-2-22m': { input: 0.01, output: 0 },
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gemini-2.5-pro': { input: 1.25, output: 10.0 },
})

export function escapePromptXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const PII_PATTERNS = [
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
  /(?:\+?234|0)[789]\d{9}\b/,
  /\+\d{1,3}[\s-]?\d{6,14}\b/,
  /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/,
  /\bmy\s+(?:name|full\s+name|address|home\s+address|nin|bvn|passport|bank\s+account|account\s+number|phone\s+number)\s+(?:is|:)/i,
  /\b(?:nin|bvn|account\s+number|acct\s+no|nuban)\s*(?:is|:|#)?\s*\d{8,14}\b/i,
  /\b\d{10}\b(?=.*\b(?:account|acct|nuban|gtb|gtbank|zenith|access|uba|opay|kuda|moniepoint|bank)\b)/i,
  /\b(?:account|acct|nuban|gtb|gtbank|zenith|access|uba|opay|kuda|moniepoint|bank)\b.*\b\d{10}\b/i,
  /\b\d{11}\b/,
]

export function classifyQuestionDataClass(text) {
  const value = typeof text === 'string' ? text.trim() : ''
  if (!value) return DATA_CLASSES.A_PUBLIC
  if (PII_PATTERNS.some((pattern) => pattern.test(value))) {
    return DATA_CLASSES.C_USER_PII
  }
  return DATA_CLASSES.A_PUBLIC
}

export function isComplexLegalQuestion(question) {
  const value = typeof question === 'string' ? question.trim() : ''
  if (!value) return false
  if (value.length > 350) return true
  const complexSignal =
    /\b(compare|comparison|conflict\s+between|reconcile|scenario|what\s+if|suppose|hypothetical|liable|liability\s+under|breach\s+of\s+contract|multiple|both\s+the)\b/i
  const statuteMentions = value.match(/\b(?:sections?|sec\.?|s\.|chapter|act|law)\s+[a-z0-9]+/gi) ?? []
  return complexSignal.test(value) || statuteMentions.length >= 2
}

export function resolveModelRoute(task, dataClass, env = {}) {
  if (dataClass === DATA_CLASSES.D_SECRET) {
    return {
      provider: null,
      model: null,
      fallbackModel: null,
      emergencyGroqModel: null,
    }
  }

  const groqZdrConfirmed = String(env?.GROQ_ZDR_CONFIRMED ?? '').trim().toLowerCase() === 'true'
  const groqAllowed = canUseGroq(dataClass, groqZdrConfirmed)
  const primaryOr = env?.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL
  const fastOr = env?.OPENROUTER_FAST_MODEL?.trim() || DEFAULT_OPENROUTER_FAST_MODEL
  const visionOr = env?.OPENROUTER_VISION_MODEL?.trim() || primaryOr
  const fallbackOr = env?.OPENROUTER_FALLBACK_MODEL?.trim() || DEFAULT_OPENROUTER_FALLBACK_MODEL

  switch (task) {
    case 'prompt_guard':
      return {
        provider: 'openrouter',
        model: env?.OPENROUTER_GUARD_MODEL?.trim() || fastOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: groqAllowed ? (env?.GROQ_GUARD_MODEL?.trim() || DEFAULT_GROQ_GUARD_MODEL) : null,
      }
    case 'query_rewrite':
      return {
        provider: 'openrouter',
        model: fastOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: groqAllowed ? (env?.GROQ_FAST_MODEL?.trim() || DEFAULT_GROQ_FAST_MODEL) : null,
      }
    case 'conversation_title':
      return {
        provider: 'openrouter',
        model: fastOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: groqAllowed ? (env?.GROQ_FAST_MODEL?.trim() || DEFAULT_GROQ_FAST_MODEL) : null,
      }
    case 'vision_ocr':
      return {
        provider: 'openrouter',
        model: visionOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: null,
      }
    case 'legal_qa_complex':
      return {
        provider: 'openrouter',
        model: env?.OPENROUTER_COMPLEX_MODEL?.trim() || primaryOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: groqAllowed
          ? (env?.GROQ_CLASS_A_FALLBACK_MODEL?.trim() || DEFAULT_GROQ_CLASS_A_FALLBACK)
          : null,
      }
    case 'legal_qa_standard':
      return {
        provider: 'openrouter',
        model: primaryOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: groqAllowed
          ? (env?.GROQ_CLASS_A_FALLBACK_MODEL?.trim() || DEFAULT_GROQ_CLASS_A_FALLBACK)
          : null,
      }
    case 'private_doc_qa':
      return {
        provider: 'openrouter',
        model: primaryOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: null,
      }
    case 'drafting':
      return {
        provider: 'openrouter',
        model: env?.OPENROUTER_DRAFT_MODEL?.trim() || primaryOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: null,
      }
    default:
      return {
        provider: 'openrouter',
        model: primaryOr,
        fallbackModel: fallbackOr,
        emergencyGroqModel: null,
      }
  }
}

export function estimateAiCostUsd(model, usage = {}) {
  const rate = typeof model === 'string' ? MODEL_PRICING_PER_MILLION[model.trim()] : undefined
  if (!rate) return 0
  const promptTokens = normalizeNonNegativeInt(usage?.promptTokens) ?? 0
  const completionTokens = normalizeNonNegativeInt(usage?.completionTokens) ?? 0
  const cost = (promptTokens / 1_000_000) * rate.input + (completionTokens / 1_000_000) * rate.output
  if (!Number.isFinite(cost) || cost < 0) return 0
  return Math.round(cost * 1_000_000) / 1_000_000
}
