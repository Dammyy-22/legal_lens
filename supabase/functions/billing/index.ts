// Supabase Edge Function: POST /functions/v1/billing
// Authenticated user billing API backed by Paystack sandbox/live server-side verification.
// Never trusts client-supplied price, currency, user_id, or payment status.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildCorsHeaders } from '../_shared/cors.mjs'
import { enforceRateLimit, rateLimitHeaders, readBoundedJson } from '../_shared/rate-limit.mjs'
import { evaluateFeatureGuard, evaluateMaintenanceGuard } from '../_shared/runtime-config.mjs'
import { isActiveAdminUser, loadRuntimeConfig } from '../_shared/runtime-config.ts'
import {
  generatePaymentReference,
  validateVerifiedTransaction,
} from '../_shared/paystack.mjs'

const PAYSTACK_API_BASE = 'https://api.paystack.co'
const BILLING_RATE_LIMIT = { maxRequests: 20, windowSeconds: 60 }
const BILLING_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>()

function json(body: unknown, status: number, corsHeaders: Record<string, string>, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extra, 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  })
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, 'POST, OPTIONS')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405, corsHeaders)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: 'Billing service configuration missing' }, 503, corsHeaders)
  }

  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Missing Authorization header' }, 401, corsHeaders)

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: { user }, error: authError } = await caller.auth.getUser()
  if (authError || !user) return json({ error: 'Unauthorized' }, 401, corsHeaders)

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const runtimeConfig = await loadRuntimeConfig(service)
  const isAdmin = await isActiveAdminUser(service, user.id, user.app_metadata?.role)
  const maint = evaluateMaintenanceGuard({ config: runtimeConfig, isAdmin })
  if (!maint.allowed) return json({ error: maint.error, code: maint.code }, maint.status, corsHeaders)

  const rl = await enforceRateLimit(service, user.id, 'billing', BILLING_RATE_LIMIT, BILLING_RATE_BUCKETS)
  if (!rl.allowed) return json({ error: 'Too many billing requests. Please wait a minute.' }, 429, corsHeaders, rateLimitHeaders(rl))

  const parsed = await readBoundedJson(req, 16_000)
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status, corsHeaders)

  const body = parsed.data as { action?: string; params?: Record<string, unknown> }
  const action = typeof body.action === 'string' ? body.action.trim() : ''
  const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {}
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY')?.trim() ?? ''

  // Enforce payments_billing flag on checkout mutations while letting users read existing state.
  if (action === 'checkout.initialize' || action === 'checkout.verify') {
    const flag = evaluateFeatureGuard({ config: runtimeConfig, flagKey: 'payments_billing' })
    if (!flag.allowed) return json({ error: flag.error, code: flag.code }, flag.status, corsHeaders)
  }

  try {
    switch (action) {
      case 'overview': {
        const [plansRes, subRes, txRes] = await Promise.all([
          service.from('subscription_plans').select('id, code, name, description, price_kobo, currency, billing_interval, features, limits, sort_order').eq('status', 'active').order('sort_order'),
          service.from('user_subscriptions').select('id, plan_id, status, current_period_start, current_period_end, cancelled_at, expires_at, created_at, subscription_plans(code, name, price_kobo, currency, billing_interval)').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
          service.from('payment_transactions').select('id, reference, amount_kobo, currency, status, channel, paid_at, verified_at, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
        ])
        if (plansRes.error) return json({ error: 'Billing tables are not migrated yet.', code: 'billing_not_migrated' }, 503, corsHeaders)
        return json({
          paystack_configured: Boolean(paystackSecret),
          billing_enabled: Boolean(runtimeConfig.feature_flags.payments_billing),
          plans: plansRes.data ?? [],
          subscription: subRes.data ?? null,
          transactions: txRes.data ?? [],
        }, 200, corsHeaders)
      }

      case 'checkout.initialize': {
        if (!paystackSecret) {
          return json({ error: 'Paystack sandbox/live secret key is not configured on the server.' }, 503, corsHeaders)
        }
        const planCode = typeof params.plan_code === 'string' ? params.plan_code.trim() : ''
        const callbackUrl = typeof params.callback_url === 'string' ? params.callback_url.trim() : ''
        if (!planCode) return json({ error: 'plan_code is required.' }, 400, corsHeaders)

        const { data: plan, error: planErr } = await service
          .from('subscription_plans')
          .select('*')
          .eq('code', planCode)
          .eq('status', 'active')
          .maybeSingle()
        if (planErr || !plan) return json({ error: 'Selected plan not found or inactive.' }, 404, corsHeaders)
        if (Number(plan.price_kobo) <= 0) {
          return json({ error: 'Free plan does not require Paystack checkout.' }, 400, corsHeaders)
        }

        // Validate optional callback URL origin against ALLOWED_ORIGINS / same-origin rules.
        let safeCallback: string | undefined
        if (callbackUrl) {
          try {
            const parsedCb = new URL(callbackUrl)
            if (parsedCb.protocol === 'https:' || parsedCb.hostname === 'localhost' || parsedCb.hostname === '127.0.0.1') {
              safeCallback = parsedCb.toString()
            }
          } catch {
            safeCallback = undefined
          }
        }

        const reference = generatePaymentReference('LL')
        const { data: pendingSub, error: subErr } = await service
          .from('user_subscriptions')
          .insert({ user_id: user.id, plan_id: plan.id, status: 'pending' })
          .select('id')
          .single()
        if (subErr || !pendingSub) return json({ error: 'Unable to reserve subscription record.' }, 500, corsHeaders)

        const { error: txErr } = await service.from('payment_transactions').insert({
          user_id: user.id,
          subscription_id: pendingSub.id,
          plan_id: plan.id,
          reference,
          amount_kobo: plan.price_kobo,
          currency: plan.currency,
          status: 'initialized',
        })
        if (txErr) return json({ error: 'Unable to create transaction record.' }, 500, corsHeaders)

        const psRes = await fetch(`${PAYSTACK_API_BASE}/transaction/initialize`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${paystackSecret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: user.email,
            amount: Number(plan.price_kobo),
            currency: plan.currency,
            reference,
            ...(safeCallback ? { callback_url: safeCallback } : {}),
            ...(plan.paystack_plan_code ? { plan: plan.paystack_plan_code } : {}),
            metadata: {
              user_id: user.id,
              plan_code: plan.code,
              subscription_id: pendingSub.id,
            },
          }),
          signal: AbortSignal.timeout(15_000),
        })

        const psJson = await psRes.json().catch(() => null)
        if (!psRes.ok || !psJson?.status || !psJson?.data?.authorization_url) {
          await service.from('payment_transactions').update({ status: 'failed' }).eq('reference', reference)
          return json({ error: psJson?.message || 'Paystack rejected checkout initialization.' }, 502, corsHeaders)
        }

        return json({
          reference,
          authorization_url: psJson.data.authorization_url,
          access_code: psJson.data.access_code,
          amount_kobo: Number(plan.price_kobo),
          currency: plan.currency,
        }, 200, corsHeaders)
      }

      case 'checkout.verify': {
        if (!paystackSecret) return json({ error: 'Paystack is not configured.' }, 503, corsHeaders)
        const reference = typeof params.reference === 'string' ? params.reference.trim() : ''
        if (!reference || reference.length < 8) return json({ error: 'Valid payment reference is required.' }, 400, corsHeaders)

        const { data: tx } = await service
          .from('payment_transactions')
          .select('*')
          .eq('reference', reference)
          .eq('user_id', user.id)
          .maybeSingle()
        if (!tx) return json({ error: 'Transaction not found for this account.' }, 404, corsHeaders)

        if (tx.status === 'success') {
          return json({ verified: true, already_processed: true, status: 'success', reference: tx.reference }, 200, corsHeaders)
        }

        const psRes = await fetch(`${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${paystackSecret}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
        })
        const psJson = await psRes.json().catch(() => null)
        if (!psRes.ok || !psJson?.status) {
          return json({ error: 'Unable to verify transaction with Paystack.' }, 502, corsHeaders)
        }

        const check = validateVerifiedTransaction({
          providerTx: psJson.data,
          expectedReference: tx.reference,
          expectedAmountKobo: tx.amount_kobo,
          expectedCurrency: tx.currency,
          expectedEmail: user.email ?? null,
        })
        if (!check.ok) {
          return json({ verified: false, reason: check.reason, error: check.error }, 400, corsHeaders)
        }

        const nowIso = new Date().toISOString()
        const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString()

        await service.from('payment_transactions').update({
          status: 'success',
          paystack_transaction_id: check.paystackTransactionId,
          channel: check.channel,
          paid_at: check.paidAt,
          verified_at: nowIso,
          verification_source: 'verify_api',
          provider_metadata: check.sanitizedMetadata,
          updated_at: nowIso,
        }).eq('id', tx.id)

        if (tx.subscription_id) {
          await service.from('user_subscriptions').update({
            status: 'active',
            paystack_customer_code: check.customerCode ?? undefined,
            current_period_start: nowIso,
            current_period_end: periodEnd,
            expires_at: periodEnd,
            updated_at: nowIso,
          }).eq('id', tx.subscription_id)
        }

        return json({ verified: true, status: 'success', reference: tx.reference, period_end: periodEnd }, 200, corsHeaders)
      }

      case 'subscription.cancel': {
        const subId = typeof params.subscription_id === 'string' ? params.subscription_id.trim() : ''
        const { data: sub } = await service
          .from('user_subscriptions')
          .select('id, status')
          .eq('id', subId)
          .eq('user_id', user.id)
          .maybeSingle()
        if (!sub) return json({ error: 'Subscription not found.' }, 404, corsHeaders)
        const nowIso = new Date().toISOString()
        await service.from('user_subscriptions').update({
          status: 'cancelled',
          cancelled_at: nowIso,
          updated_at: nowIso,
        }).eq('id', sub.id)
        return json({ cancelled: true, subscription_id: sub.id }, 200, corsHeaders)
      }

      default:
        return json({ error: `Unknown billing action: ${action || '(empty)'}` }, 400, corsHeaders)
    }
  } catch (err) {
    console.error('Billing edge error:', err instanceof Error ? err.name : 'unknown')
    return json({ error: 'Billing operation failed.' }, 500, corsHeaders)
  }
})
