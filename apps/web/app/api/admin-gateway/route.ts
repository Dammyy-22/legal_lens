import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  ADMIN_GATEWAY_COOKIE,
  signAdminGatewayCookie,
  verifyAdminGatewayCookie,
} from '@/lib/admin-gateway-cookie'

// First-party BFF proxy for the LegaLens Super Admin Secure Access Gateway.
// Manages the HttpOnly, SameSite=Lax, Secure (production) `ll_admin_gw` session cookie.
// Also provides a server-signed local puzzle fallback ONLY for Stage 1 when the hosted
// `admin-gateway` Edge Function has not yet been deployed (never bypasses Stage 2-4 auth).

const LOCAL_CHALLENGES = new Map<string, { answerHash: string; attempts: number; maxAttempts: number; expiresAt: number; consumed: boolean }>()

function getLocalSecret(): string {
  return process.env.ADMIN_GATEWAY_SECRET?.trim() || `local-puzzle:${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.slice(-16) ?? 'dev'}`
}

function hmacPuzzle(id: string, answer: string): string {
  return createHmac('sha256', getLocalSecret()).update(`${id}:${answer.trim().toLowerCase().replace(/\s+/g, '')}`).digest('hex')
}

function createLocalChallenge(preferredKind?: string) {
  const kinds = ['math', 'sequence', 'logic'] as const
  const kind = (preferredKind && kinds.includes(preferredKind as typeof kinds[number]))
    ? (preferredKind as typeof kinds[number])
    : kinds[randomBytes(1)[0] % kinds.length]
  const id = randomBytes(16).toString('hex')
  const expiresAt = Date.now() + 3 * 60_000

  let prompt = ''
  let hint = ''
  let options: string[] | null = null
  let answer = ''

  if (kind === 'math') {
    const a = 11 + (randomBytes(1)[0] % 19)
    const b = 4 + (randomBytes(1)[0] % 12)
    const c = 2 + (randomBytes(1)[0] % 8)
    prompt = `Calculate: (${a} + ${b}) − ${c}`
    hint = 'Enter the single whole number result.'
    answer = String(a + b - c)
  } else if (kind === 'sequence') {
    const start = 3 + (randomBytes(1)[0] % 15)
    const step = 3 + (randomBytes(1)[0] % 7)
    prompt = `What number comes next in this sequence: ${start}, ${start + step}, ${start + step * 2}, ${start + step * 3}, ?`
    hint = 'Add the constant difference between consecutive numbers.'
    answer = String(start + step * 4)
  } else {
    const even = (6 + (randomBytes(1)[0] % 40)) * 2
    const odds = new Set<number>()
    while (odds.size < 3) odds.add((6 + (randomBytes(1)[0] % 40)) * 2 + 1)
    const mixed = [even, ...odds].sort(() => (randomBytes(1)[0] % 2) - 0.5)
    prompt = 'Select the ONLY even number from the choices below:'
    hint = 'An even number is divisible by 2 with no remainder.'
    options = mixed.map(String)
    answer = String(even)
  }

  LOCAL_CHALLENGES.set(id, {
    answerHash: hmacPuzzle(id, answer),
    attempts: 0,
    maxAttempts: 5,
    expiresAt,
    consumed: false,
  })
  return { challenge_id: id, kind, prompt, hint, options, expires_at: new Date(expiresAt).toISOString() }
}

function verifyLocalChallenge(challengeId: string, answer: string) {
  const row = LOCAL_CHALLENGES.get(challengeId)
  if (!row || row.consumed) return { ok: false, status: 400, error: 'Challenge is invalid or already used. Request a new challenge.' }
  if (Date.now() > row.expiresAt) return { ok: false, status: 400, error: 'Challenge expired. Request a new challenge.' }
  if (row.attempts >= row.maxAttempts) return { ok: false, status: 429, error: 'Maximum attempts reached for this challenge.' }
  const expected = Buffer.from(row.answerHash, 'hex')
  const actual = Buffer.from(hmacPuzzle(challengeId, answer), 'hex')
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    row.attempts += 1
    return { ok: false, status: 400, error: 'Incorrect response. Please try again.', attempts_remaining: Math.max(0, row.maxAttempts - row.attempts) }
  }
  row.consumed = true
  const payload = Buffer.from(JSON.stringify({ stage: 'puzzle', cid: challengeId, iat: Date.now(), exp: Date.now() + 10 * 60_000 })).toString('base64url')
  const sig = createHmac('sha256', getLocalSecret()).update(payload).digest('hex')
  return { ok: true, puzzle_token: `${payload}.${sig}` }
}

function isAllowedSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin')?.trim()
  if (!origin) return true

  let parsedOrigin: string
  try {
    parsedOrigin = new URL(origin).origin
  } catch {
    return false
  }

  const allowed = new Set<string>([request.nextUrl.origin])
  const proto =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    request.nextUrl.protocol.replace(/:$/, '')
  const host = request.headers.get('host')?.trim()
  if (host) allowed.add(`${proto}://${host}`)

  const fwdHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  if (fwdHost) allowed.add(`${proto}://${fwdHost}`)

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (siteUrl) {
    try {
      allowed.add(new URL(siteUrl).origin)
    } catch {
      // Ignore malformed NEXT_PUBLIC_SITE_URL
    }
  }

  return allowed.has(parsedOrigin)
}

