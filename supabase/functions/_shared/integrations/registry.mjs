// Centralized integration registry describing all authorized external providers
// and safe non-secret configuration checks.

export const INTEGRATION_REGISTRY = Object.freeze({
  openrouter: {
    id: 'openrouter',
    providerName: 'OpenRouter',
    category: 'ai_gateway',
    servicePurpose: 'Core AI engine for legal Q&A, AI agents, drafting, query rewriting, auto-titling, vision OCR, and 1536-dim embeddings',
    requiredEnvVars: ['OPENROUTER_API_KEY'],
    optionalEnvVars: [
      'OPENROUTER_MODEL',
      'OPENROUTER_FALLBACK_MODEL',
      'OPENROUTER_FAST_MODEL',
      'OPENROUTER_COMPLEX_MODEL',
      'OPENROUTER_DRAFT_MODEL',
      'OPENROUTER_VISION_MODEL',
      'OPENROUTER_GUARD_MODEL',
      'OPENROUTER_EMBEDDING_MODEL',
    ],
    timeoutMs: 25_000,
    maxRetries: 1,
    zdrPolicy: 'Per-request { zdr: true, data_collection: "deny" } fail-closed',
    allowedDataClasses: ['class_a_public', 'class_b_private_doc', 'class_c_user_pii'],
  },
  groq: {
    id: 'groq',
    providerName: 'Groq',
    category: 'ai_inference',
    servicePurpose: 'Optional secondary/fallback inference for Class A queries when explicitly configured',
    requiredEnvVars: ['GROQ_API_KEY'],
    optionalEnvVars: ['GROQ_ZDR_CONFIRMED', 'GROQ_GUARD_MODEL', 'GROQ_FAST_MODEL', 'GROQ_CLASS_A_FALLBACK_MODEL'],
    timeoutMs: 20_000,
    maxRetries: 0,
    zdrPolicy: 'Requires GROQ_ZDR_CONFIRMED=true for Class B/C data; Class A allowed otherwise',
    allowedDataClasses: ['class_a_public', 'class_b_private_doc', 'class_c_user_pii'],
  },
  gemini: {
    id: 'gemini',
    providerName: 'Google Gemini API',
    category: 'ai_inference',
    servicePurpose: 'Optional long-context synthesis & fallback when explicitly configured with verified ZDR',
    requiredEnvVars: ['GEMINI_API_KEY'],
    optionalEnvVars: ['GEMINI_MODEL', 'GEMINI_ZDR_CONFIRMED'],
    timeoutMs: 25_000,
    maxRetries: 0,
    zdrPolicy: 'Requires GEMINI_ZDR_CONFIRMED=true for Class B/C data; Class A allowed when key set',
    allowedDataClasses: ['class_a_public', 'class_b_private_doc', 'class_c_user_pii'],
  },
  unlimited_ocr: {
    id: 'unlimited_ocr',
    providerName: 'LegaLens Unlimited-OCR Gateway',
    category: 'document_ocr',
    servicePurpose: 'Rasterized scanned PDF page and uploaded PNG/JPEG OCR extraction',
    requiredEnvVars: ['UNLIMITED_OCR_GATEWAY_URL', 'UNLIMITED_OCR_GATEWAY_KEY'],
    optionalEnvVars: [],
    timeoutMs: 300_000,
    maxRetries: 0,
    zdrPolicy: 'Self-hosted private gateway over HTTPS with shared bearer key',
    allowedDataClasses: ['class_a_public', 'class_b_private_doc'],
  },
  laws_africa: {
    id: 'laws_africa',
    providerName: 'Laws.Africa Content API v3',
    category: 'legal_legislation_api',
    servicePurpose: 'Authorized lookup of Nigerian legislation metadata and Akoma Ntoso works',
    requiredEnvVars: ['LAWS_AFRICA_API_TOKEN'],
    optionalEnvVars: ['LAWS_AFRICA_API_BASE_URL'],
    timeoutMs: 12_000,
    maxRetries: 1,
    zdrPolicy: 'Public legislation search queries only (Class A); zero user PII sent',
    allowedDataClasses: ['class_a_public'],
  },
  paystack: {
    id: 'paystack',
    providerName: 'Paystack Payments & Subscriptions',
    category: 'billing_payments',
    servicePurpose: 'Server-verified subscription checkout, HMAC-SHA512 webhooks, and audited refunds',
    requiredEnvVars: ['PAYSTACK_SECRET_KEY'],
    optionalEnvVars: ['PAYSTACK_HIGH_VALUE_REFUND_KOBO'],
    timeoutMs: 15_000,
    maxRetries: 0,
    zdrPolicy: 'No raw card PAN, CVV, PIN, or authorization tokens stored in LegaLens DB',
    allowedDataClasses: ['class_c_user_pii'],
  },
  sentry: {
    id: 'sentry',
    providerName: 'Sentry Error & Performance Monitoring',
    category: 'observability',
    servicePurpose: 'Optional PII-scrubbed error telemetry and uptime alerting',
    requiredEnvVars: ['SENTRY_DSN'],
    optionalEnvVars: ['SENTRY_ENVIRONMENT'],
    timeoutMs: 5_000,
    maxRetries: 0,
    zdrPolicy: 'Strict client/server scrubbing removes NIN, BVN, emails, phones, tokens, and document text',
    allowedDataClasses: ['class_a_public'],
  },
})

export function getIntegrationStatus(env = {}) {
  const safeEnv = env && typeof env === 'object' ? env : {}
  const statuses = {}

  for (const [key, spec] of Object.entries(INTEGRATION_REGISTRY)) {
    const configured = spec.requiredEnvVars.every((name) => {
      const val = safeEnv[name]
      return typeof val === 'string' && val.trim().length > 0
    })

    statuses[key] = {
      id: spec.id,
      providerName: spec.providerName,
      category: spec.category,
      servicePurpose: spec.servicePurpose,
      configured,
      zdrPolicy: spec.zdrPolicy,
    }
  }

  return statuses
}
