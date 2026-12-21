import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import { enforceRateLimit, rateLimitHeaders, readBoundedJson } from '../_shared/rate-limit.mjs'

const DELETE_RATE_LIMIT = { maxRequests: 5, windowSeconds: 3600 }
const DELETE_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()

Deno.serve(async (request: Request) => {
  const corsHeaders = buildCorsHeaders(request, 'POST, OPTIONS')
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Account deletion service is not configured.' }, 503, corsHeaders)
  }

  const authHeader = request.headers.get('Authorization')
  if (!authHeader) return jsonResponse({ error: 'Missing Authorization header' }, 401, corsHeaders)

  const caller = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const {
    data: { user },
    error: authError,
  } = await caller.auth.getUser()
  if (authError || !user) return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders)

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const rateLimit = await enforceRateLimit(
    service,
    user.id,
    'delete_account',
    DELETE_RATE_LIMIT,
    DELETE_RATE_BUCKETS,
  )
  if (!rateLimit.allowed) {
    return jsonResponse(
      { error: 'Too many account deletion attempts. Please try again later.' },
      429,
      corsHeaders,
      rateLimitHeaders(rateLimit),
    )
  }

  const parsed = await readBoundedJson(request, 2_000)
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders)
  const body = parsed.data as { confirm?: unknown }
  if (body.confirm !== 'DELETE') {
    return jsonResponse({ error: 'Confirmation token "DELETE" is required.' }, 400, corsHeaders)
  }

  // Purge all private Storage objects owned by this user before deleting auth.users
  // (SQL ON DELETE CASCADE does not remove Supabase Storage objects — fixes LL-HIGH-13).
  try {
    const prefix = `${user.id}`
    let offset = 0
    while (true) {
      const { data: objects, error: listError } = await service.storage
        .from('user-documents')
        .list(prefix, { limit: 100, offset })
      if (listError) {
        console.error('Failed to list user storage objects during deletion:', listError.message)
        return jsonResponse({ error: 'Could not remove stored files. Please try again.' }, 502, corsHeaders)
      }
      if (!objects || objects.length === 0) break
      const paths = objects
        .map((obj: { name?: string }) => (obj.name ? `${prefix}/${obj.name}` : ''))
        .filter(Boolean)
      if (paths.length > 0) {
        const { error: removeError } = await service.storage
          .from('user-documents')
          .remove(paths)
        if (removeError) {
          console.error('Failed to delete user storage objects:', removeError.message)
          return jsonResponse({ error: 'Could not remove stored files. Please try again.' }, 502, corsHeaders)
        }
      }
      if (objects.length < 100) break
      offset += objects.length
    }
  } catch (err) {
    console.error('Unexpected error purging user storage:', err instanceof Error ? err.name : 'unknown')
    return jsonResponse({ error: 'Could not remove stored files. Please try again.' }, 502, corsHeaders)
  }

  const { error: deleteError } = await service.auth.admin.deleteUser(user.id)
  if (deleteError) {
    console.error('auth.admin.deleteUser failed:', deleteError.message)
    return jsonResponse({ error: 'Could not complete account deletion. Please contact support.' }, 502, corsHeaders)
  }

  return jsonResponse({ deleted: true }, 200, corsHeaders)
})

function jsonResponse(
  body: unknown,
  status = 200,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, 'Content-Type': 'application/json' },
  })
}
