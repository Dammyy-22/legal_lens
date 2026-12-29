// Optional PII-scrubbed Sentry HTTP Envelope reporter for Next.js client/server.
// Activates ONLY when NEXT_PUBLIC_SENTRY_DSN (or SENTRY_DSN) is configured.
// Strictly strips emails, Nigerian NIN/BVN, phone numbers, card numbers, and tokens.

const SCRUB_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]'],
  [/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]'],
  [/(?:\+?234|0)[789]\d{9}\b/g, '[PHONE]'],
  [/\b(?:nin|bvn)\s*[:=#]?\s*\d{11}\b/gi, '[ID_REDACTED]'],
  [/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g, '[CARD_REDACTED]'],
  [/(sk_live_|sk_test_|sb_secret_|eyJ)[A-Za-z0-9._-]{8,}/g, '[SECRET_REDACTED]'],
]

export function scrubMonitoringText(input: unknown, maxLen = 400): string {
  let text = typeof input === 'string' ? input : (input instanceof Error ? input.message : String(input ?? ''))
  for (const [pattern, replacement] of SCRUB_PATTERNS) {
    text = text.replace(pattern, replacement)
  }
  return text.slice(0, maxLen)
}

function parseSentryDsn(dsn: string): { endpoint: string; publicKey: string } | null {
  try {
    const parsed = new URL(dsn.trim())
    const publicKey = parsed.username
    const projectId = parsed.pathname.replace(/^\/+/, '').split('/')[0]
    if (!publicKey || !projectId || !parsed.host) return null
    return {
      endpoint: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
      publicKey,
    }
  } catch {
    return null
  }
}

export async function reportClientError(
  error: unknown,
  context: { source?: string; digest?: string } = {},
): Promise<boolean> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim()
  if (!dsn) return false
  const parsed = parseSentryDsn(dsn)
  if (!parsed) return false

  const eventId = (typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}${Math.random().toString(16).slice(2)}`
  ).replace(/-/g, '')

  const errObj = error instanceof Error ? error : new Error(scrubMonitoringText(error))
  const header = JSON.stringify({ event_id: eventId, dsn })
  const itemHeader = JSON.stringify({ type: 'event', content_type: 'application/json' })
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'javascript',
    environment: process.env.NEXT_PUBLIC_APP_ENV || process.env.NODE_ENV || 'production',
    level: 'error',
    tags: {
      app: 'legalens-web',
      source: scrubMonitoringText(context.source || 'client_error', 64),
      ...(context.digest ? { digest: scrubMonitoringText(context.digest, 64) } : {}),
    },
    exception: {
      values: [
        {
          type: scrubMonitoringText(errObj.name || 'Error', 64),
          value: scrubMonitoringText(errObj.message, 300),
        },
      ],
    },
  })

  try {
    await fetch(`${parsed.endpoint}?sentry_key=${encodeURIComponent(parsed.publicKey)}&sentry_version=7`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body: `${header}\n${itemHeader}\n${payload}`,
      keepalive: true,
    })
    return true
  } catch {
    return false
  }
}
