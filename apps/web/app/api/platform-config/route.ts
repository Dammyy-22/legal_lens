import { NextResponse, type NextRequest } from 'next/server'
import { DEFAULT_PUBLIC_RUNTIME_CONFIG, type PublicRuntimeConfig } from '@/lib/runtime-config'

export const dynamic = 'force-dynamic'

const CACHE_TTL_MS = 15_000
let cached: { value: PublicRuntimeConfig; expiresAt: number } | null = null

export async function GET(request: NextRequest) {
  const fresh = request.nextUrl.searchParams.get('fresh') === '1'
  const now = Date.now()
  if (!fresh && cached && now < cached.expiresAt) {
    return NextResponse.json(cached.value, {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=15' },
    })
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '')
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(DEFAULT_PUBLIC_RUNTIME_CONFIG, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  try {
    const upstream = await fetch(
      `${supabaseUrl}/functions/v1/platform-config${fresh ? '?fresh=1' : ''}`,
      {
        method: 'GET',
        headers: {
          apikey: supabaseAnonKey,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(3_500),
      },
    )
    if (!upstream.ok) {
      return NextResponse.json(cached?.value ?? DEFAULT_PUBLIC_RUNTIME_CONFIG, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      })
    }
    const raw = (await upstream.json()) as Partial<PublicRuntimeConfig>
    const normalized: PublicRuntimeConfig = {
      platform_name: typeof raw.platform_name === 'string' ? raw.platform_name : 'LegaLens',
      maintenance_mode: Boolean(raw.maintenance_mode),
      registration_enabled: raw.registration_enabled !== false,
      max_upload_bytes: typeof raw.max_upload_bytes === 'number' ? raw.max_upload_bytes : 15_728_640,
      feature_flags: {
        ...DEFAULT_PUBLIC_RUNTIME_CONFIG.feature_flags,
        ...(raw.feature_flags ?? {}),
      },
      config_version: typeof raw.config_version === 'string' ? raw.config_version : 'default',
    }
    cached = { value: normalized, expiresAt: now + CACHE_TTL_MS }
    return NextResponse.json(normalized, {
      status: 200,
      headers: { 'Cache-Control': fresh ? 'no-store' : 'public, max-age=15, stale-while-revalidate=15' },
    })
  } catch {
    return NextResponse.json(cached?.value ?? DEFAULT_PUBLIC_RUNTIME_CONFIG, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}
