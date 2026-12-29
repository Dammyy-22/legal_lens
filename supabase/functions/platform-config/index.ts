// Supabase Edge Function: GET /functions/v1/platform-config
// Public non-secret runtime configuration endpoint (maintenance mode, registration,
// feature flags, upload limit). Configured with verify_jwt = false in config.toml.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import { buildPublicRuntimeConfig, DEFAULT_RUNTIME_CONFIG } from '../_shared/runtime-config.mjs'
import { loadRuntimeConfig } from '../_shared/runtime-config.ts'

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, 'GET, OPTIONS')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const url = new URL(req.url)
  const fresh = url.searchParams.get('fresh') === '1'

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify(buildPublicRuntimeConfig(DEFAULT_RUNTIME_CONFIG)), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=15, stale-while-revalidate=15',
      },
    })
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const config = await loadRuntimeConfig(service, { forceRefresh: fresh })

  return new Response(JSON.stringify(buildPublicRuntimeConfig(config)), {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': fresh ? 'no-store' : 'public, max-age=15, stale-while-revalidate=15',
    },
  })
})
