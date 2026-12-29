// Optional PII-scrubbed Sentry HTTP Envelope reporter for Supabase Edge Functions.
// Activates ONLY when SENTRY_DSN is set. Never forwards documents, prompts, tokens, or PII.

const SCRUB_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]'],
  [/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]'],
  [/(?:\+?234|0)[789]\d{9}\b/g, '[PHONE]'],
  [/\b(?:nin|bvn)\s*[:=#]?\s*\d{11}\b/gi, '[ID_REDACTED]'],
  [/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g, '[CARD_REDACTED]'],
  [/(sk_live_|sk_test_|sb_secret_|eyJ)[A-Za-z0-9._-]{8,}/g, '[SECRET_REDACTED]'],
]

export function scrubEdgeErrorText(input: unknown, maxLen = 300): string {
  let text = typeof input === 'string' ? input : (input instanceof Error ? input.message : String(input ?? ''))
  for (const [pattern, replacement] of SCRUB_PATTERNS) {
    text = text.replace(pattern, replacement)
  }
  return text.slice(0, maxLen)
}

export async function reportEdgeError(
  fnName: string,
  error: unknown,
  extraTags: Record<string, string> = {},
): Promise<boolean> {
  const dsn = Deno.env.get('SENTRY_DSN')?.trim()
  if (!dsn) return false
  try {
    const parsed = new URL(dsn)
    const publicKey = parsed.username
    const projectId = parsed.pathname.replace(/^\/+/, '').split('/')[0]
    if (!publicKey || !projectId || !parsed.host) return false

    const eventId = crypto.randomUUID().replace(/-/g, '')
    const errObj = error instanceof Error ? error : new Error(scrubEdgeErrorText(error))
    const header = JSON.stringify({ event_id: eventId, dsn })
    const itemHeader = JSON.stringify({ type: 'event', content_type: 'application/json' })
    const payload = JSON.stringify({
      event_id: eventId,
      timestamp: Math.floor(Date.now() / 1000),
      platform: 'node',
      environment: Deno.env.get('SENTRY_ENVIRONMENT')?.trim() || 'production',
      level: 'error',
      tags: { fn: fnName, ...extraTags },
      exception: {
        values: [
          {
            type: scrubEdgeErrorText(errObj.name || 'Error', 64),
            value: scrubEdgeErrorText(errObj.message, 300),
          },
        ],
      },
    })
    await fetch(`${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body: `${header}\n${itemHeader}\n${payload}`,
      signal: AbortSignal.timeout(4_000),
    })
    return true
  } catch {
    return false
  }
}
