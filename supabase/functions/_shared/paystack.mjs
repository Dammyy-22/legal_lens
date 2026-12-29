// Pure-JS Paystack webhook cryptography, verification, sanitization, and lifecycle helpers.
// Uses Web Crypto API so both Deno Edge Functions and Node 22 `node --test` run identically.

const SENSITIVE_METADATA_KEYS =
  /(authorization_code|signature|email_token|card|pan|cvv|pin|secret|token|password|bank_account|last4|bin)/i

export const DEFAULT_HIGH_VALUE_REFUND_KOBO = 5_000_000 // ₦50,000

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const left = a.trim().toLowerCase()
  const right = b.trim().toLowerCase()
  if (!left || left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  }
  return diff === 0
}

export async function computePaystackSignature(rawBody, secretKey) {
  if (typeof rawBody !== 'string' || typeof secretKey !== 'string' || !secretKey.trim()) {
    throw new Error('Missing rawBody or Paystack secret key')
  }
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody))
  return toHex(mac)
}

export async function verifyPaystackSignature(rawBody, signatureHeader, secretKey) {
  if (
    typeof rawBody !== 'string' ||
    typeof signatureHeader !== 'string' ||
    !signatureHeader.trim() ||
    typeof secretKey !== 'string' ||
    !secretKey.trim()
  ) {
    return false
  }
  const expected = await computePaystackSignature(rawBody, secretKey)
  return timingSafeEqualHex(expected, signatureHeader)
}

export async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(input ?? '')))
  return toHex(digest)
}

export function generatePaymentReference(prefix = 'LL') {
  const stamp = Date.now().toString(36).toUpperCase()
  const rand = new Uint8Array(8)
  crypto.getRandomValues(rand)
  return `${prefix}-${stamp}-${toHex(rand).toUpperCase()}`
}

export function sanitizeProviderMetadata(input, depth = 0) {
  if (depth > 3) return '[TRUNCATED]'
  if (input === null || input === undefined) return input
  if (typeof input === 'string') return input.length > 300 ? `${input.slice(0, 300)}…` : input
  if (typeof input === 'number' || typeof input === 'boolean') return input
  if (Array.isArray(input)) {
    return input.slice(0, 15).map((item) => sanitizeProviderMetadata(item, depth + 1))
  }
  if (typeof input === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(input).slice(0, 30)) {
      if (SENSITIVE_METADATA_KEYS.test(k)) {
        out[k] = '[REDACTED]'
      } else {
        out[k] = sanitizeProviderMetadata(v, depth + 1)
      }
    }
    return out
  }
  return String(input)
}

export function validateVerifiedTransaction({
  providerTx,
  expectedReference,
  expectedAmountKobo,
  expectedCurrency = 'NGN',
  expectedEmail = null,
}) {
  if (!providerTx || typeof providerTx !== 'object') {
    return { ok: false, reason: 'missing_payload', error: 'Payment provider returned an empty transaction.' }
  }
  if (providerTx.reference !== expectedReference) {
    return { ok: false, reason: 'reference_mismatch', error: 'Transaction reference mismatch.' }
  }
  if (String(providerTx.status ?? '').toLowerCase() !== 'success') {
    return { ok: false, reason: 'payment_not_successful', error: `Payment status is "${providerTx.status ?? 'unknown'}".` }
  }
  const actualAmount = Number(providerTx.amount)
  if (!Number.isFinite(actualAmount) || Math.floor(actualAmount) !== Math.floor(Number(expectedAmountKobo))) {
    return { ok: false, reason: 'amount_mismatch', error: 'Verified payment amount does not match the expected plan price.' }
  }
  const actualCurrency = String(providerTx.currency ?? '').toUpperCase()
  if (actualCurrency !== String(expectedCurrency).toUpperCase()) {
    return { ok: false, reason: 'currency_mismatch', error: 'Verified payment currency does not match the expected currency.' }
  }
  if (expectedEmail) {
    const txEmail = String(providerTx.customer?.email ?? '').trim().toLowerCase()
    if (txEmail && txEmail !== String(expectedEmail).trim().toLowerCase()) {
      return { ok: false, reason: 'owner_mismatch', error: 'Payment customer email does not match the authenticated account.' }
    }
  }
  return {
    ok: true,
    paystackTransactionId: Number.isFinite(Number(providerTx.id)) ? Math.floor(Number(providerTx.id)) : null,
    channel: typeof providerTx.channel === 'string' ? providerTx.channel.slice(0, 40) : null,
    paidAt: typeof providerTx.paid_at === 'string' ? providerTx.paid_at : new Date().toISOString(),
    customerCode: typeof providerTx.customer?.customer_code === 'string' ? providerTx.customer.customer_code : null,
    sanitizedMetadata: sanitizeProviderMetadata({
      gateway_response: providerTx.gateway_response,
      channel: providerTx.channel,
      fees: providerTx.fees,
      authorization: providerTx.authorization,
    }),
  }
}

export function buildWebhookEventKey(eventName, data = {}, payloadHash = '') {
  const safeEvent = String(eventName || 'unknown').trim()
  const ref =
    data?.reference ||
    data?.transaction_reference ||
    data?.subscription_code ||
    data?.invoice_code ||
    data?.id ||
    ''
  if (ref) {
    return `${safeEvent}:${String(ref)}:${payloadHash.slice(0, 12)}`
  }
  return `${safeEvent}:${payloadHash.slice(0, 32)}`
}

export function mapWebhookEventToStateTransition(eventName) {
  switch (eventName) {
    case 'charge.success':
      return { kind: 'charge_success', txStatus: 'success', subStatus: 'active' }
    case 'subscription.create':
      return { kind: 'subscription_create', subStatus: 'active' }
    case 'subscription.disable':
      return { kind: 'subscription_disable', subStatus: 'cancelled' }
    case 'subscription.not_renew':
      return { kind: 'subscription_not_renew', subStatus: 'non_renewing' }
    case 'invoice.create':
      return { kind: 'invoice_create' }
    case 'invoice.payment_failed':
      return { kind: 'invoice_payment_failed', subStatus: 'past_due' }
    case 'invoice.update':
      return { kind: 'invoice_update' }
    case 'refund.processed':
      return { kind: 'refund_processed', refundStatus: 'processed', txStatus: 'refunded' }
    case 'refund.failed':
      return { kind: 'refund_failed', refundStatus: 'failed' }
    default:
      return { kind: 'ignored' }
  }
}

export function validateRefundRequest({
  transaction,
  existingRefundedKobo = 0,
  requestedAmountKobo,
  highValueThresholdKobo = DEFAULT_HIGH_VALUE_REFUND_KOBO,
}) {
  if (!transaction || transaction.status !== 'success') {
    return { ok: false, error: 'Only verified successful transactions can be refunded.' }
  }
  const txAmount = Number(transaction.amount_kobo)
  const reqAmount = Number(requestedAmountKobo)
  if (!Number.isInteger(reqAmount) || reqAmount <= 0) {
    return { ok: false, error: 'Refund amount must be a positive integer in kobo.' }
  }
  const remaining = txAmount - Math.max(0, Number(existingRefundedKobo) || 0)
  if (reqAmount > remaining) {
    return { ok: false, error: 'Refund amount exceeds the remaining refundable balance.' }
  }
  return {
    ok: true,
    requiresTwoPersonApproval: reqAmount >= highValueThresholdKobo,
    remainingAfterRefundKobo: remaining - reqAmount,
  }
}
