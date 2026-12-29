// Supabase Edge Function: POST /functions/v1/admin
// Centralized, deny-by-default Super Admin Console backend.
// All mutations validate JWT -> active RBAC permission -> optional MFA (aal2) ->
// input bounds -> service-role execution -> immutable admin_audit_events logging.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import { enforceRateLimit, rateLimitHeaders, readBoundedJson } from '../_shared/rate-limit.mjs'
import { getIntegrationStatus } from '../_shared/integrations/registry.mjs'
import { invalidateRuntimeConfigCache } from '../_shared/runtime-config.ts'
import {
  DEFAULT_HIGH_VALUE_REFUND_KOBO,
  validateRefundRequest,
  validateVerifiedTransaction,
} from '../_shared/paystack.mjs'
import {
  evaluateGatewaySessionState,
  sha256Hex,
} from '../_shared/admin-gateway.mjs'
import {
  canDecideApproval,
  canManageRoleAssignment,
  clampPagination,
  escapeCsvCell,
  extractJwtAal,
  getRequiredPermission,
  hasPermission,
  maskIp,
  PROTECTED_ROLE_KEYS,
  sanitizeAuditMetadata,
  SENSITIVE_ADMIN_ACTIONS,
  validateSettingValue,
} from './logic.mjs'

const ADMIN_RATE_LIMIT = { maxRequests: 120, windowSeconds: 60 }
const ADMIN_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()

interface AdminRequest {
  action?: string
  params?: Record<string, unknown>
}

interface AdminRoleRecord {
  key: string
  name: string
  rank: number
  is_protected: boolean
}

interface AdminAccess {
  roles: string[]
  roleDetails: AdminRoleRecord[]
  permissions: string[]
  maxRank: number
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      ...extraHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store, max-age=0',
    },
  })
}

async function loadAdminAccess(service: ReturnType<typeof createClient>, userId: string): Promise<AdminAccess> {
  const { data: assignments, error } = await service
    .from('admin_user_roles')
    .select('role_id, expires_at, revoked_at, admin_roles(key, name, rank, is_protected)')
    .eq('user_id', userId)
    .is('revoked_at', null)

  if (error || !Array.isArray(assignments) || assignments.length === 0) {
    return { roles: [], roleDetails: [], permissions: [], maxRank: 0 }
  }

  const now = Date.now()
  const active = assignments.filter((row: Record<string, unknown>) => {
    if (!row.expires_at) return true
    const exp = Date.parse(String(row.expires_at))
    return Number.isFinite(exp) && exp > now
  })

  if (active.length === 0) {
    return { roles: [], roleDetails: [], permissions: [], maxRank: 0 }
  }

  const roleIds = active.map((r: Record<string, unknown>) => String(r.role_id))
  const roleDetails: AdminRoleRecord[] = []
  for (const row of active) {
    const rel = row.admin_roles as AdminRoleRecord | AdminRoleRecord[] | null
    const roleObj = Array.isArray(rel) ? rel[0] : rel
    if (roleObj?.key) roleDetails.push(roleObj)
  }

  const { data: perms } = await service
    .from('admin_role_permissions')
    .select('permission_key')
    .in('role_id', roleIds)

  const permissionSet = new Set<string>()
  for (const p of perms ?? []) {
    if (typeof p.permission_key === 'string') permissionSet.add(p.permission_key)
  }

  const roles = [...new Set(roleDetails.map((r) => r.key))].sort()
  const maxRank = roleDetails.reduce((max, r) => Math.max(max, Number(r.rank) || 0), 0)

  return {
    roles,
    roleDetails,
    permissions: [...permissionSet].sort(),
    maxRank,
  }
}

async function writeAudit(
  service: ReturnType<typeof createClient>,
  entry: {
    actor_id: string
    actor_email: string | null
    actor_roles: string[]
    action: string
    target_type: string
    target_id?: string | null
    outcome: 'success' | 'denied' | 'failure'
    reason?: string | null
    request_id: string
    metadata?: Record<string, unknown>
  },
) {
  try {
    await service.from('admin_audit_events').insert({
      actor_id: entry.actor_id,
      actor_email: entry.actor_email,
      actor_roles: entry.actor_roles,
      action: entry.action,
      target_type: entry.target_type,
      target_id: entry.target_id ?? null,
      outcome: entry.outcome,
      reason: entry.reason ? String(entry.reason).slice(0, 1000) : null,
      request_id: entry.request_id,
      metadata: sanitizeAuditMetadata(entry.metadata ?? {}),
    })
  } catch (err) {
    console.error('Failed to write admin audit log:', err instanceof Error ? err.name : 'unknown')
  }
}

async function writeSecurityEvent(
  service: ReturnType<typeof createClient>,
  entry: {
    severity: 'low' | 'medium' | 'high' | 'critical'
    event_type: string
    actor_id: string | null
    target_resource: string | null
    source_ip_masked: string | null
    action_attempted: string
    outcome: 'blocked' | 'detected' | 'allowed' | 'failed'
    metadata?: Record<string, unknown>
  },
) {
  try {
    await service.from('security_events').insert({
      ...entry,
      metadata: sanitizeAuditMetadata(entry.metadata ?? {}),
    })
  } catch (err) {
    console.error('Failed to write security event:', err instanceof Error ? err.name : 'unknown')
  }
}

