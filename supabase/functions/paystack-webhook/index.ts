// Supabase Edge Function: POST /functions/v1/paystack-webhook
// Verifies x-paystack-signature (HMAC-SHA512 over raw request body) BEFORE parsing JSON.
// Configured with verify_jwt = false in supabase/config.toml.
// Guarantees idempotency via UNIQUE(provider, event_id) on public.payment_webhook_events.

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  buildWebhookEventKey,
  mapWebhookEventToStateTransition,
  sanitizeProviderMetadata,
  sha256Hex,
  validateVerifiedTransaction,
  verifyPaystackSignature,
} from '../_shared/paystack.mjs'

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY')?.trim()
  if (!supabaseUrl || !serviceRoleKey || !paystackSecret) {
    return json({ error: 'Webhook handler is not configured' }, 503)
  }

  // Always read the exact raw body before JSON parsing so HMAC matches Paystack's bytes.
  const rawBody = await req.text()
  const sigHeader = req.headers.get('x-paystack-signature') ?? ''
  const payloadHash = await sha256Hex(rawBody)

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const signatureValid = await verifyPaystackSignature(rawBody, sigHeader, paystackSecret)
  if (!signatureValid) {
    await service.from('security_events').insert({
      severity: 'high',
      event_type: 'paystack_invalid_webhook_signature',
      target_resource: 'paystack-webhook',
      action_attempted: 'webhook_delivery',
      outcome: 'blocked',
      metadata: { payload_hash: payloadHash, has_signature_header: Boolean(sigHeader) },
    })
    return json({ error: 'Invalid webhook signature' }, 401)
  }

  let payload: { event?: string; data?: Record<string, unknown> }
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return json({ error: 'Malformed JSON body' }, 400)
  }

  const eventName = typeof payload.event === 'string' ? payload.event.trim() : 'unknown'
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
  const eventId = buildWebhookEventKey(eventName, data, payloadHash)
  const reference = typeof data.reference === 'string'
    ? data.reference
    : (typeof data.transaction_reference === 'string' ? data.transaction_reference : null)

  // Atomic idempotency insert.
  const { error: insertErr } = await service.from('payment_webhook_events').insert({
    provider: 'paystack',
    event_id: eventId,
    event_type: eventName,
    reference,
    payload_hash: payloadHash,
    signature_valid: true,
    processing_status: 'received',
  })

  if (insertErr) {
    if (insertErr.code === '23505') {
      return json({ received: true, duplicate: true }, 200)
    }
    return json({ error: 'Could not record webhook event' }, 500)
  }

  const transition = mapWebhookEventToStateTransition(eventName)

  try {
    if (transition.kind === 'charge_success' && reference) {
      const { data: tx } = await service
        .from('payment_transactions')
        .select('*')
        .eq('reference', reference)
        .maybeSingle()

      if (tx && tx.status !== 'success' && tx.status !== 'refunded') {
        const check = validateVerifiedTransaction({
          providerTx: data,
          expectedReference: tx.reference,
          expectedAmountKobo: tx.amount_kobo,
          expectedCurrency: tx.currency,
        })
        if (!check.ok) {
          await service
            .from('payment_webhook_events')
            .update({
              processing_status: 'failed',
              error_message: check.error,
              processed_at: new Date().toISOString(),
            })
            .eq('provider', 'paystack')
            .eq('event_id', eventId)
          await service.from('security_events').insert({
            severity: 'high',
            event_type: 'paystack_webhook_validation_mismatch',
            target_resource: `transaction:${tx.reference}`,
            action_attempted: eventName,
            outcome: 'blocked',
            metadata: { reason: check.reason },
          })
          return json({ received: true, rejected: check.reason }, 200)
        }

        const nowIso = new Date().toISOString()
        await service
          .from('payment_transactions')
          .update({
            status: 'success',
            paystack_transaction_id: check.paystackTransactionId,
            channel: check.channel,
            paid_at: check.paidAt,
            verified_at: nowIso,
            verification_source: 'webhook',
            provider_metadata: check.sanitizedMetadata,
            updated_at: nowIso,
          })
          .eq('id', tx.id)

        if (tx.subscription_id) {
          const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString()
          await service
            .from('user_subscriptions')
            .update({
              status: 'active',
              paystack_customer_code: check.customerCode ?? undefined,
              current_period_start: nowIso,
              current_period_end: periodEnd,
              expires_at: periodEnd,
              updated_at: nowIso,
            })
            .eq('id', tx.subscription_id)
        }
      }
    } else if (
      (transition.kind === 'subscription_create' ||
        transition.kind === 'subscription_disable' ||
        transition.kind === 'subscription_not_renew' ||
        transition.kind === 'invoice_payment_failed') &&
      typeof data.subscription_code === 'string'
    ) {
      const patch: Record<string, unknown> = {
        status: transition.subStatus,
        updated_at: new Date().toISOString(),
      }
      if (transition.kind === 'subscription_disable') patch.cancelled_at = new Date().toISOString()
      await service
        .from('user_subscriptions')
        .update(patch)
        .eq('paystack_subscription_code', data.subscription_code)
    } else if (transition.kind === 'refund_processed' || transition.kind === 'refund_failed') {
      const refundRef = typeof data.refund_reference === 'string'
        ? data.refund_reference
        : (data.id ? String(data.id) : null)
      if (refundRef) {
        const { data: refundRow } = await service
          .from('payment_refunds')
          .update({ status: transition.refundStatus, updated_at: new Date().toISOString() })
          .eq('paystack_refund_reference', refundRef)
          .select('transaction_id')
          .maybeSingle()

        if (transition.kind === 'refund_processed' && refundRow?.transaction_id) {
          await service
            .from('payment_transactions')
            .update({
              status: 'refunded',
              provider_metadata: sanitizeProviderMetadata({ last_refund_event: eventName }),
              updated_at: new Date().toISOString(),
            })
            .eq('id', refundRow.transaction_id)
        }
      }
    }

    await service
      .from('payment_webhook_events')
      .update({
        processing_status: transition.kind === 'ignored' ? 'ignored' : 'processed',
        processed_at: new Date().toISOString(),
      })
      .eq('provider', 'paystack')
      .eq('event_id', eventId)

    return json({ received: true, event: eventName }, 200)
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 300) : 'processing_error'
    await service
      .from('payment_webhook_events')
      .update({
        processing_status: 'failed',
        error_message: msg,
        processed_at: new Date().toISOString(),
      })
      .eq('provider', 'paystack')
      .eq('event_id', eventId)
    return json({ error: 'Webhook processing error' }, 500)
  }
})
