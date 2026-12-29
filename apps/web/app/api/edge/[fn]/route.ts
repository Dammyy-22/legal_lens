import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  ADMIN_GATEWAY_COOKIE,
  verifyAdminGatewayCookie,
} from '@/lib/admin-gateway-cookie'

const ALLOWED_FUNCTIONS = new Set([
  'admin',
  'billing',
  'ask',
  'legal',
  'ask-user-document',
  'analyze-document',
  'draft-document',
  'run-agent',
  'delete-account',
])

const MAX_BODY_BYTES = 256 * 1024
const UPSTREAM_TIMEOUT_MS = 55_000

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE_HEADERS })
}

async function resolveBearerToken(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get('authorization')?.trim()
  if (authHeader && /^Bearer\s+\S+$/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim()
  }

  try {
    const supabase = await createClient()
    const {
      data: { session },
    } = await supabase.auth.getSession()
    return session?.access_token ?? null
  } catch {
    return null
  }
}

async function proxyEdgeRequest(
  request: NextRequest,
  context: { params: Promise<{ fn: string }> },
  method: 'GET' | 'POST',
) {
  const { fn } = await context.params
  if (!ALLOWED_FUNCTIONS.has(fn)) {
    return jsonError('Not found', 404)
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '')
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonError('Server configuration missing', 503)
  }

  if (method === 'POST') {
    const origin = request.headers.get('origin')?.trim()
    if (origin && origin !== request.nextUrl.origin) {
      return jsonError('Cross-origin request rejected', 403)
    }
  }

  const token = await resolveBearerToken(request)
  if (!token) {
    return jsonError('Your session has expired. Please sign in again.', 401)
  }

  let bodyText: string | undefined
  if (method === 'POST') {
    try {
      bodyText = await request.text()
    } catch {
      return jsonError('Unable to read request body', 400)
    }
    if (new TextEncoder().encode(bodyText).byteLength > MAX_BODY_BYTES) {
      return jsonError('Request body too large', 413)
    }
  }

  const upstreamUrl = `${supabaseUrl}/functions/v1/${fn}${request.nextUrl.search}`
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: supabaseAnonKey,
    Accept: 'application/json',
  }
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json'
  }
  if (fn === 'admin') {
    const gwSession = await verifyAdminGatewayCookie(
      request.cookies.get(ADMIN_GATEWAY_COOKIE)?.value,
    )
    if (gwSession?.token) {
      headers['X-Admin-Gateway-Token'] = gwSession.token
    }
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: method === 'POST' ? bodyText : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })

    const responseText = await upstream.text()
    const contentType = upstream.headers.get('content-type') || 'application/json'

    return new NextResponse(responseText, {
      status: upstream.status,
      headers: {
        'Content-Type': contentType,
        ...NO_STORE_HEADERS,
      },
    })
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return jsonError('LegaLens took too long to respond. Please try again.', 504)
    }
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return jsonError('LegaLens took too long to respond. Please try again.', 504)
    }
    return jsonError('Could not reach the LegaLens service right now. Please try again in a moment.', 502)
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ fn: string }> },
) {
  return proxyEdgeRequest(request, context, 'GET')
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ fn: string }> },
) {
  return proxyEdgeRequest(request, context, 'POST')
}
