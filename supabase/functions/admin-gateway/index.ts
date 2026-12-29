// Supabase Edge Function: POST /functions/v1/admin-gateway
// Multi-layer Super Admin Secure Access Gateway backend.
// Configured with verify_jwt = false because puzzle.create / puzzle.verify run pre-auth;
// every post-puzzle action strictly verifies the Supabase Bearer JWT + active admin role.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import { enforceRateLimit, readBoundedJson } from '../_shared/rate-limit.mjs'
import { extractJwtAal, maskIp } from '../admin/logic.mjs'
import {
  DEFAULT_GATEWAY_SESSION_TTL_MINUTES,
  EMAIL_OTP_RESEND_COOLDOWN_MS,
  EMAIL_OTP_TTL_MS,
  evaluateProgressiveLockout,
  generateEmailOtpCode,
  generateOpaqueSessionToken,
  generateRecoveryCodes,
  generateSecurityChallenge,
  hashPuzzleAnswer,
  hashSecretVerifier,
  normalizeRecoveryCode,
  normalizeSecurityAnswer,
  RECOVERY_SCRYPT_PARAMS,
  sanitizeGatewayLogMeta,
  sha256Hex,
  signGatewayPayload,
  STAGE_TOKEN_TTL_MS,
  validateSecurityQuestionInput,
  verifyGatewayPayload,
  verifyPuzzleAnswer,
  verifySecretVerifier,
} from '../_shared/admin-gateway.mjs'

const PUZZLE_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()
const USER_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()

function json(body: unknown, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store, max-age=0',
    },
  })
}

function getSigningSecret(): string {
  const configured = Deno.env.get('ADMIN_GATEWAY_SECRET')?.trim()
  if (configured && configured.length >= 16) return configured
  // Derive isolated signing secret from service role key if dedicated secret is unset.
  const srv = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() ?? ''
  return sha256Hex(`legalens:admin-gateway:${srv}`)
}

function isSimpleRateLimited(map: Map<string, { count: number; resetAt: number }>, key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const cur = map.get(key)
  if (!cur || now >= cur.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs })
    return false
  }
  if (cur.count >= max) return true
  cur.count += 1
  return false
}

// deno-lint-ignore no-explicit-any
async function logGatewayEvent(service: any, entry: {
  severity: 'low' | 'medium' | 'high' | 'critical'
  event_type: string
  actor_id?: string | null
  target_resource: string
  source_ip_masked: string | null
  action_attempted: string
  outcome: 'blocked' | 'detected' | 'allowed' | 'failed'
  metadata?: Record<string, unknown>
}) {
  try {
    await service.from('security_events').insert({
      severity: entry.severity,
      event_type: entry.event_type,
      actor_id: entry.actor_id ?? null,
      target_resource: entry.target_resource,
      source_ip_masked: entry.source_ip_masked,
      action_attempted: entry.action_attempted,
      outcome: entry.outcome,
      metadata: sanitizeGatewayLogMeta(entry.metadata ?? {}),
    })
  } catch {
    // Non-fatal
  }
}

// deno-lint-ignore no-explicit-any
async function loadActiveAdminRoles(service: any, userId: string): Promise<string[]> {
  const { data, error } = await service
    .from('admin_user_roles')
    .select('expires_at, admin_roles(key)')
    .eq('user_id', userId)
    .is('revoked_at', null)
  if (error || !Array.isArray(data)) return []
  const now = Date.now()
  const roles = new Set<string>()
  for (const row of data) {
    if (row.expires_at && Date.parse(String(row.expires_at)) <= now) continue
    const rel = row.admin_roles as { key?: string } | { key?: string }[] | null
    const roleObj = Array.isArray(rel) ? rel[0] : rel
    if (roleObj?.key) roles.add(roleObj.key)
  }
  return [...roles].sort()
}

