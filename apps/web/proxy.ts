import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  ADMIN_GATEWAY_COOKIE,
  verifyAdminGatewayCookie,
} from '@/lib/admin-gateway-cookie'

const MAINTENANCE_CACHE_TTL_MS = 15_000
let maintenanceCache: { enabled: boolean; expiresAt: number } | null = null

async function isMaintenanceModeEnabled(supabaseUrl: string, supabaseAnonKey: string): Promise<boolean> {
  const now = Date.now()
  if (maintenanceCache && now < maintenanceCache.expiresAt) {
    return maintenanceCache.enabled
  }
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/platform-config`, {
      method: 'GET',
      headers: { apikey: supabaseAnonKey, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(2_500),
    })
    if (!res.ok) return false
    const body = (await res.json()) as { maintenance_mode?: boolean }
    const enabled = Boolean(body.maintenance_mode)
    maintenanceCache = { enabled, expiresAt: now + MAINTENANCE_CACHE_TTL_MS }
    return enabled
  } catch {
    return false
  }
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const pathname = request.nextUrl.pathname
  const isDashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/')
  // Exact `/admin` is the public Super Admin Secure Access Gateway (puzzle -> login -> question -> MFA).
  // Every nested `/admin/*` console route requires BOTH a Supabase user AND a verified HttpOnly gateway cookie.
  const isAdminConsole = pathname.startsWith('/admin/')
  const isProtected = isDashboard || isAdminConsole
  const hasSupabaseSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-'))

  if (!isProtected && !hasSupabaseSessionCookie) {
    return response
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase public environment variables are not configured')
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: {
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    },
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        )
      },
    },
  })

  let user = null
  try {
    const result = await supabase.auth.getUser()
    user = result.data.user
  } catch {
    if (isAdminConsole) {
      const gwUrl = request.nextUrl.clone()
      gwUrl.pathname = '/admin'
      gwUrl.search = ''
      return NextResponse.redirect(gwUrl)
    }
    if (isDashboard) {
      const loginUrl = request.nextUrl.clone()
      loginUrl.pathname = '/auth/login'
      loginUrl.search = ''
      loginUrl.searchParams.set('reason', 'session_expired')
      return NextResponse.redirect(loginUrl)
    }
    return response
  }

  if (isAdminConsole) {
    if (!user) {
      const gwUrl = request.nextUrl.clone()
      gwUrl.pathname = '/admin'
      gwUrl.search = ''
      return NextResponse.redirect(gwUrl, { status: 307 })
    }
    const gwSession = await verifyAdminGatewayCookie(
      request.cookies.get(ADMIN_GATEWAY_COOKIE)?.value,
      user.id,
    )
    if (!gwSession) {
      const gwUrl = request.nextUrl.clone()
      gwUrl.pathname = '/admin'
      gwUrl.search = ''
      return NextResponse.redirect(gwUrl, { status: 307 })
    }
  }

  if (isDashboard && !user) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/auth/login'
    loginUrl.search = ''
    loginUrl.searchParams.set(
      'next',
      `${request.nextUrl.pathname}${request.nextUrl.search}`
    )
    const redirectResponse = NextResponse.redirect(loginUrl)
    response.cookies.getAll().forEach(({ name, value, ...options }) => {
      redirectResponse.cookies.set(name, value, options)
    })
    return redirectResponse
  }

  // Enforce maintenance mode on /dashboard/* while never locking out /admin or /auth/*.
  if (isDashboard && user) {
    const maintenanceOn = await isMaintenanceModeEnabled(supabaseUrl, supabaseAnonKey)
    if (maintenanceOn) {
      let isAdmin = user.app_metadata?.role === 'admin'
      if (!isAdmin) {
        try {
          const { data: rpcAdmin } = await supabase.rpc('is_any_admin')
          if (rpcAdmin === true) isAdmin = true
        } catch {
          // Leave isAdmin false if RBAC RPC is not yet deployed.
        }
      }
      if (!isAdmin) {
        const maintUrl = request.nextUrl.clone()
        maintUrl.pathname = '/maintenance'
        maintUrl.search = ''
        return NextResponse.redirect(maintUrl, { status: 307 })
      }
    }
  }

  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