async function recordSettingHistory(
  service: ReturnType<typeof createClient>,
  scope: 'platform_setting' | 'feature_flag' | 'ai_provider' | 'ai_agent' | 'role_permission',
  key: string,
  prevValue: unknown,
  newValue: unknown,
  changedBy: string,
  reason: string | null,
) {
  try {
    await service.from('admin_setting_history').insert({
      setting_scope: scope,
      setting_key: key,
      previous_value: sanitizeAuditMetadata(prevValue ?? null),
      new_value: sanitizeAuditMetadata(newValue ?? null),
      changed_by: changedBy,
      reason: reason ? reason.slice(0, 500) : null,
    })
  } catch {
    // Non-fatal history record failure
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, 'POST, OPTIONS')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server configuration missing' }, 503, corsHeaders)
  }

  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing Authorization header' }, 401, corsHeaders)
  }
  const bearerToken = authHeader.slice('Bearer '.length).trim()
  const requestId = req.headers.get('x-request-id') || crypto.randomUUID()
  const sourceIpMasked = maskIp(req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip'))

  const caller = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const {
    data: { user },
    error: authError,
  } = await caller.auth.getUser()
  if (authError || !user) {
    return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders)
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const parsed = await readBoundedJson(req, 64_000)
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders)
  }
  const body = parsed.data as AdminRequest
  const action = typeof body.action === 'string' ? body.action.trim() : ''
  const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params)
    ? body.params
    : {}

  const access = await loadAdminAccess(service, user.id)
  const aal = extractJwtAal(bearerToken)
  const legacyAdminFlag = user.app_metadata?.role === 'admin'

  // Check if admin_require_mfa is enabled in platform_settings.
  let mfaRequired = Deno.env.get('ADMIN_REQUIRE_MFA')?.trim().toLowerCase() === 'true'
  if (!mfaRequired && access.roles.length > 0) {
    const { data: mfaSetting } = await service
      .from('platform_settings')
      .select('value')
      .eq('key', 'admin_require_mfa')
      .maybeSingle()
    if (mfaSetting?.value === true) mfaRequired = true
  }

  // Verify multi-stage Super Admin Gateway session token (when gateway migration is active).
  const rawGatewayToken = req.headers.get('x-admin-gateway-token')?.trim() ?? ''
  let gatewayEnforced = true
  let gatewayVerified = false
  let gatewayReason = 'missing_session'
  if (rawGatewayToken) {
    const { data: gwRow, error: gwErr } = await service
      .from('admin_gateway_sessions')
      .select('id, user_id, puzzle_verified_at, password_verified_at, question_verified_at, mfa_verified_at, last_activity_at, expires_at, revoked_at, created_at')
      .eq('token_hash', sha256Hex(rawGatewayToken))
      .eq('user_id', user.id)
      .maybeSingle()
    if (gwErr && (gwErr.code === '42P01' || gwErr.code === 'PGRST205')) {
      gatewayEnforced = false
      gatewayVerified = true
    } else if (gwRow) {
      const check = evaluateGatewaySessionState(gwRow)
      gatewayVerified = check.valid
      gatewayReason = check.reason
      if (check.valid) {
        await service
          .from('admin_gateway_sessions')
          .update({ last_activity_at: new Date().toISOString() })
          .eq('id', gwRow.id)
      }
    }
  } else {
    const { error: tableCheckErr } = await service
      .from('admin_gateway_sessions')
      .select('id', { count: 'exact', head: true })
      .limit(1)
    if (tableCheckErr && (tableCheckErr.code === '42P01' || tableCheckErr.code === 'PGRST205')) {
      gatewayEnforced = false
      gatewayVerified = true
    }
  }

  // `me` is readable by any authenticated user so `/admin` can render a clean
  // Permission Denied state without leaking any administrative data.
  if (action === 'me') {
    return jsonResponse(
      {
        user: {
          id: user.id,
          email: user.email ?? null,
          full_name: (user.user_metadata?.full_name as string | undefined) ?? null,
        },
        is_admin: access.roles.length > 0,
        roles: access.roles,
        role_details: access.roleDetails,
        permissions: access.permissions,
        max_rank: access.maxRank,
        aal,
        mfa_required: mfaRequired,
        legacy_admin_flag: legacyAdminFlag,
        gateway_verified: gatewayVerified,
        gateway_enforced: gatewayEnforced,
      },
      200,
      corsHeaders,
    )
  }

  if (gatewayEnforced && !gatewayVerified) {
    await writeSecurityEvent(service, {
      severity: 'high',
      event_type: 'admin_gateway_bypass_attempt',
      actor_id: user.id,
      target_resource: `admin:${action}`,
      source_ip_masked: sourceIpMasked,
      action_attempted: action,
      outcome: 'blocked',
      metadata: { reason: gatewayReason },
    })
    return jsonResponse(
      { error: 'Admin gateway verification required. Complete the /admin security gateway.', code: 'gateway_session_required' },
      403,
      corsHeaders,
    )
  }

  // Deny by default for unknown actions or missing permissions.
  const requiredPerm = getRequiredPermission(action)
  if (!requiredPerm) {
    return jsonResponse({ error: `Unknown admin action: ${action || '(empty)'}` }, 400, corsHeaders)
  }

  if (access.roles.length === 0 || !hasPermission(access.permissions, requiredPerm)) {
    await writeAudit(service, {
      actor_id: user.id,
      actor_email: user.email ?? null,
      actor_roles: access.roles,
      action,
      target_type: 'admin_api',
      outcome: 'denied',
      reason: `Missing required permission: ${requiredPerm}`,
      request_id: requestId,
    })
    await writeSecurityEvent(service, {
      severity: access.roles.length === 0 ? 'high' : 'medium',
      event_type: 'unauthorized_admin_action',
      actor_id: user.id,
      target_resource: `admin:${action}`,
      source_ip_masked: sourceIpMasked,
      action_attempted: action,
      outcome: 'blocked',
      metadata: { required_permission: requiredPerm, actor_roles: access.roles },
    })
    return jsonResponse({ error: `Forbidden: requires permission ${requiredPerm}.` }, 403, corsHeaders)
  }

  if (mfaRequired && SENSITIVE_ADMIN_ACTIONS.has(action) && aal !== 'aal2') {
    await writeAudit(service, {
      actor_id: user.id,
      actor_email: user.email ?? null,
      actor_roles: access.roles,
      action,
      target_type: 'admin_api',
      outcome: 'denied',
      reason: 'MFA (aal2) required for sensitive administrative action',
      request_id: requestId,
    })
    return jsonResponse(
      { error: 'Multi-factor authentication (TOTP) verification is required for this action. Enable/verify MFA in Settings.' },
      403,
      corsHeaders,
    )
  }

  const rl = await enforceRateLimit(service, user.id, 'admin', ADMIN_RATE_LIMIT, ADMIN_RATE_BUCKETS)
  if (!rl.allowed) {
    return jsonResponse(
      { error: 'Admin rate limit exceeded. Please wait a moment.' },
      429,
      corsHeaders,
      rateLimitHeaders(rl),
    )
  }

  try {
    switch (action) {
      case 'dashboard.overview': {
        const now = new Date()
        const d30 = new Date(now.getTime() - 30 * 86_400_000).toISOString()
        const d7 = new Date(now.getTime() - 7 * 86_400_000).toISOString()

        const [
          usersPage,
          convRes,
          docRes,
          docFailedRes,
          agentRes,
          agentFailRes,
          pendingCorpusRes,
          verifiedCorpusRes,
          openSecRes,
          openSupportRes,
          openPrivacyRes,
          pendingApprovalsRes,
          aiUsageRes,
          recentAuditRes,
        ] = await Promise.all([
          service.auth.admin.listUsers({ page: 1, perPage: 1000 }),
          service.from('conversations').select('id', { count: 'exact', head: true }),
          service.from('user_documents').select('id', { count: 'exact', head: true }),
          service.from('user_documents').select('id', { count: 'exact', head: true }).eq('processing_status', 'failed'),
          service.from('agent_runs').select('id', { count: 'exact', head: true }),
          service.from('agent_runs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
          service.from('legal_source_versions').select('id', { count: 'exact', head: true }).eq('verified', false).neq('status', 'rejected'),
          service.from('legal_source_versions').select('id', { count: 'exact', head: true }).eq('verified', true).eq('status', 'current'),
          service.from('security_events').select('id', { count: 'exact', head: true }).in('investigation_status', ['open', 'investigating']),
          service.from('support_tickets').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress']),
          service.from('privacy_requests').select('id', { count: 'exact', head: true }).in('status', ['received', 'verifying', 'in_progress']),
          service.from('admin_approval_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          service.from('ai_usage_events').select('provider, status, total_tokens, latency_ms, estimated_cost_usd, created_at').gte('created_at', d30).limit(2000),
          service.from('admin_audit_events').select('id, actor_email, action, target_type, target_id, outcome, created_at').order('created_at', { ascending: false }).limit(8),
        ])

        const allUsers = usersPage.data?.users ?? []
        const active7d = allUsers.filter((u) => u.last_sign_in_at && u.last_sign_in_at >= d7).length
        const active30d = allUsers.filter((u) => u.last_sign_in_at && u.last_sign_in_at >= d30).length
        const new7d = allUsers.filter((u) => u.created_at && u.created_at >= d7).length
        const suspended = allUsers.filter((u) => u.banned_until && Date.parse(u.banned_until) > Date.now()).length

        const usageRows = aiUsageRes.data ?? []
        let totalTokens = 0
        let totalCost = 0
        let aiErrors = 0
        let latencySum = 0
        let latencyCount = 0
        for (const r of usageRows) {
          totalTokens += Number(r.total_tokens) || 0
          totalCost += Number(r.estimated_cost_usd) || 0
          if (r.status === 'error') aiErrors += 1
          if (typeof r.latency_ms === 'number' && r.latency_ms >= 0) {
            latencySum += r.latency_ms
            latencyCount += 1
          }
        }

        const integrationEnv = {
          OPENROUTER_API_KEY: Deno.env.get('OPENROUTER_API_KEY'),
          GROQ_API_KEY: Deno.env.get('GROQ_API_KEY'),
          GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'),
          UNLIMITED_OCR_GATEWAY_URL: Deno.env.get('UNLIMITED_OCR_GATEWAY_URL'),
          UNLIMITED_OCR_GATEWAY_KEY: Deno.env.get('UNLIMITED_OCR_GATEWAY_KEY'),
          LAWS_AFRICA_API_TOKEN: Deno.env.get('LAWS_AFRICA_API_TOKEN'),
        }

        return jsonResponse(
          {
            users: {
              total: allUsers.length,
              total_is_capped: allUsers.length >= 1000,
              active_7d: active7d,
              active_30d: active30d,
              new_7d: new7d,
              suspended,
            },
            usage: {
              conversations: convRes.count ?? 0,
              documents: docRes.count ?? 0,
              documents_failed: docFailedRes.count ?? 0,
              agent_runs: agentRes.count ?? 0,
              agent_runs_failed: agentFailRes.count ?? 0,
            },
            corpus: {
              pending_review: pendingCorpusRes.count ?? 0,
              verified_current: verifiedCorpusRes.count ?? 0,
            },
            ai_30d: {
              requests: usageRows.length,
              total_tokens: totalTokens,
              estimated_cost_usd: Number(totalCost.toFixed(4)),
              errors: aiErrors,
              avg_latency_ms: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
            },
            governance: {
              open_security_events: openSecRes.count ?? 0,
              open_support_tickets: openSupportRes.count ?? 0,
              open_privacy_requests: openPrivacyRes.count ?? 0,
              pending_approvals: pendingApprovalsRes.count ?? 0,
            },
            billing: {
              implemented: false,
              message: 'No payment or subscription provider (e.g., Paystack) is configured in this repository.',
            },
            integrations: getIntegrationStatus(integrationEnv),
            recent_audit: recentAuditRes.data ?? [],
            generated_at: now.toISOString(),
          },
          200,
          corsHeaders,
        )
      }

      case 'users.list': {
        const { page, pageSize } = clampPagination(params.page, params.pageSize)
        const search = typeof params.search === 'string' ? params.search.trim().toLowerCase() : ''
        const statusFilter = typeof params.status === 'string' ? params.status : 'all'

        const { data, error } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 })
        if (error) return jsonResponse({ error: error.message }, 502, corsHeaders)

        const { data: roleRows } = await service
          .from('admin_user_roles')
          .select('user_id, revoked_at, expires_at, admin_roles(key)')
          .is('revoked_at', null)

        const rolesByUser = new Map<string, string[]>()
        for (const r of roleRows ?? []) {
          if (r.expires_at && Date.parse(String(r.expires_at)) <= Date.now()) continue
          const rel = r.admin_roles as { key?: string } | Array<{ key?: string }> | null
          const key = Array.isArray(rel) ? rel[0]?.key : rel?.key
          if (!key) continue
          const existing = rolesByUser.get(r.user_id) ?? []
          existing.push(key)
          rolesByUser.set(r.user_id, existing)
        }

        const roleFilter = typeof params.role === 'string' ? params.role : 'all'
        const nowMs = Date.now()
        let users = (data.users ?? []).map((u) => {
          const isSuspended = Boolean(u.banned_until && Date.parse(u.banned_until) > nowMs)
          return {
            id: u.id,
            email: u.email ?? null,
            full_name: (u.user_metadata?.full_name as string | undefined) ?? null,
            state: (u.user_metadata?.state as string | undefined) ?? null,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at ?? null,
            email_confirmed_at: u.email_confirmed_at ?? null,
            status: isSuspended ? 'suspended' : 'active',
            banned_until: u.banned_until ?? null,
            admin_roles: rolesByUser.get(u.id) ?? [],
            legacy_admin: u.app_metadata?.role === 'admin',
            provider: (u.app_metadata?.provider as string | undefined) ?? 'email',
          }
        })

        if (search) {
          users = users.filter(
            (u) =>
              u.id.toLowerCase().includes(search) ||
              (u.email ?? '').toLowerCase().includes(search) ||
              (u.full_name ?? '').toLowerCase().includes(search),
          )
        }
        if (statusFilter === 'suspended' || statusFilter === 'active') {
          users = users.filter((u) => u.status === statusFilter)
        }
        if (roleFilter === 'admin') {
          users = users.filter((u) => u.admin_roles.length > 0 || u.legacy_admin)
        } else if (roleFilter !== 'all') {
          users = users.filter((u) => u.admin_roles.includes(roleFilter))
        }

        const total = users.length
        const start = (page - 1) * pageSize
        return jsonResponse(
          { users: users.slice(start, start + pageSize), total, page, pageSize },
          200,
          corsHeaders,
        )
      }

      case 'users.detail': {
        const userId = params.user_id
        if (!isUuid(userId)) return jsonResponse({ error: 'Invalid user_id' }, 400, corsHeaders)
        const { data: targetRes, error } = await service.auth.admin.getUserById(userId)
        if (error || !targetRes.user) return jsonResponse({ error: 'User not found' }, 404, corsHeaders)

        const [docCnt, convCnt, agentCnt, matterCnt, notesRes, rolesRes, ticketsRes] = await Promise.all([
          service.from('user_documents').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
          service.from('conversations').select('id', { count: 'exact', head: true }).eq('user_id', userId),
          service.from('agent_runs').select('id', { count: 'exact', head: true }).eq('user_id', userId),
          service.from('legal_matters').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
          service.from('admin_internal_notes').select('id, note, category, author_id, created_at').eq('subject_user_id', userId).order('created_at', { ascending: false }).limit(20),
          service.from('admin_user_roles').select('id, role_id, assigned_at, expires_at, revoked_at, reason, admin_roles(key, name)').eq('user_id', userId).order('assigned_at', { ascending: false }),
          service.from('support_tickets').select('id, subject, status, priority, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
        ])

        const u = targetRes.user
        return jsonResponse(
          {
            user: {
              id: u.id,
              email: u.email ?? null,
              full_name: (u.user_metadata?.full_name as string | undefined) ?? null,
              state: (u.user_metadata?.state as string | undefined) ?? null,
              city: (u.user_metadata?.city as string | undefined) ?? null,
              created_at: u.created_at,
              last_sign_in_at: u.last_sign_in_at ?? null,
              email_confirmed_at: u.email_confirmed_at ?? null,
              banned_until: u.banned_until ?? null,
              status: u.banned_until && Date.parse(u.banned_until) > Date.now() ? 'suspended' : 'active',
              provider: (u.app_metadata?.provider as string | undefined) ?? 'email',
              legacy_admin: u.app_metadata?.role === 'admin',
            },
            usage: {
              documents: docCnt.count ?? 0,
              conversations: convCnt.count ?? 0,
              agent_runs: agentCnt.count ?? 0,
              matters: matterCnt.count ?? 0,
            },
            notes: notesRes.data ?? [],
            role_assignments: rolesRes.data ?? [],
            support_tickets: ticketsRes.data ?? [],
          },
          200,
          corsHeaders,
        )
      }

      case 'users.note.add': {
        const userId = params.user_id
        const note = typeof params.note === 'string' ? params.note.trim() : ''
        const category = typeof params.category === 'string' ? params.category : 'general'
        if (!isUuid(userId) || note.length < 2 || note.length > 4000) {
          return jsonResponse({ error: 'Valid user_id and note (2–4000 chars) are required.' }, 400, corsHeaders)
        }
        const { data, error } = await service
          .from('admin_internal_notes')
          .insert({ subject_user_id: userId, author_id: user.id, note, category })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'user',
          target_id: userId,
          outcome: 'success',
          reason: note.slice(0, 120),
          request_id: requestId,
        })
        return jsonResponse({ note: data }, 201, corsHeaders)
      }

      case 'users.suspend':
      case 'users.reactivate': {
        const userId = params.user_id
        const reason = typeof params.reason === 'string' ? params.reason.trim() : ''
        if (!isUuid(userId) || reason.length < 5) {
          return jsonResponse({ error: 'Valid user_id and reason (at least 5 characters) are required.' }, 400, corsHeaders)
        }
        if (action === 'users.suspend' && userId === user.id) {
          return jsonResponse({ error: 'You cannot suspend your own account.' }, 400, corsHeaders)
        }
        if (action === 'users.suspend') {
          const targetAccess = await loadAdminAccess(service, userId)
          if (targetAccess.roles.includes('super_admin') && !access.roles.includes('super_admin')) {
            return jsonResponse({ error: 'Only a Super Admin can suspend another Super Admin.' }, 403, corsHeaders)
          }
        }
        const banDuration = action === 'users.suspend' ? '87600h' : 'none'
        const { data, error } = await service.auth.admin.updateUserById(userId, { ban_duration: banDuration })
        if (error) return jsonResponse({ error: error.message }, 502, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'user',
          target_id: userId,
          outcome: 'success',
          reason,
          request_id: requestId,
        })
        await writeSecurityEvent(service, {
          severity: action === 'users.suspend' ? 'medium' : 'low',
          event_type: action === 'users.suspend' ? 'account_suspended' : 'account_reactivated',
          actor_id: user.id,
          target_resource: `user:${userId}`,
          source_ip_masked: sourceIpMasked,
          action_attempted: action,
          outcome: 'allowed',
          metadata: { reason },
        })
        return jsonResponse({ user: { id: data.user.id, banned_until: data.user.banned_until ?? null } }, 200, corsHeaders)
      }

      case 'users.delete': {
        const userId = params.user_id
        const reason = typeof params.reason === 'string' ? params.reason.trim() : ''
        const confirm = params.confirm === 'DELETE'
        if (!isUuid(userId) || reason.length < 10 || !confirm) {
          return jsonResponse({ error: 'Valid user_id, reason (10+ chars), and confirm="DELETE" are required.' }, 400, corsHeaders)
        }
        if (userId === user.id) {
          return jsonResponse({ error: 'Use Settings to delete your own account.' }, 400, corsHeaders)
        }
        const targetAccess = await loadAdminAccess(service, userId)
        if (targetAccess.roles.includes('super_admin')) {
          return jsonResponse(
            { error: 'Deleting a Super Admin requires a two-person approval request under /admin/approvals.' },
            403,
            corsHeaders,
          )
        }
        // Record privacy deletion request & purge storage objects before deleting auth.users
        const { error: privErr } = await service.from('privacy_requests').insert({
          user_id: userId,
          request_type: 'deletion',
          status: 'in_progress',
          summary: `Admin-initiated deletion: ${reason}`,
          assigned_to: user.id,
        })
        if (privErr) console.error('privacy_requests insert error:', privErr.message)

        const { data: objects } = await service.storage.from('user-documents').list(userId, { limit: 100 })
        if (objects && objects.length > 0) {
          await service.storage
            .from('user-documents')
            .remove(objects.map((o: { name: string }) => `${userId}/${o.name}`))
        }
        const { error: delErr } = await service.auth.admin.deleteUser(userId)
        if (delErr) return jsonResponse({ error: delErr.message }, 502, corsHeaders)

        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'user',
          target_id: userId,
          outcome: 'success',
          reason,
          request_id: requestId,
        })
        return jsonResponse({ deleted: true, user_id: userId }, 200, corsHeaders)
      }

      case 'users.export': {
        const { data, error } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 })
        if (error) return jsonResponse({ error: error.message }, 502, corsHeaders)
        const header = ['id', 'email', 'full_name', 'state', 'created_at', 'last_sign_in_at', 'status']
        const lines = [header.join(',')]
        for (const u of data.users ?? []) {
          const status = u.banned_until && Date.parse(u.banned_until) > Date.now() ? 'suspended' : 'active'
          lines.push(
            [
              escapeCsvCell(u.id),
              escapeCsvCell(u.email ?? ''),
              escapeCsvCell((u.user_metadata?.full_name as string | undefined) ?? ''),
              escapeCsvCell((u.user_metadata?.state as string | undefined) ?? ''),
              escapeCsvCell(u.created_at),
              escapeCsvCell(u.last_sign_in_at ?? ''),
              escapeCsvCell(status),
            ].join(','),
          )
        }
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'export',
          target_id: 'users_csv',
          outcome: 'success',
          reason: `Exported ${(data.users ?? []).length} user rows`,
          request_id: requestId,
        })
        return jsonResponse({ csv: lines.join('\n'), row_count: (data.users ?? []).length }, 200, corsHeaders)
      }

      case 'roles.list': {
        const [rolesRes, permsRes, mapRes, assignRes] = await Promise.all([
          service.from('admin_roles').select('*').order('rank', { ascending: false }),
          service.from('admin_permissions').select('*').order('category').order('key'),
          service.from('admin_role_permissions').select('role_id, permission_key'),
          service.from('admin_user_roles').select('id, user_id, role_id, assigned_at, expires_at, revoked_at, reason').is('revoked_at', null),
        ])
        const permsByRole = new Map<string, string[]>()
        for (const m of mapRes.data ?? []) {
          const arr = permsByRole.get(m.role_id) ?? []
          arr.push(m.permission_key)
          permsByRole.set(m.role_id, arr)
        }
        const countByRole = new Map<string, number>()
        for (const a of assignRes.data ?? []) {
          if (a.expires_at && Date.parse(String(a.expires_at)) <= Date.now()) continue
          countByRole.set(a.role_id, (countByRole.get(a.role_id) ?? 0) + 1)
        }
        return jsonResponse(
          {
            roles: (rolesRes.data ?? []).map((r) => ({
              ...r,
              permissions: (permsByRole.get(r.id) ?? []).sort(),
              active_members: countByRole.get(r.id) ?? 0,
            })),
            permissions: permsRes.data ?? [],
            assignments: assignRes.data ?? [],
          },
          200,
          corsHeaders,
        )
      }

      case 'permissions.list': {
        const { data } = await service.from('admin_permissions').select('*').order('category').order('key')
        return jsonResponse({ permissions: data ?? [] }, 200, corsHeaders)
      }

      case 'roles.create': {
        const key = typeof params.key === 'string' ? params.key.trim().toLowerCase() : ''
        const name = typeof params.name === 'string' ? params.name.trim() : ''
        const description = typeof params.description === 'string' ? params.description.trim().slice(0, 300) : ''
        const rank = Math.min(90, Math.max(1, Number(params.rank) || 30))
        if (!/^[a-z][a-z0-9_]{2,47}$/.test(key) || name.length < 2) {
          return jsonResponse({ error: 'Valid role key (lowercase/underscore) and name are required.' }, 400, corsHeaders)
        }
        if (!access.roles.includes('super_admin') && rank >= access.maxRank) {
          return jsonResponse({ error: 'Cannot create a role with rank equal to or higher than your own.' }, 403, corsHeaders)
        }
        const { data, error } = await service
          .from('admin_roles')
          .insert({ key, name, description, rank, is_system: false, is_protected: false })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'role',
          target_id: data.id,
          outcome: 'success',
          reason: `Created role ${key}`,
          request_id: requestId,
        })
        return jsonResponse({ role: data }, 201, corsHeaders)
      }

      case 'roles.update': {
        const roleId = params.role_id
        const permissions = Array.isArray(params.permissions)
          ? params.permissions.filter((p): p is string => typeof p === 'string')
          : null
        const reason = typeof params.reason === 'string' ? params.reason.trim() : 'Role permissions update'
        if (!isUuid(roleId) || !permissions) {
          return jsonResponse({ error: 'Valid role_id and permissions array are required.' }, 400, corsHeaders)
        }
        const { data: role } = await service.from('admin_roles').select('*').eq('id', roleId).maybeSingle()
        if (!role) return jsonResponse({ error: 'Role not found' }, 404, corsHeaders)
        if (PROTECTED_ROLE_KEYS.has(role.key)) {
          return jsonResponse({ error: 'Protected super_admin permissions cannot be modified directly.' }, 403, corsHeaders)
        }
        if (!access.roles.includes('super_admin')) {
          const disallowed = permissions.filter((p) => !access.permissions.includes(p))
          if (disallowed.length > 0) {
            return jsonResponse({ error: `Cannot grant permissions you do not hold: ${disallowed.join(', ')}` }, 403, corsHeaders)
          }
        }
        const { data: prevRows } = await service.from('admin_role_permissions').select('permission_key').eq('role_id', roleId)
        const prevPerms = (prevRows ?? []).map((r) => r.permission_key).sort()

        await service.from('admin_role_permissions').delete().eq('role_id', roleId)
        if (permissions.length > 0) {
          const { error: insErr } = await service.from('admin_role_permissions').insert(
            [...new Set(permissions)].map((permission_key) => ({
              role_id: roleId,
              permission_key,
              granted_by: user.id,
            })),
          )
          if (insErr) return jsonResponse({ error: insErr.message }, 400, corsHeaders)
        }

        await recordSettingHistory(service, 'role_permission', role.key, prevPerms, permissions, user.id, reason)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'role',
          target_id: roleId,
          outcome: 'success',
          reason,
          request_id: requestId,
          metadata: { role_key: role.key, previous: prevPerms, next: permissions },
        })
        return jsonResponse({ role_id: roleId, permissions }, 200, corsHeaders)
      }

      case 'roles.assign':
      case 'roles.revoke': {
        const targetUserId = params.user_id
        const roleId = params.role_id
        const reason = typeof params.reason === 'string' ? params.reason.trim() : ''
        if (!isUuid(targetUserId) || !isUuid(roleId) || reason.length < 5) {
          return jsonResponse({ error: 'Valid user_id, role_id, and reason (5+ chars) are required.' }, 400, corsHeaders)
        }
        const { data: role } = await service.from('admin_roles').select('id, key, rank').eq('id', roleId).maybeSingle()
        if (!role) return jsonResponse({ error: 'Role not found' }, 404, corsHeaders)

        const check = canManageRoleAssignment({
          actorId: user.id,
          actorRoles: access.roles,
          actorPermissions: access.permissions,
          actorMaxRank: access.maxRank,
          targetUserId,
          targetRoleKey: role.key,
          targetRoleRank: Number(role.rank) || 0,
          operation: action === 'roles.assign' ? 'assign' : 'revoke',
        })
        if (!check.ok) {
          return jsonResponse({ error: check.error }, 403, corsHeaders)
        }

        if (action === 'roles.assign') {
          const expiresAt = typeof params.expires_at === 'string' && params.expires_at ? params.expires_at : null
          const { data, error } = await service
            .from('admin_user_roles')
            .insert({
              user_id: targetUserId,
              role_id: roleId,
              assigned_by: user.id,
              reason,
              expires_at: expiresAt,
            })
            .select('*')
            .single()
          if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
          await writeAudit(service, {
            actor_id: user.id,
            actor_email: user.email ?? null,
            actor_roles: access.roles,
            action,
            target_type: 'user_role',
            target_id: data.id,
            outcome: 'success',
            reason,
            request_id: requestId,
            metadata: { target_user_id: targetUserId, role_key: role.key },
          })
          return jsonResponse({ assignment: data }, 201, corsHeaders)
        } else {
          const { error } = await service
            .from('admin_user_roles')
            .update({ revoked_at: new Date().toISOString(), revoked_by: user.id, revoke_reason: reason })
            .eq('user_id', targetUserId)
            .eq('role_id', roleId)
            .is('revoked_at', null)
          if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
          await writeAudit(service, {
            actor_id: user.id,
            actor_email: user.email ?? null,
            actor_roles: access.roles,
            action,
            target_type: 'user_role',
            target_id: `${targetUserId}:${role.key}`,
            outcome: 'success',
            reason,
            request_id: requestId,
            metadata: { target_user_id: targetUserId, role_key: role.key },
          })
          return jsonResponse({ revoked: true }, 200, corsHeaders)
        }
      }

      case 'ai.providers.list': {
        const [cfgRes, usageRes] = await Promise.all([
          service.from('ai_provider_configs').select('*').order('priority', { ascending: true }),
          service.from('ai_usage_events').select('provider, status, total_tokens, latency_ms, estimated_cost_usd').gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(3000),
        ])
        const envStatus = getIntegrationStatus({
          OPENROUTER_API_KEY: Deno.env.get('OPENROUTER_API_KEY'),
          GROQ_API_KEY: Deno.env.get('GROQ_API_KEY'),
          GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'),
          UNLIMITED_OCR_GATEWAY_URL: Deno.env.get('UNLIMITED_OCR_GATEWAY_URL'),
          UNLIMITED_OCR_GATEWAY_KEY: Deno.env.get('UNLIMITED_OCR_GATEWAY_KEY'),
          LAWS_AFRICA_API_TOKEN: Deno.env.get('LAWS_AFRICA_API_TOKEN'),
        })
        const stats = new Map<string, { requests: number; errors: number; tokens: number; cost: number; latencySum: number; latencyCount: number }>()
        for (const r of usageRes.data ?? []) {
          const k = String(r.provider ?? '').toLowerCase()
          const cur = stats.get(k) ?? { requests: 0, errors: 0, tokens: 0, cost: 0, latencySum: 0, latencyCount: 0 }
          cur.requests += 1
          if (r.status === 'error') cur.errors += 1
          cur.tokens += Number(r.total_tokens) || 0
          cur.cost += Number(r.estimated_cost_usd) || 0
          if (typeof r.latency_ms === 'number') {
            cur.latencySum += r.latency_ms
            cur.latencyCount += 1
          }
          stats.set(k, cur)
        }
        return jsonResponse(
          {
            providers: (cfgRes.data ?? []).map((p) => {
              const s = stats.get(p.provider_id) ?? { requests: 0, errors: 0, tokens: 0, cost: 0, latencySum: 0, latencyCount: 0 }
              return {
                ...p,
                secret_configured: envStatus[p.provider_id]?.configured ?? false,
                zdr_policy: envStatus[p.provider_id]?.zdrPolicy ?? 'Configured server-side',
                usage_30d: {
                  requests: s.requests,
                  errors: s.errors,
                  total_tokens: s.tokens,
                  estimated_cost_usd: Number(s.cost.toFixed(4)),
                  avg_latency_ms: s.latencyCount > 0 ? Math.round(s.latencySum / s.latencyCount) : null,
                },
              }
            }),
          },
          200,
          corsHeaders,
        )
      }

      case 'ai.providers.update':
      case 'ai.providers.toggle': {
        const providerId = typeof params.provider_id === 'string' ? params.provider_id.trim() : ''
        if (!['openrouter', 'groq', 'gemini', 'unlimited_ocr', 'laws_africa'].includes(providerId)) {
          return jsonResponse({ error: 'Invalid provider_id' }, 400, corsHeaders)
        }
        const { data: prev } = await service.from('ai_provider_configs').select('*').eq('provider_id', providerId).single()
        const patch: Record<string, unknown> = { updated_by: user.id, updated_at: new Date().toISOString() }
        if (typeof params.enabled === 'boolean') patch.enabled = params.enabled
        if (action === 'ai.providers.update') {
          if (typeof params.priority === 'number' && params.priority >= 1 && params.priority <= 100) patch.priority = Math.floor(params.priority)
          if (typeof params.default_model === 'string') patch.default_model = params.default_model.trim() || null
          if (typeof params.fallback_model === 'string') patch.fallback_model = params.fallback_model.trim() || null
          if (params.daily_token_quota === null || (typeof params.daily_token_quota === 'number' && params.daily_token_quota >= 0)) {
            patch.daily_token_quota = params.daily_token_quota
          }
          if (params.rate_limit_per_min === null || (typeof params.rate_limit_per_min === 'number' && params.rate_limit_per_min >= 1 && params.rate_limit_per_min <= 10000)) {
            patch.rate_limit_per_min = params.rate_limit_per_min
          }
          if (typeof params.notes === 'string') patch.notes = params.notes.slice(0, 500)
        }
        const { data, error } = await service.from('ai_provider_configs').update(patch).eq('provider_id', providerId).select('*').single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await recordSettingHistory(service, 'ai_provider', providerId, prev, data, user.id, typeof params.reason === 'string' ? params.reason : null)
        invalidateRuntimeConfigCache()
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'ai_provider',
          target_id: providerId,
          outcome: 'success',
          reason: typeof params.reason === 'string' ? params.reason : null,
          request_id: requestId,
          metadata: patch,
        })
        return jsonResponse({ provider: data }, 200, corsHeaders)
      }

      case 'ai.usage': {
        const { data } = await service
          .from('ai_usage_events')
          .select('id, feature, provider, model, prompt_tokens, completion_tokens, total_tokens, status, fallback_used, latency_ms, estimated_cost_usd, created_at')
          .order('created_at', { ascending: false })
          .limit(100)
        return jsonResponse({ events: data ?? [] }, 200, corsHeaders)
      }

      case 'ai.agents.list': {
        const [cfgRes, runsRes] = await Promise.all([
          service.from('ai_agent_configs').select('*').order('agent_type'),
          service.from('agent_runs').select('agent_type, status, latency_ms, total_tokens').gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(2000),
        ])
        const stats = new Map<string, { runs: number; failures: number; latencySum: number; latencyCount: number; tokens: number }>()
        for (const r of runsRes.data ?? []) {
          const cur = stats.get(r.agent_type) ?? { runs: 0, failures: 0, latencySum: 0, latencyCount: 0, tokens: 0 }
          cur.runs += 1
          if (r.status === 'failed' || r.status === 'blocked') cur.failures += 1
          cur.tokens += Number(r.total_tokens) || 0
          if (typeof r.latency_ms === 'number') {
            cur.latencySum += r.latency_ms
            cur.latencyCount += 1
          }
          stats.set(r.agent_type, cur)
        }
        return jsonResponse(
          {
            agents: (cfgRes.data ?? []).map((a) => {
              const s = stats.get(a.agent_type) ?? { runs: 0, failures: 0, latencySum: 0, latencyCount: 0, tokens: 0 }
              return {
                ...a,
                stats_30d: {
                  runs: s.runs,
                  failures: s.failures,
                  tokens: s.tokens,
                  avg_latency_ms: s.latencyCount > 0 ? Math.round(s.latencySum / s.latencyCount) : null,
                },
              }
            }),
          },
          200,
          corsHeaders,
        )
      }

      case 'ai.agents.update': {
        const agentType = typeof params.agent_type === 'string' ? params.agent_type : ''
        const { data: prev } = await service.from('ai_agent_configs').select('*').eq('agent_type', agentType).maybeSingle()
        if (!prev) return jsonResponse({ error: 'Agent not found' }, 404, corsHeaders)
        const patch: Record<string, unknown> = { updated_by: user.id, updated_at: new Date().toISOString() }
        if (typeof params.enabled === 'boolean') patch.enabled = params.enabled
        if (typeof params.max_steps === 'number' && params.max_steps >= 1 && params.max_steps <= 10) patch.max_steps = Math.floor(params.max_steps)
        if (typeof params.timeout_ms === 'number' && params.timeout_ms >= 1000 && params.timeout_ms <= 120000) patch.timeout_ms = Math.floor(params.timeout_ms)
        if (typeof params.token_budget === 'number' && params.token_budget >= 500 && params.token_budget <= 200000) patch.token_budget = Math.floor(params.token_budget)
        if (typeof params.model_override === 'string') patch.model_override = params.model_override.trim() || null

        const { data, error } = await service.from('ai_agent_configs').update(patch).eq('agent_type', agentType).select('*').single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await recordSettingHistory(service, 'ai_agent', agentType, prev, data, user.id, null)
        invalidateRuntimeConfigCache()
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'ai_agent',
          target_id: agentType,
          outcome: 'success',
          request_id: requestId,
          metadata: patch,
        })
        return jsonResponse({ agent: data }, 200, corsHeaders)
      }

      case 'ai.agents.runs': {
        const { data } = await service
          .from('agent_runs')
          .select('id, user_id, agent_type, title, status, provider, model, total_tokens, latency_ms, created_at')
          .order('created_at', { ascending: false })
          .limit(60)
        return jsonResponse({ runs: data ?? [] }, 200, corsHeaders)
      }

      case 'legal.sources.list': {
        const [sourcesRes, versionsRes, profsRes] = await Promise.all([
          service.from('legal_sources').select('*').order('created_at', { ascending: false }).limit(200),
          service.from('legal_source_versions').select('id, source_id, version_label, status, processing_status, verified, verified_by, verified_at, reviewed_by, reviewed_at, review_notes, checksum_sha256, effective_date, publication_date, created_at').order('created_at', { ascending: false }).limit(300),
          service.from('legal_professionals').select('*').order('created_at', { ascending: false }).limit(200),
        ])
        return jsonResponse(
          {
            sources: sourcesRes.data ?? [],
            versions: versionsRes.data ?? [],
            professionals: profsRes.data ?? [],
          },
          200,
          corsHeaders,
        )
      }

      case 'legal.versions.sections': {
        const versionId = params.version_id
        if (!isUuid(versionId)) return jsonResponse({ error: 'Invalid version_id' }, 400, corsHeaders)
        const { data, error } = await service
          .from('legal_sections')
          .select('id, label, heading, order_index, text')
          .eq('version_id', versionId)
          .order('order_index')
          .limit(100)
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ sections: data ?? [] }, 200, corsHeaders)
      }

      case 'legal.versions.verify':
      case 'legal.versions.reject': {
        const versionId = params.version_id
        const notes = typeof params.review_notes === 'string' ? params.review_notes.trim().slice(0, 2000) : ''
        if (!isUuid(versionId)) return jsonResponse({ error: 'Invalid version_id' }, 400, corsHeaders)
        const isVerify = action === 'legal.versions.verify'
        const nowIso = new Date().toISOString()
        const { data, error } = await service
          .from('legal_source_versions')
          .update({
            verified: isVerify,
            status: isVerify ? 'current' : 'rejected',
            review_notes: notes || null,
            reviewed_by: user.id,
            reviewed_at: nowIso,
            verified_by: isVerify ? user.id : null,
            verified_at: isVerify ? nowIso : null,
          })
          .eq('id', versionId)
          .select('id, version_label, status, verified')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'legal_source_version',
          target_id: versionId,
          outcome: 'success',
          reason: notes || null,
          request_id: requestId,
        })
        return jsonResponse({ version: data }, 200, corsHeaders)
      }

      case 'legal.professionals.update': {
        const id = params.id
        if (!isUuid(id)) return jsonResponse({ error: 'Invalid professional id' }, 400, corsHeaders)
        const patch: Record<string, unknown> = {}
        if (typeof params.verified === 'boolean') {
          patch.verified = params.verified
          patch.verified_by = params.verified ? user.id : null
          patch.verified_at = params.verified ? new Date().toISOString() : null
        }
        if (typeof params.active === 'boolean') patch.active = params.active
        const { data, error } = await service.from('legal_professionals').update(patch).eq('id', id).select('*').single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'legal_professional',
          target_id: id,
          outcome: 'success',
          request_id: requestId,
          metadata: patch,
        })
        return jsonResponse({ professional: data }, 200, corsHeaders)
      }

      case 'documents.overview': {
        // Metadata ONLY — never returns private uploaded document contents!
        const { data: docs, error } = await service
          .from('user_documents')
          .select('id, owner_id, original_filename, mime_type, file_size_bytes, processing_status, processing_error, page_count, created_at')
          .order('created_at', { ascending: false })
          .limit(150)
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        const summary = {
          total: (docs ?? []).length,
          ready: 0,
          processing: 0,
          failed: 0,
          uploaded: 0,
          total_bytes: 0,
        }
        for (const d of docs ?? []) {
          summary.total_bytes += Number(d.file_size_bytes) || 0
          if (d.processing_status === 'ready') summary.ready += 1
          else if (d.processing_status === 'processing') summary.processing += 1
          else if (d.processing_status === 'failed') summary.failed += 1
          else summary.uploaded += 1
        }
        return jsonResponse({ summary, documents: docs ?? [] }, 200, corsHeaders)
      }

      case 'documents.inspect': {
        const docId = params.document_id
        const reason = typeof params.reason === 'string' ? params.reason.trim() : ''
        if (!isUuid(docId) || reason.length < 10) {
          return jsonResponse({ error: 'Valid document_id and documented investigation reason (10+ chars) are required.' }, 400, corsHeaders)
        }
        const { data: chunks } = await service
          .from('user_document_chunks')
          .select('chunk_index, page_number, text')
          .eq('document_id', docId)
          .order('chunk_index')
          .limit(20)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'user_document',
          target_id: docId,
          outcome: 'success',
          reason,
          request_id: requestId,
        })
        await writeSecurityEvent(service, {
          severity: 'medium',
          event_type: 'admin_private_document_inspection',
          actor_id: user.id,
          target_resource: `user_document:${docId}`,
          source_ip_masked: sourceIpMasked,
          action_attempted: action,
          outcome: 'allowed',
          metadata: { reason },
        })
        return jsonResponse({ chunks: chunks ?? [] }, 200, corsHeaders)
      }

      case 'billing.status': {
        const paystackConfigured = Boolean(Deno.env.get('PAYSTACK_SECRET_KEY')?.trim())
        const { count: activeSubs, error: subErr } = await service
          .from('user_subscriptions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active')
        if (subErr) {
          return jsonResponse(
            {
              implemented: true,
              migrated: false,
              provider: 'paystack',
              paystack_configured: paystackConfigured,
              message: 'Apply database/billing_paystack_migration.sql and set PAYSTACK_SECRET_KEY to enable sandbox billing.',
            },
            200,
            corsHeaders,
          )
        }
        return jsonResponse(
          {
            implemented: true,
            migrated: true,
            provider: 'paystack',
            paystack_configured: paystackConfigured,
            active_subscriptions: activeSubs ?? 0,
            message: paystackConfigured
              ? 'Paystack integration configured (server-side verification & HMAC-SHA512 webhooks active).'
              : 'Billing tables ready; set PAYSTACK_SECRET_KEY to activate live/sandbox checkout.',
          },
          200,
          corsHeaders,
        )
      }

      case 'billing.subscriptions.list': {
        const { page, pageSize, offset } = clampPagination(params.page, params.pageSize)
        const statusFilter = typeof params.status === 'string' ? params.status : 'all'
        const search = typeof params.search === 'string' ? params.search.trim().toLowerCase() : ''
        let query = service
          .from('user_subscriptions')
          .select('id, user_id, plan_id, paystack_customer_code, paystack_subscription_code, status, current_period_start, current_period_end, cancelled_at, expires_at, created_at, updated_at, subscription_plans(code, name, price_kobo, currency, billing_interval)', { count: 'exact' })
          .order('created_at', { ascending: false })
        if (statusFilter !== 'all') query = query.eq('status', statusFilter)
        const { data, count, error } = await query.range(offset, offset + pageSize - 1)
        if (error) {
          return jsonResponse({
            migrated: false,
            subscriptions: [],
            total: 0,
            message: 'Apply database/billing_paystack_migration.sql to enable subscription records.',
          }, 200, corsHeaders)
        }
        const filtered = search
          ? (data ?? []).filter((r: Record<string, unknown>) =>
            String(r.id).toLowerCase().includes(search) ||
            String(r.user_id).toLowerCase().includes(search) ||
            String(r.paystack_subscription_code ?? '').toLowerCase().includes(search)
          )
          : (data ?? [])
        return jsonResponse({
          migrated: true,
          paystack_configured: Boolean(Deno.env.get('PAYSTACK_SECRET_KEY')?.trim()),
          subscriptions: filtered,
          total: search ? filtered.length : (count ?? filtered.length),
          page,
          pageSize,
        }, 200, corsHeaders)
      }

      case 'billing.transactions.list': {
        const { page, pageSize, offset } = clampPagination(params.page, params.pageSize)
        const statusFilter = typeof params.status === 'string' ? params.status : 'all'
        const search = typeof params.search === 'string' ? params.search.trim().toLowerCase() : ''
        let query = service
          .from('payment_transactions')
          .select('id, user_id, subscription_id, reference, paystack_transaction_id, amount_kobo, currency, status, channel, paid_at, verified_at, verification_source, created_at, payment_refunds(id, amount_kobo, status, reason, created_at)', { count: 'exact' })
          .order('created_at', { ascending: false })
        if (statusFilter !== 'all') query = query.eq('status', statusFilter)
        if (search) query = query.ilike('reference', `%${search}%`)
        const { data, count, error } = await query.range(offset, offset + pageSize - 1)
        if (error) {
          return jsonResponse({
            migrated: false,
            transactions: [],
            total: 0,
            message: 'Apply database/billing_paystack_migration.sql to enable payment ledger records.',
          }, 200, corsHeaders)
        }
        return jsonResponse({
          migrated: true,
          paystack_configured: Boolean(Deno.env.get('PAYSTACK_SECRET_KEY')?.trim()),
          transactions: data ?? [],
          total: count ?? (data ?? []).length,
          page,
          pageSize,
        }, 200, corsHeaders)
      }

      case 'billing.transactions.verify': {
        const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY')?.trim()
        if (!paystackSecret) return jsonResponse({ error: 'PAYSTACK_SECRET_KEY is not configured.' }, 503, corsHeaders)
        const reference = typeof params.reference === 'string' ? params.reference.trim() : ''
        if (!reference) return jsonResponse({ error: 'Transaction reference is required.' }, 400, corsHeaders)

        const { data: tx } = await service.from('payment_transactions').select('*').eq('reference', reference).maybeSingle()
        if (!tx) return jsonResponse({ error: 'Transaction not found.' }, 404, corsHeaders)

        const psRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${paystackSecret}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
        })
        const psJson = await psRes.json().catch(() => null)
        if (!psRes.ok || !psJson?.status) return jsonResponse({ error: 'Paystack verification call failed.' }, 502, corsHeaders)

        const check = validateVerifiedTransaction({
          providerTx: psJson.data,
          expectedReference: tx.reference,
          expectedAmountKobo: tx.amount_kobo,
          expectedCurrency: tx.currency,
        })
        if (!check.ok) return jsonResponse({ error: check.error, reason: check.reason }, 400, corsHeaders)

        const nowIso = new Date().toISOString()
        await service.from('payment_transactions').update({
          status: 'success',
          paystack_transaction_id: check.paystackTransactionId,
          channel: check.channel,
          paid_at: check.paidAt,
          verified_at: nowIso,
          verification_source: 'admin_verify',
          provider_metadata: check.sanitizedMetadata,
          updated_at: nowIso,
        }).eq('id', tx.id)

        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'payment_transaction',
          target_id: tx.id,
          outcome: 'success',
          reason: 'Server-side admin transaction verification',
          request_id: requestId,
        })
        return jsonResponse({ verified: true, reference: tx.reference }, 200, corsHeaders)
      }

      case 'billing.refunds.create': {
        const txId = params.transaction_id
        const reason = typeof params.reason === 'string' ? params.reason.trim() : ''
        const amountKobo = Number(params.amount_kobo)
        if (!isUuid(txId) || reason.length < 5) {
          return jsonResponse({ error: 'Valid transaction_id and reason (5+ chars) are required.' }, 400, corsHeaders)
        }
        const { data: tx } = await service.from('payment_transactions').select('*').eq('id', txId).maybeSingle()
        if (!tx) return jsonResponse({ error: 'Transaction not found.' }, 404, corsHeaders)

        const { data: existingRefunds } = await service
          .from('payment_refunds')
          .select('amount_kobo, status')
          .eq('transaction_id', txId)
        const refundedSoFar = (existingRefunds ?? [])
          .filter((r: { status: string }) => ['pending', 'processing', 'processed', 'needs_approval'].includes(r.status))
          .reduce((sum: number, r: { amount_kobo: number }) => sum + (Number(r.amount_kobo) || 0), 0)

        const threshold = Number(Deno.env.get('PAYSTACK_HIGH_VALUE_REFUND_KOBO') ?? DEFAULT_HIGH_VALUE_REFUND_KOBO)
        const check = validateRefundRequest({
          transaction: tx,
          existingRefundedKobo: refundedSoFar,
          requestedAmountKobo: amountKobo,
          highValueThresholdKobo: Number.isFinite(threshold) ? threshold : DEFAULT_HIGH_VALUE_REFUND_KOBO,
        })
        if (!check.ok) return jsonResponse({ error: check.error }, 400, corsHeaders)

        if (check.requiresTwoPersonApproval) {
          const { data: approval } = await service.from('admin_approval_requests').insert({
            action_type: 'high_value_refund',
            target_resource: `transaction:${tx.reference}`,
            reason,
            requester_id: user.id,
            metadata: { transaction_id: txId, amount_kobo: amountKobo, currency: tx.currency },
          }).select('id').single()

          const { data: refundRow, error: refErr } = await service.from('payment_refunds').insert({
            transaction_id: txId,
            amount_kobo: amountKobo,
            currency: tx.currency,
            reason,
            status: 'needs_approval',
            initiated_by: user.id,
            approval_request_id: approval?.id ?? null,
          }).select('*').single()
          if (refErr) return jsonResponse({ error: 'An active refund already exists for this transaction.' }, 409, corsHeaders)

          await writeAudit(service, {
            actor_id: user.id,
            actor_email: user.email ?? null,
            actor_roles: access.roles,
            action,
            target_type: 'payment_refund',
            target_id: refundRow.id,
            outcome: 'success',
            reason,
            request_id: requestId,
            metadata: { amount_kobo: amountKobo, approval_required: true },
          })
          return jsonResponse({ refund: refundRow, approval_required: true }, 202, corsHeaders)
        }

        const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY')?.trim()
        let refundStatus = 'pending'
        let providerRef: string | null = null
        if (paystackSecret) {
          const psRes = await fetch('https://api.paystack.co/refund', {
            method: 'POST',
            headers: { Authorization: `Bearer ${paystackSecret}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ transaction: tx.reference, amount: amountKobo, customer_note: reason.slice(0, 200) }),
            signal: AbortSignal.timeout(15_000),
          })
          const psJson = await psRes.json().catch(() => null)
          if (!psRes.ok || !psJson?.status) {
            return jsonResponse({ error: psJson?.message || 'Paystack refund initiation failed.' }, 502, corsHeaders)
          }
          refundStatus = 'processing'
          providerRef = psJson.data?.id ? String(psJson.data.id) : null
        }

        const { data: refundRow, error: refErr } = await service.from('payment_refunds').insert({
          transaction_id: txId,
          amount_kobo: amountKobo,
          currency: tx.currency,
          reason,
          status: refundStatus,
          paystack_refund_reference: providerRef,
          initiated_by: user.id,
        }).select('*').single()
        if (refErr) return jsonResponse({ error: 'An active refund already exists for this transaction.' }, 409, corsHeaders)

        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'payment_refund',
          target_id: refundRow.id,
          outcome: 'success',
          reason,
          request_id: requestId,
          metadata: { amount_kobo: amountKobo, paystack_called: Boolean(paystackSecret) },
        })
        return jsonResponse({ refund: refundRow, approval_required: false }, 201, corsHeaders)
      }

      case 'analytics.overview': {
        const d30 = new Date(Date.now() - 30 * 86_400_000).toISOString()
        const [usageRes, agentsRes, convsRes, docsRes] = await Promise.all([
          service.from('ai_usage_events').select('feature, provider, model, total_tokens, status, estimated_cost_usd, latency_ms, created_at').gte('created_at', d30).limit(3000),
          service.from('agent_runs').select('agent_type, status, total_tokens, latency_ms, created_at').gte('created_at', d30).limit(2000),
          service.from('conversations').select('language, created_at').gte('created_at', d30).limit(2000),
          service.from('user_documents').select('mime_type, processing_status, created_at').gte('created_at', d30).limit(2000),
        ])

        const byFeature: Record<string, number> = {}
        const byLanguage: Record<string, number> = {}
        const byDocType: Record<string, number> = {}
        const byAgent: Record<string, number> = {}
        for (const r of usageRes.data ?? []) byFeature[r.feature] = (byFeature[r.feature] ?? 0) + 1
        for (const c of convsRes.data ?? []) byLanguage[c.language ?? 'en'] = (byLanguage[c.language ?? 'en'] ?? 0) + 1
        for (const d of docsRes.data ?? []) byDocType[d.mime_type] = (byDocType[d.mime_type] ?? 0) + 1
        for (const a of agentsRes.data ?? []) byAgent[a.agent_type] = (byAgent[a.agent_type] ?? 0) + 1

        return jsonResponse(
          {
            window_days: 30,
            by_feature: byFeature,
            by_language: byLanguage,
            by_doc_type: byDocType,
            by_agent: byAgent,
            totals: {
              ai_events: (usageRes.data ?? []).length,
              agent_runs: (agentsRes.data ?? []).length,
              conversations: (convsRes.data ?? []).length,
              documents: (docsRes.data ?? []).length,
            },
          },
          200,
          corsHeaders,
        )
      }

      case 'security.events.list': {
        const severity = typeof params.severity === 'string' ? params.severity : 'all'
        const status = typeof params.status === 'string' ? params.status : 'all'
        let query = service.from('security_events').select('*').order('created_at', { ascending: false }).limit(150)
        if (severity !== 'all') query = query.eq('severity', severity)
        if (status !== 'all') query = query.eq('investigation_status', status)
        const { data, error } = await query
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ events: data ?? [], mfa_enforced: mfaRequired }, 200, corsHeaders)
      }

      case 'security.events.update': {
        const id = params.id
        const status = typeof params.investigation_status === 'string' ? params.investigation_status : ''
        const notes = typeof params.resolution_notes === 'string' ? params.resolution_notes.slice(0, 1500) : null
        if (!isUuid(id) || !['open', 'investigating', 'resolved', 'false_positive'].includes(status)) {
          return jsonResponse({ error: 'Valid event id and investigation_status are required.' }, 400, corsHeaders)
        }
        const patch: Record<string, unknown> = {
          investigation_status: status,
          resolution_notes: notes,
          ...(status === 'resolved' || status === 'false_positive'
            ? { resolved_by: user.id, resolved_at: new Date().toISOString() }
            : {}),
        }
        const { data, error } = await service.from('security_events').update(patch).eq('id', id).select('*').single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'security_event',
          target_id: id,
          outcome: 'success',
          reason: notes,
          request_id: requestId,
        })
        return jsonResponse({ event: data }, 200, corsHeaders)
      }

      case 'audit.list': {
        const actionFilter = typeof params.action_filter === 'string' ? params.action_filter.trim() : ''
        const outcome = typeof params.outcome === 'string' ? params.outcome : 'all'
        let query = service.from('admin_audit_events').select('*').order('created_at', { ascending: false }).limit(200)
        if (outcome !== 'all') query = query.eq('outcome', outcome)
        if (actionFilter) query = query.ilike('action', `%${actionFilter}%`)
        const { data, error } = await query
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ events: data ?? [] }, 200, corsHeaders)
      }

      case 'support.list': {
        const { data, error } = await service
          .from('support_tickets')
          .select('*, support_ticket_messages(id, author_id, is_internal, body, created_at)')
          .order('created_at', { ascending: false })
          .limit(100)
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ tickets: data ?? [] }, 200, corsHeaders)
      }

      case 'support.create': {
        const subject = typeof params.subject === 'string' ? params.subject.trim() : ''
        const description = typeof params.description === 'string' ? params.description.trim() : ''
        const category = typeof params.category === 'string' ? params.category : 'general'
        const priority = typeof params.priority === 'string' ? params.priority : 'normal'
        const targetUserId = isUuid(params.user_id) ? params.user_id : null
        if (subject.length < 3 || description.length < 5) {
          return jsonResponse({ error: 'Subject (3+ chars) and description (5+ chars) are required.' }, 400, corsHeaders)
        }
        const { data, error } = await service
          .from('support_tickets')
          .insert({ user_id: targetUserId, subject, description, category, priority, assigned_to: user.id })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'support_ticket',
          target_id: data.id,
          outcome: 'success',
          request_id: requestId,
        })
        return jsonResponse({ ticket: data }, 201, corsHeaders)
      }

      case 'support.update': {
        const id = params.id
        if (!isUuid(id)) return jsonResponse({ error: 'Invalid ticket id' }, 400, corsHeaders)
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
        if (typeof params.status === 'string') patch.status = params.status
        if (typeof params.priority === 'string') patch.priority = params.priority
        const { data, error } = await service.from('support_tickets').update(patch).eq('id', id).select('*').single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'support_ticket',
          target_id: id,
          outcome: 'success',
          request_id: requestId,
          metadata: patch,
        })
        return jsonResponse({ ticket: data }, 200, corsHeaders)
      }

      case 'support.message': {
        const ticketId = params.ticket_id
        const bodyText = typeof params.body === 'string' ? params.body.trim() : ''
        if (!isUuid(ticketId) || bodyText.length < 1 || bodyText.length > 6000) {
          return jsonResponse({ error: 'Valid ticket_id and message body are required.' }, 400, corsHeaders)
        }
        const { data, error } = await service
          .from('support_ticket_messages')
          .insert({ ticket_id: ticketId, author_id: user.id, is_internal: params.is_internal !== false, body: bodyText })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ message: data }, 201, corsHeaders)
      }

      case 'notifications.broadcast': {
        const title = typeof params.title === 'string' ? params.title.trim() : ''
        const messageBody = typeof params.body === 'string' ? params.body.trim() : ''
        const category = typeof params.category === 'string' ? params.category : 'system'
        const confirm = params.confirm === true
        const targetUserId = isUuid(params.target_user_id) ? params.target_user_id : null
        if (!confirm || title.length < 3 || messageBody.length < 5) {
          return jsonResponse({ error: 'Title, body, and explicit confirmation (confirm=true) are required.' }, 400, corsHeaders)
        }

        let recipientIds: string[] = []
        if (targetUserId) {
          recipientIds = [targetUserId]
        } else {
          const { data: usersData, error: listErr } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 })
          if (listErr) return jsonResponse({ error: listErr.message }, 502, corsHeaders)
          recipientIds = (usersData.users ?? []).map((u) => u.id)
        }

        const safeRef = `admin_broadcast:${requestId}`
        const rows = recipientIds.map((uid) => ({
          user_id: uid,
          category: ['deadline', 'compliance', 'legislation', 'saved_search', 'document', 'system'].includes(category) ? category : 'system',
          title: title.slice(0, 180),
          body: messageBody.slice(0, 1000),
          source_ref: safeRef,
        }))

        if (rows.length > 0) {
          const { error: insErr } = await service.from('user_notifications').insert(rows)
          if (insErr) return jsonResponse({ error: insErr.message }, 400, corsHeaders)
        }
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'notification_broadcast',
          target_id: safeRef,
          outcome: 'success',
          reason: title,
          request_id: requestId,
          metadata: { recipients: rows.length, single_user: Boolean(targetUserId) },
        })
        return jsonResponse({ sent_count: rows.length, source_ref: safeRef }, 200, corsHeaders)
      }

      case 'notifications.recent': {
        const { data } = await service
          .from('admin_audit_events')
          .select('id, actor_email, reason, metadata, created_at')
          .eq('action', 'notifications.broadcast')
          .order('created_at', { ascending: false })
          .limit(30)
        return jsonResponse({ broadcasts: data ?? [] }, 200, corsHeaders)
      }

      case 'settings.list': {
        const { data } = await service.from('platform_settings').select('*').order('category').order('key')
        return jsonResponse({ settings: data ?? [] }, 200, corsHeaders)
      }

      case 'settings.update': {
        const key = typeof params.key === 'string' ? params.key.trim() : ''
        const check = validateSettingValue(key, params.value)
        if (!check.ok) return jsonResponse({ error: check.error }, 400, corsHeaders)
        const { data: prev } = await service.from('platform_settings').select('*').eq('key', key).maybeSingle()
        const { data, error } = await service
          .from('platform_settings')
          .update({ value: check.value, updated_by: user.id, updated_at: new Date().toISOString() })
          .eq('key', key)
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await recordSettingHistory(service, 'platform_setting', key, prev?.value, check.value, user.id, typeof params.reason === 'string' ? params.reason : null)
        invalidateRuntimeConfigCache()
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'platform_setting',
          target_id: key,
          outcome: 'success',
          reason: typeof params.reason === 'string' ? params.reason : null,
          request_id: requestId,
          metadata: { previous: prev?.value, next: check.value },
        })
        return jsonResponse({ setting: data }, 200, corsHeaders)
      }

      case 'settings.history': {
        const { data } = await service.from('admin_setting_history').select('*').order('created_at', { ascending: false }).limit(80)
        return jsonResponse({ history: data ?? [] }, 200, corsHeaders)
      }

      case 'flags.list': {
        const { data } = await service.from('feature_flags').select('*').order('category').order('key')
        return jsonResponse({ flags: data ?? [] }, 200, corsHeaders)
      }

      case 'flags.update': {
        const key = typeof params.key === 'string' ? params.key.trim() : ''
        if (typeof params.enabled !== 'boolean') {
          return jsonResponse({ error: 'enabled boolean is required.' }, 400, corsHeaders)
        }
        const { data: prev } = await service.from('feature_flags').select('*').eq('key', key).maybeSingle()
        if (!prev) return jsonResponse({ error: 'Feature flag not found' }, 404, corsHeaders)
        const { data, error } = await service
          .from('feature_flags')
          .update({
            enabled: params.enabled,
            rollout_notes: typeof params.rollout_notes === 'string' ? params.rollout_notes.slice(0, 300) : prev.rollout_notes,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          })
          .eq('key', key)
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await recordSettingHistory(service, 'feature_flag', key, { enabled: prev.enabled }, { enabled: data.enabled }, user.id, null)
        invalidateRuntimeConfigCache()
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'feature_flag',
          target_id: key,
          outcome: 'success',
          request_id: requestId,
          metadata: { enabled: data.enabled },
        })
        return jsonResponse({ flag: data }, 200, corsHeaders)
      }

      case 'integrations.status':
      case 'health.overview': {
        const dbStart = Date.now()
        const dbCheck = await service.from('admin_roles').select('id', { count: 'exact', head: true })
        const dbLatency = Date.now() - dbStart

        const stStart = Date.now()
        const bucketCheck = await service.storage.getBucket('user-documents')
        const stLatency = Date.now() - stStart

        const integrations = getIntegrationStatus({
          OPENROUTER_API_KEY: Deno.env.get('OPENROUTER_API_KEY'),
          GROQ_API_KEY: Deno.env.get('GROQ_API_KEY'),
          GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'),
          UNLIMITED_OCR_GATEWAY_URL: Deno.env.get('UNLIMITED_OCR_GATEWAY_URL'),
          UNLIMITED_OCR_GATEWAY_KEY: Deno.env.get('UNLIMITED_OCR_GATEWAY_KEY'),
          LAWS_AFRICA_API_TOKEN: Deno.env.get('LAWS_AFRICA_API_TOKEN'),
        })

        return jsonResponse(
          {
            database: { status: dbCheck.error ? 'error' : 'ok', latency_ms: dbLatency, error: dbCheck.error?.message ?? null },
            storage: {
              status: bucketCheck.error ? 'error' : 'ok',
              bucket: 'user-documents',
              public: bucketCheck.data?.public ?? null,
              latency_ms: stLatency,
              error: bucketCheck.error?.message ?? null,
            },
            integrations: {
              ...integrations,
              paystack: {
                id: 'paystack',
                providerName: 'Paystack Payments & Subscriptions',
                category: 'payments',
                servicePurpose: 'Server-verified subscription checkout, HMAC-SHA512 webhooks, and audited refunds',
                configured: Boolean(Deno.env.get('PAYSTACK_SECRET_KEY')?.trim()),
                zdrPolicy: 'No raw card PAN, CVV, PIN, or authorization tokens stored in LegaLens DB',
              },
            },
            external_monitoring: {
              apm_configured: Boolean(Deno.env.get('SENTRY_DSN')?.trim()),
              uptime_configured: Boolean(Deno.env.get('UPTIME_WEBHOOK_URL')?.trim()),
              note: Deno.env.get('SENTRY_DSN')?.trim()
                ? 'SENTRY_DSN is configured for PII-scrubbed error telemetry. Verify alerts directly in Sentry.'
                : 'Connect Sentry (SENTRY_DSN) and an external uptime probe (UPTIME_WEBHOOK_URL) for continuous alerting.',
            },
            checked_at: new Date().toISOString(),
          },
          200,
          corsHeaders,
        )
      }

      case 'privacy.list': {
        const { data, error } = await service.from('privacy_requests').select('*').order('created_at', { ascending: false }).limit(150)
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ requests: data ?? [] }, 200, corsHeaders)
      }

      case 'privacy.create': {
        const summary = typeof params.summary === 'string' ? params.summary.trim() : ''
        const reqType = typeof params.request_type === 'string' ? params.request_type : 'access'
        if (summary.length < 5) return jsonResponse({ error: 'Summary (5+ chars) is required.' }, 400, corsHeaders)
        const { data, error } = await service
          .from('privacy_requests')
          .insert({
            user_id: isUuid(params.user_id) ? params.user_id : null,
            requester_email: typeof params.requester_email === 'string' ? params.requester_email.trim().slice(0, 254) : null,
            request_type: reqType,
            summary,
            due_date: typeof params.due_date === 'string' && params.due_date ? params.due_date : null,
            assigned_to: user.id,
          })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'privacy_request',
          target_id: data.id,
          outcome: 'success',
          request_id: requestId,
        })
        return jsonResponse({ request: data }, 201, corsHeaders)
      }

      case 'privacy.update': {
        const id = params.id
        if (!isUuid(id)) return jsonResponse({ error: 'Invalid privacy request id' }, 400, corsHeaders)
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
        if (typeof params.status === 'string') {
          patch.status = params.status
          if (params.status === 'completed') patch.completed_at = new Date().toISOString()
        }
        if (typeof params.resolution_notes === 'string') patch.resolution_notes = params.resolution_notes.slice(0, 2000)
        const { data, error } = await service.from('privacy_requests').update(patch).eq('id', id).select('*').single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'privacy_request',
          target_id: id,
          outcome: 'success',
          request_id: requestId,
        })
        return jsonResponse({ request: data }, 200, corsHeaders)
      }

      case 'privacy.consents.summary': {
        const { data } = await service.from('user_consent_events').select('purpose, action, policy_version').limit(5000)
        const counts: Record<string, { granted: number; withdrawn: number }> = {}
        for (const r of data ?? []) {
          const cur = counts[r.purpose] ?? { granted: 0, withdrawn: 0 }
          if (r.action === 'granted') cur.granted += 1
          else cur.withdrawn += 1
          counts[r.purpose] = cur
        }
        return jsonResponse({ consents: counts, total_events: (data ?? []).length }, 200, corsHeaders)
      }

      case 'approvals.list': {
        const { data, error } = await service.from('admin_approval_requests').select('*').order('created_at', { ascending: false }).limit(100)
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ approvals: data ?? [] }, 200, corsHeaders)
      }

      case 'approvals.create': {
        const actionType = typeof params.action_type === 'string' ? params.action_type : ''
        const targetResource = typeof params.target_resource === 'string' ? params.target_resource.trim() : ''
        const reason = typeof params.reason === 'string' ? params.reason.trim() : ''
        if (targetResource.length < 2 || reason.length < 10) {
          return jsonResponse({ error: 'Valid action_type, target_resource, and reason (10+ chars) are required.' }, 400, corsHeaders)
        }
        const { data, error } = await service
          .from('admin_approval_requests')
          .insert({
            action_type: actionType,
            target_resource: targetResource,
            payload: sanitizeAuditMetadata(params.payload ?? {}),
            reason,
            requester_id: user.id,
          })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'approval_request',
          target_id: data.id,
          outcome: 'success',
          reason,
          request_id: requestId,
        })
        return jsonResponse({ approval: data }, 201, corsHeaders)
      }

      case 'approvals.decide': {
        const id = params.id
        const decision = params.decision === 'approved' ? 'approved' : params.decision === 'rejected' ? 'rejected' : ''
        const notes = typeof params.decision_notes === 'string' ? params.decision_notes.trim().slice(0, 1000) : ''
        if (!isUuid(id) || !decision) {
          return jsonResponse({ error: 'Valid id and decision ("approved"|"rejected") are required.' }, 400, corsHeaders)
        }
        const { data: existing } = await service.from('admin_approval_requests').select('*').eq('id', id).maybeSingle()
        if (!existing) return jsonResponse({ error: 'Approval request not found' }, 404, corsHeaders)

        const check = canDecideApproval({
          requesterId: existing.requester_id,
          approverId: user.id,
          currentStatus: existing.status,
        })
        if (!check.ok) return jsonResponse({ error: check.error }, 403, corsHeaders)

        const { data, error } = await service
          .from('admin_approval_requests')
          .update({ status: decision, approver_id: user.id, decision_notes: notes || null, decided_at: new Date().toISOString() })
          .eq('id', id)
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'approval_request',
          target_id: id,
          outcome: 'success',
          reason: notes || decision,
          request_id: requestId,
          metadata: { decision, action_type: existing.action_type },
        })
        return jsonResponse({ approval: data }, 200, corsHeaders)
      }

      case 'backups.list': {
        const { data, error } = await service.from('backup_verification_logs').select('*').order('verified_at', { ascending: false }).limit(50)
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        return jsonResponse({ logs: data ?? [] }, 200, corsHeaders)
      }

      case 'backups.record': {
        const label = typeof params.backup_label === 'string' ? params.backup_label.trim() : ''
        const status = typeof params.status === 'string' ? params.status : 'verified'
        if (label.length < 2) return jsonResponse({ error: 'backup_label is required.' }, 400, corsHeaders)
        const { data, error } = await service
          .from('backup_verification_logs')
          .insert({
            backup_label: label,
            backup_type: typeof params.backup_type === 'string' ? params.backup_type : 'scheduled',
            status,
            rpo_minutes: typeof params.rpo_minutes === 'number' ? Math.max(0, Math.floor(params.rpo_minutes)) : null,
            rto_minutes: typeof params.rto_minutes === 'number' ? Math.max(0, Math.floor(params.rto_minutes)) : null,
            notes: typeof params.notes === 'string' ? params.notes.slice(0, 1000) : null,
            recorded_by: user.id,
          })
          .select('*')
          .single()
        if (error) return jsonResponse({ error: error.message }, 400, corsHeaders)
        await writeAudit(service, {
          actor_id: user.id,
          actor_email: user.email ?? null,
          actor_roles: access.roles,
          action,
          target_type: 'backup_verification',
          target_id: data.id,
          outcome: 'success',
          reason: label,
          request_id: requestId,
        })
        return jsonResponse({ log: data }, 201, corsHeaders)
      }

      default:
        return jsonResponse({ error: `Unhandled action: ${action}` }, 400, corsHeaders)
    }
  } catch (err) {
    console.error(`Admin action ${action} failed:`, err instanceof Error ? err.message : 'unknown')
    return jsonResponse({ error: 'Administrative operation failed. Check server logs.' }, 500, corsHeaders)
  }
})