// deno-lint-ignore no-explicit-any
async function readPolicy(service: any, key: string, fallback: unknown): Promise<unknown> {
  try {
    const { data } = await service.from('platform_settings').select('value').eq('key', key).maybeSingle()
    return data?.value !== undefined ? data.value : fallback
  } catch {
    return fallback
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, 'POST, OPTIONS')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405, corsHeaders)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return json({ error: 'Gateway configuration missing' }, 503, corsHeaders)
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const signingSecret = getSigningSecret()
  const ipMasked = maskIp(req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip'))
  const ipHash = sha256Hex(ipMasked ?? 'unknown')
  const uaHash = sha256Hex(req.headers.get('user-agent') ?? 'unknown')

  const parsed = await readBoundedJson(req, 16_000)
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status, corsHeaders)
  const body = parsed.data as { action?: string; params?: Record<string, unknown> }
  const action = typeof body.action === 'string' ? body.action.trim() : ''
  const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {}

  // ---- PRE-AUTH STAGE 1: DYNAMIC SECURITY PUZZLE ----
  if (action === 'puzzle.create') {
    if (isSimpleRateLimited(PUZZLE_RATE_BUCKETS, `create:${ipHash}`, 15, 60_000)) {
      return json({ error: 'Too many challenge requests. Please wait a minute.' }, 429, corsHeaders)
    }
    const preferredKind = typeof params.kind === 'string' ? params.kind : null
    const challenge = generateSecurityChallenge(preferredKind)
    const answerHash = hashPuzzleAnswer(challenge.id, challenge.answerNormalized, signingSecret)

    const { data, error } = await service
      .from('admin_gateway_challenges')
      .insert({
        challenge_type: challenge.kind,
        answer_hash: answerHash,
        ip_hash: ipHash,
        max_attempts: 5,
        expires_at: challenge.expiresAt,
      })
      .select('id')
      .single()

    if (error || !data) return json({ error: 'Unable to create security challenge.' }, 500, corsHeaders)

    // Store hash bound to DB row UUID so puzzle.verify validates exact row ID.
    const boundHash = hashPuzzleAnswer(data.id, challenge.answerNormalized, signingSecret)
    await service.from('admin_gateway_challenges').update({ answer_hash: boundHash }).eq('id', data.id)

    return json({
      challenge_id: data.id,
      kind: challenge.kind,
      prompt: challenge.prompt,
      hint: challenge.hint,
      options: challenge.options,
      expires_at: challenge.expiresAt,
    }, 200, corsHeaders)
  }

  if (action === 'puzzle.verify') {
    if (isSimpleRateLimited(PUZZLE_RATE_BUCKETS, `verify:${ipHash}`, 20, 60_000)) {
      return json({ error: 'Too many verification attempts. Please wait a minute.' }, 429, corsHeaders)
    }
    const challengeId = typeof params.challenge_id === 'string' ? params.challenge_id.trim() : ''
    const answer = typeof params.answer === 'string' ? params.answer : ''
    if (!challengeId || !answer.trim()) {
      return json({ error: 'Challenge ID and answer are required.' }, 400, corsHeaders)
    }

    const { data: row } = await service
      .from('admin_gateway_challenges')
      .select('*')
      .eq('id', challengeId)
      .maybeSingle()

    if (!row || row.consumed_at) {
      return json({ error: 'Challenge is invalid or already used. Request a new challenge.' }, 400, corsHeaders)
    }
    if (Date.parse(String(row.expires_at)) <= Date.now()) {
      return json({ error: 'Challenge expired. Request a new challenge.' }, 400, corsHeaders)
    }
    if (row.attempts >= row.max_attempts) {
      await logGatewayEvent(service, {
        severity: 'medium',
        event_type: 'admin_gateway_puzzle_exhausted',
        target_resource: 'admin-gateway:puzzle',
        source_ip_masked: ipMasked,
        action_attempted: action,
        outcome: 'blocked',
      })
      return json({ error: 'Maximum attempts reached for this challenge. Request a new one.' }, 429, corsHeaders)
    }

    const ok = verifyPuzzleAnswer(row.id, answer, row.answer_hash, signingSecret)
    if (!ok) {
      const nextAttempts = row.attempts + 1
      await service.from('admin_gateway_challenges').update({ attempts: nextAttempts }).eq('id', row.id)
      if (nextAttempts >= 3) {
        await logGatewayEvent(service, {
          severity: 'low',
          event_type: 'admin_gateway_puzzle_failed',
          target_resource: 'admin-gateway:puzzle',
          source_ip_masked: ipMasked,
          action_attempted: action,
          outcome: 'failed',
          metadata: { attempts: nextAttempts },
        })
      }
      return json({
        error: 'Incorrect response. Please try again.',
        attempts_remaining: Math.max(0, row.max_attempts - nextAttempts),
      }, 400, corsHeaders)
    }

    await service
      .from('admin_gateway_challenges')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', row.id)

    const now = Date.now()
    const puzzleToken = signGatewayPayload(
      { stage: 'puzzle', cid: row.id, iph: ipHash, iat: now, exp: now + STAGE_TOKEN_TTL_MS },
      signingSecret,
    )
    return json({ verified: true, puzzle_token: puzzleToken, expires_at: new Date(now + STAGE_TOKEN_TTL_MS).toISOString() }, 200, corsHeaders)
  }

  // ---- AUTHENTICATED STAGES (Require valid Supabase JWT + active admin role) ----
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Missing Authorization header' }, 401, corsHeaders)
  const bearerToken = authHeader.slice('Bearer '.length).trim()

  const caller = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: { user }, error: authError } = await caller.auth.getUser()
  if (authError || !user) return json({ error: 'Unauthorized' }, 401, corsHeaders)

  if (action === 'session.revoke') {
    const rawTok = typeof params.session_token === 'string' ? params.session_token.trim() : ''
    if (rawTok) {
      await service
        .from('admin_gateway_sessions')
        .update({ revoked_at: new Date().toISOString(), revoke_reason: 'user_logout' })
        .eq('token_hash', sha256Hex(rawTok))
        .eq('user_id', user.id)
    }
    return json({ revoked: true }, 200, corsHeaders)
  }

  // Reject banned / suspended accounts immediately.
  if (user.banned_until && Date.parse(user.banned_until) > Date.now()) {
    await logGatewayEvent(service, {
      severity: 'high',
      event_type: 'admin_gateway_suspended_user_attempt',
      actor_id: user.id,
      target_resource: 'admin-gateway',
      source_ip_masked: ipMasked,
      action_attempted: action,
      outcome: 'blocked',
    })
    return json({ error: 'Administrative access denied.' }, 403, corsHeaders)
  }

  const roles = await loadActiveAdminRoles(service, user.id)
  if (roles.length === 0) {
    await logGatewayEvent(service, {
      severity: 'high',
      event_type: 'unauthorized_admin_gateway_attempt',
      actor_id: user.id,
      target_resource: 'admin-gateway',
      source_ip_masked: ipMasked,
      action_attempted: action,
      outcome: 'blocked',
    })
    // Generic message to prevent confirming/denying admin role details.
    return json({ error: 'Administrative access denied.' }, 403, corsHeaders)
  }

  const rl = await enforceRateLimit(service, user.id, 'admin_gateway', { maxRequests: 40, windowSeconds: 60 }, USER_RATE_BUCKETS)
  if (!rl.allowed) return json({ error: 'Too many requests. Please wait a moment.' }, 429, corsHeaders)

  const aal = extractJwtAal(bearerToken)
  const puzzleTok = verifyGatewayPayload(typeof params.puzzle_token === 'string' ? params.puzzle_token : '', signingSecret)
  if (!puzzleTok || puzzleTok.stage !== 'puzzle') {
    return json({ error: 'Security challenge verification required.', code: 'puzzle_required' }, 403, corsHeaders)
  }

  if (action === 'auth.status') {
    const [qRes, recRes, allowOtp] = await Promise.all([
      service.from('admin_security_questions').select('question_prompt, locked_until').eq('user_id', user.id).maybeSingle(),
      service.from('admin_recovery_codes').select('id', { count: 'exact', head: true }).eq('user_id', user.id).is('used_at', null).is('revoked_at', null),
      readPolicy(service, 'admin_allow_email_otp', false),
    ])
    return json({
      roles,
      aal,
      needs_question_setup: !qRes.data,
      enrolled_question: qRes.data?.question_prompt ?? null,
      question_locked_until: qRes.data?.locked_until && Date.parse(qRes.data.locked_until) > Date.now()
        ? qRes.data.locked_until
        : null,
      email_otp_allowed: allowOtp === true,
      has_recovery_codes: (recRes.count ?? 0) > 0,
      email_verified: Boolean(user.email_confirmed_at),
    }, 200, corsHeaders)
  }

  if (action === 'question.enroll') {
    const { data: existing } = await service
      .from('admin_security_questions')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()

    // Changing an existing security question requires verified MFA (aal2).
    if (existing && aal !== 'aal2') {
      return json({ error: 'MFA verification (TOTP) is required to change your security question.' }, 403, corsHeaders)
    }

    const validation = validateSecurityQuestionInput(params.question_prompt, params.answer)
    if (!validation.ok) return json({ error: validation.error }, 400, corsHeaders)

    const answerHash = hashSecretVerifier(validation.normalizedAnswer)
    const nowIso = new Date().toISOString()
    const { error } = await service.from('admin_security_questions').upsert({
      user_id: user.id,
      question_prompt: validation.questionPrompt,
      answer_hash: answerHash,
      failed_attempts: 0,
      locked_until: null,
      updated_at: nowIso,
    })
    if (error) return json({ error: 'Unable to save security question.' }, 500, corsHeaders)

    await service.from('admin_audit_events').insert({
      actor_id: user.id,
      actor_email: user.email ?? null,
      actor_roles: roles,
      action: existing ? 'gateway.question.updated' : 'gateway.question.enrolled',
      target_type: 'admin_security_question',
      target_id: user.id,
      outcome: 'success',
    })

    const now = Date.now()
    const questionToken = signGatewayPayload(
      { stage: 'question', uid: user.id, iat: now, exp: now + STAGE_TOKEN_TTL_MS },
      signingSecret,
    )
    return json({ enrolled: true, question_token: questionToken }, 200, corsHeaders)
  }

  if (action === 'question.verify') {
    const { data: qRow } = await service
      .from('admin_security_questions')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle()
    if (!qRow) return json({ error: 'Security question is not enrolled yet.', code: 'question_not_enrolled' }, 400, corsHeaders)

    if (qRow.locked_until && Date.parse(qRow.locked_until) > Date.now()) {
      return json({
        error: 'Security question temporarily locked due to repeated failed attempts.',
        locked_until: qRow.locked_until,
      }, 429, corsHeaders)
    }

    const normalized = normalizeSecurityAnswer(params.answer)
    const valid = verifySecretVerifier(normalized, qRow.answer_hash)
    if (!valid) {
      const nextFails = (qRow.failed_attempts ?? 0) + 1
      const lock = evaluateProgressiveLockout({ failedAttempts: nextFails, maxBeforeLockout: 5, baseLockoutSeconds: 300 })
      await service
        .from('admin_security_questions')
        .update({ failed_attempts: nextFails, locked_until: lock.lockedUntil, updated_at: new Date().toISOString() })
        .eq('user_id', user.id)
      await logGatewayEvent(service, {
        severity: lock.locked ? 'high' : 'medium',
        event_type: 'admin_gateway_question_failed',
        actor_id: user.id,
        target_resource: 'admin-gateway:question',
        source_ip_masked: ipMasked,
        action_attempted: action,
        outcome: lock.locked ? 'blocked' : 'failed',
        metadata: { failed_attempts: nextFails, locked: lock.locked },
      })
      return json({
        error: lock.locked
          ? 'Too many incorrect answers. Temporarily locked for your protection.'
          : 'Incorrect security answer.',
        locked_until: lock.lockedUntil,
      }, lock.locked ? 429 : 400, corsHeaders)
    }

    await service
      .from('admin_security_questions')
      .update({ failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() })
      .eq('user_id', user.id)
    const now = Date.now()
    const questionToken = signGatewayPayload(
      { stage: 'question', uid: user.id, iat: now, exp: now + STAGE_TOKEN_TTL_MS },
      signingSecret,
    )
    return json({ verified: true, question_token: questionToken }, 200, corsHeaders)
  }

  // Remaining actions require valid question_token bound to this user (except recovery.generate on aal2).
  const questionTok = verifyGatewayPayload(typeof params.question_token === 'string' ? params.question_token : '', signingSecret)
  if (action !== 'recovery.generate' && (!questionTok || questionTok.stage !== 'question' || questionTok.uid !== user.id)) {
    return json({ error: 'Security question verification required.', code: 'question_required' }, 403, corsHeaders)
  }

  if (action === 'otp.send') {
    const allowOtp = await readPolicy(service, 'admin_allow_email_otp', false)
    if (allowOtp !== true) {
      return json({ error: 'Email OTP fallback is disabled by administrator policy. Use your authenticator app.' }, 403, corsHeaders)
    }
    if (!user.email || !user.email_confirmed_at) {
      return json({ error: 'A verified administrator email is required for email OTP.' }, 400, corsHeaders)
    }
    const resendKey = Deno.env.get('RESEND_API_KEY')?.trim()
    const fromEmail = Deno.env.get('ADMIN_OTP_FROM_EMAIL')?.trim()
    if (!resendKey || !fromEmail) {
      return json({ error: 'Email OTP delivery provider is not configured on the server.' }, 503, corsHeaders)
    }

    const { data: recentOtp } = await service
      .from('admin_email_otps')
      .select('created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (recentOtp && Date.now() - Date.parse(recentOtp.created_at) < EMAIL_OTP_RESEND_COOLDOWN_MS) {
      return json({ error: 'Please wait 60 seconds before requesting another email code.' }, 429, corsHeaders)
    }

    // Invalidate all older unused OTPs before issuing a new single-use code.
    const nowIso = new Date().toISOString()
    await service
      .from('admin_email_otps')
      .update({ invalidated_at: nowIso })
      .eq('user_id', user.id)
      .is('used_at', null)
      .is('invalidated_at', null)

    const code = generateEmailOtpCode()
    const codeHash = hashSecretVerifier(code)
    const expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MS).toISOString()

    await service.from('admin_email_otps').insert({
      user_id: user.id,
      code_hash: codeHash,
      max_attempts: 5,
      expires_at: expiresAt,
    })

    const mailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: fromEmail,
        to: [user.email],
        subject: 'LegaLens Super Admin Verification Code',
        text: `Your single-use LegaLens Super Admin verification code is ${code}. It expires in 5 minutes. Never share this code with anyone.`,
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!mailRes.ok) {
      return json({ error: 'Unable to send verification email right now.' }, 502, corsHeaders)
    }
    return json({ sent: true, expires_at: expiresAt, cooldown_seconds: 60 }, 200, corsHeaders)
  }

  if (action === 'otp.verify') {
    const code = typeof params.code === 'string' ? params.code.replace(/\D/g, '') : ''
    if (code.length !== 6) return json({ error: 'Enter the 6-digit verification code.' }, 400, corsHeaders)

    const { data: otpRow } = await service
      .from('admin_email_otps')
      .select('*')
      .eq('user_id', user.id)
      .is('used_at', null)
      .is('invalidated_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!otpRow) return json({ error: 'No active email code found. Request a new code.' }, 400, corsHeaders)
    if (Date.parse(otpRow.expires_at) <= Date.now()) {
      return json({ error: 'Code expired. Request a new email code.' }, 400, corsHeaders)
    }
    if (otpRow.attempts >= otpRow.max_attempts) {
      return json({ error: 'Too many attempts for this code. Request a new code.' }, 429, corsHeaders)
    }

    if (!verifySecretVerifier(code, otpRow.code_hash)) {
      await service.from('admin_email_otps').update({ attempts: otpRow.attempts + 1 }).eq('id', otpRow.id)
      await logGatewayEvent(service, {
        severity: 'medium',
        event_type: 'admin_gateway_email_otp_failed',
        actor_id: user.id,
        target_resource: 'admin-gateway:email_otp',
        source_ip_masked: ipMasked,
        action_attempted: action,
        outcome: 'failed',
      })
      return json({ error: 'Incorrect email verification code.' }, 400, corsHeaders)
    }

    await service.from('admin_email_otps').update({ used_at: new Date().toISOString() }).eq('id', otpRow.id)
    const now = Date.now()
    const mfaProof = signGatewayPayload(
      { stage: 'mfa', method: 'email_otp', uid: user.id, iat: now, exp: now + STAGE_TOKEN_TTL_MS },
      signingSecret,
    )
    return json({ verified: true, mfa_proof: mfaProof }, 200, corsHeaders)
  }

  if (action === 'recovery.generate') {
    if (aal !== 'aal2') {
      return json({ error: 'Verified TOTP MFA (aal2) is required to generate recovery codes.' }, 403, corsHeaders)
    }
    await service
      .from('admin_recovery_codes')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .is('used_at', null)
      .is('revoked_at', null)

    const batchId = crypto.randomUUID()
    const codes = generateRecoveryCodes(10)
    const inserts = codes.map((c) => ({
      user_id: user.id,
      code_hash: hashSecretVerifier(normalizeRecoveryCode(c), RECOVERY_SCRYPT_PARAMS),
      batch_id: batchId,
    }))
    const { error } = await service.from('admin_recovery_codes').insert(inserts)
    if (error) return json({ error: 'Unable to generate recovery codes.' }, 500, corsHeaders)

    await service.from('admin_audit_events').insert({
      actor_id: user.id,
      actor_email: user.email ?? null,
      actor_roles: roles,
      action: 'gateway.recovery_codes.generated',
      target_type: 'admin_recovery_codes',
      target_id: batchId,
      outcome: 'success',
    })
    // Plaintext recovery codes returned strictly ONCE upon generation.
    return json({ recovery_codes: codes, batch_id: batchId }, 200, corsHeaders)
  }

  if (action === 'session.finalize') {
    const mfaMethod = typeof params.mfa_method === 'string' ? params.mfa_method : 'totp'
    let needsMfaReenroll = false

    if (mfaMethod === 'totp') {
      if (aal !== 'aal2') {
        return json({ error: 'TOTP authenticator verification (aal2) is required.' }, 403, corsHeaders)
      }
    } else if (mfaMethod === 'email_otp') {
      const allowOtp = await readPolicy(service, 'admin_allow_email_otp', false)
      const proof = verifyGatewayPayload(typeof params.mfa_proof === 'string' ? params.mfa_proof : '', signingSecret)
      if (allowOtp !== true || !proof || proof.stage !== 'mfa' || proof.method !== 'email_otp' || proof.uid !== user.id) {
        return json({ error: 'Valid email OTP proof is required.' }, 403, corsHeaders)
      }
    } else if (mfaMethod === 'recovery_code') {
      const norm = normalizeRecoveryCode(params.recovery_code)
      if (norm.length < 10) return json({ error: 'Enter a valid recovery code.' }, 400, corsHeaders)
      const { data: candidates } = await service
        .from('admin_recovery_codes')
        .select('id, code_hash')
        .eq('user_id', user.id)
        .is('used_at', null)
        .is('revoked_at', null)
        .limit(20)

      const matched = (candidates ?? []).find((c: { id: string; code_hash: string }) =>
        verifySecretVerifier(norm, c.code_hash)
      )
      if (!matched) {
        await logGatewayEvent(service, {
          severity: 'high',
          event_type: 'admin_gateway_recovery_code_failed',
          actor_id: user.id,
          target_resource: 'admin-gateway:recovery_code',
          source_ip_masked: ipMasked,
          action_attempted: action,
          outcome: 'failed',
        })
        return json({ error: 'Invalid or already used recovery code.' }, 400, corsHeaders)
      }
      await service.from('admin_recovery_codes').update({ used_at: new Date().toISOString() }).eq('id', matched.id)
      needsMfaReenroll = true
      await logGatewayEvent(service, {
        severity: 'high',
        event_type: 'admin_gateway_recovery_code_used',
        actor_id: user.id,
        target_resource: 'admin-gateway:recovery_code',
        source_ip_masked: ipMasked,
        action_attempted: action,
        outcome: 'allowed',
      })
    } else {
      return json({ error: 'Unsupported MFA verification method.' }, 400, corsHeaders)
    }

    const ttlMinutesRaw = Number(await readPolicy(service, 'admin_gateway_session_ttl_minutes', DEFAULT_GATEWAY_SESSION_TTL_MINUTES))
    const ttlMinutes = Number.isFinite(ttlMinutesRaw) ? Math.min(480, Math.max(15, Math.floor(ttlMinutesRaw))) : DEFAULT_GATEWAY_SESSION_TTL_MINUTES
    const now = Date.now()
    const nowIso = new Date(now).toISOString()
    const expiresAt = new Date(now + ttlMinutes * 60_000).toISOString()
    const sessionToken = generateOpaqueSessionToken()
    const tokenHash = sha256Hex(sessionToken)

    const { data: sessionRow, error: sessErr } = await service
      .from('admin_gateway_sessions')
      .insert({
        token_hash: tokenHash,
        user_id: user.id,
        puzzle_verified_at: new Date(Number(puzzleTok.iat) || now).toISOString(),
        password_verified_at: nowIso,
        question_verified_at: new Date(Number(questionTok.iat) || now).toISOString(),
        mfa_verified_at: nowIso,
        mfa_method: mfaMethod,
        ip_masked: ipMasked,
        user_agent_hash: uaHash,
        last_activity_at: nowIso,
        expires_at: expiresAt,
      })
      .select('id')
      .single()

    if (sessErr || !sessionRow) {
      return json({ error: 'Unable to create verified administrative session.' }, 500, corsHeaders)
    }

    await service.from('admin_audit_events').insert({
      actor_id: user.id,
      actor_email: user.email ?? null,
      actor_roles: roles,
      action: 'gateway.session.created',
      target_type: 'admin_gateway_session',
      target_id: sessionRow.id,
      outcome: 'success',
      metadata: { mfa_method: mfaMethod, expires_at: expiresAt },
    })

    return json({
      session_id: sessionRow.id,
      session_token: sessionToken,
      mfa_method: mfaMethod,
      expires_at: expiresAt,
      needs_mfa_reenroll: needsMfaReenroll,
    }, 200, corsHeaders)
  }

  return json({ error: `Unknown gateway action: ${action || '(empty)'}` }, 400, corsHeaders)
  } catch (err) {
    console.error('[admin-gateway] unhandled error:', err instanceof Error ? `${err.name}: ${err.message}` : 'unknown')
    return json({ error: 'Security gateway encountered an internal error. Please retry.' }, 500, corsHeaders)
  }
})
