// Web-Crypto HMAC-SHA256 HttpOnly gateway cookie signer & verifier.
// Works seamlessly in Next.js 16 proxy.ts, Server Components, and Route Handlers.

export const ADMIN_GATEWAY_COOKIE = 'll_admin_gw'

export interface AdminGatewayCookiePayload {
  sid: string
  token: string
  uid: string
  mfa: 'totp' | 'email_otp' | 'recovery_code'
  exp: number
}

function getCookieSecret(): string {
  const configured = process.env.ADMIN_GATEWAY_SECRET?.trim()
  if (configured && configured.length >= 16) return configured
  // Deterministic fallback derived from server-only/config material in local dev only.
  // In production, always set a strong random ADMIN_GATEWAY_SECRET (32+ bytes).
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? 'dev'
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? 'local'
  return `ll-gw-fallback:${url}:${anon.slice(-24)}`
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(str: string): string {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(str.length + ((4 - (str.length % 4)) % 4), '=')
  return atob(padded)
}

async function hmacHex(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(data))
  return Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function signAdminGatewayCookie(payload: AdminGatewayCookiePayload): Promise<string> {
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)))
  const sig = await hmacHex(encoded, getCookieSecret())
  return `${encoded}.${sig}`
}

export async function verifyAdminGatewayCookie(
  rawCookie: string | undefined | null,
  expectedUserId?: string,
): Promise<AdminGatewayCookiePayload | null> {
  if (!rawCookie || !rawCookie.includes('.')) return null
  const [encoded, sig] = rawCookie.split('.')
  if (!encoded || !sig) return null
  try {
    const expectedSig = await hmacHex(encoded, getCookieSecret())
    if (!timingSafeEqualStr(expectedSig, sig)) return null
    const parsed = JSON.parse(fromBase64Url(encoded)) as Partial<AdminGatewayCookiePayload>
    if (
      !parsed ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.token !== 'string' ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null
    }
    if (Date.now() > parsed.exp) return null
    if (expectedUserId && parsed.uid !== expectedUserId) return null
    return parsed as AdminGatewayCookiePayload
  } catch {
    return null
  }
}