export async function POST(request: NextRequest) {
  if (!isAllowedSameOrigin(request)) {
    return NextResponse.json(
      { error: 'Cross-origin request rejected' },
      { status: 403, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    )
  }

  let body: { action?: string; params?: Record<string, unknown> }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const action = typeof body.action === 'string' ? body.action.trim() : ''
  const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {}

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '')
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  // Handle cookie logout/revocation locally and upstream.
  if (action === 'session.revoke') {
    const existing = await verifyAdminGatewayCookie(request.cookies.get(ADMIN_GATEWAY_COOKIE)?.value)
    if (existing && supabaseUrl && supabaseAnonKey) {
      try {
        const supabase = await createClient()
        const { data: { session } } = await supabase.auth.getSession()
        if (session?.access_token) {
          await fetch(`${supabaseUrl}/functions/v1/admin-gateway`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.access_token}`,
              apikey: supabaseAnonKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ action: 'session.revoke', params: { session_token: existing.token } }),
            signal: AbortSignal.timeout(5_000),
          }).catch(() => {})
        }
      } catch {
        // Always clear cookie even if upstream is unavailable.
      }
    }
    const res = NextResponse.json({ revoked: true }, { status: 200 })
    res.cookies.set(ADMIN_GATEWAY_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    })
    return res
  }

  if (!supabaseUrl || !supabaseAnonKey) {
    if (action === 'puzzle.create') {
      return NextResponse.json(createLocalChallenge(typeof params.kind === 'string' ? params.kind : undefined))
    }
    if (action === 'puzzle.verify') {
      const check = verifyLocalChallenge(String(params.challenge_id ?? ''), String(params.answer ?? ''))
      if (!check.ok) return NextResponse.json({ error: check.error, attempts_remaining: check.attempts_remaining }, { status: check.status })
      return NextResponse.json({ verified: true, puzzle_token: check.puzzle_token })
    }
    return NextResponse.json({ error: 'Server configuration missing' }, { status: 503 })
  }

  // Resolve Bearer token from current SSR session cookie for post-puzzle actions.
  let bearerToken: string | null = null
  let userId: string | null = null
  if (action !== 'puzzle.create' && action !== 'puzzle.verify') {
    const authHeader = request.headers.get('authorization')?.trim()
    if (authHeader && /^Bearer\s+\S+$/i.test(authHeader)) {
      bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim()
    }
    try {
      const supabase = await createClient()
      const { data: { session } } = await supabase.auth.getSession()
      if (!bearerToken) bearerToken = session?.access_token ?? null
      userId = session?.user?.id ?? null
    } catch {
      // handled below
    }
    if (!bearerToken) {
      return NextResponse.json({ error: 'Authentication session required.' }, { status: 401 })
    }
  }

  try {
    const headers: Record<string, string> = {
      apikey: supabaseAnonKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`

    const upstream = await fetch(`${supabaseUrl}/functions/v1/admin-gateway`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, params }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })

    // Only fallback to local signed puzzle when Edge Function is not deployed yet (404).
    if (upstream.status === 404 && action === 'puzzle.create') {
      return NextResponse.json(createLocalChallenge(typeof params.kind === 'string' ? params.kind : undefined))
    }
    if (upstream.status === 404 && action === 'puzzle.verify') {
      const check = verifyLocalChallenge(String(params.challenge_id ?? ''), String(params.answer ?? ''))
      if (!check.ok) return NextResponse.json({ error: check.error, attempts_remaining: check.attempts_remaining }, { status: check.status })
      return NextResponse.json({ verified: true, puzzle_token: check.puzzle_token })
    }

    const data = await upstream.json().catch(() => {
      console.error('[admin-gateway] non-JSON upstream response', { action, status: upstream.status })
      return { error: 'Invalid gateway response' }
    })

    if (upstream.ok && action === 'session.finalize' && data.session_token && data.session_id) {
      const uid = userId ?? ''
      const expMs = Date.parse(String(data.expires_at ?? '')) || (Date.now() + 2 * 3_600_000)
      const cookieValue = await signAdminGatewayCookie({
        sid: String(data.session_id),
        token: String(data.session_token),
        uid,
        mfa: (data.mfa_method ?? 'totp') as 'totp' | 'email_otp' | 'recovery_code',
        exp: expMs,
      })
      const safeResponse = {
        session_id: data.session_id,
        mfa_method: data.mfa_method,
        expires_at: data.expires_at,
        needs_mfa_reenroll: Boolean(data.needs_mfa_reenroll),
      }
      const res = NextResponse.json(safeResponse, { status: 200 })
      res.cookies.set(ADMIN_GATEWAY_COOKIE, cookieValue, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: Math.max(60, Math.floor((expMs - Date.now()) / 1000)),
      })
      return res
    }

    return NextResponse.json(data, { status: upstream.status })
  } catch {
    if (action === 'puzzle.create') {
      return NextResponse.json(createLocalChallenge(typeof params.kind === 'string' ? params.kind : undefined))
    }
    if (action === 'puzzle.verify') {
      const check = verifyLocalChallenge(String(params.challenge_id ?? ''), String(params.answer ?? ''))
      if (!check.ok) return NextResponse.json({ error: check.error, attempts_remaining: check.attempts_remaining }, { status: check.status })
      return NextResponse.json({ verified: true, puzzle_token: check.puzzle_token })
    }
    return NextResponse.json({ error: 'Unable to reach admin security gateway.' }, { status: 502 })
  }
}
