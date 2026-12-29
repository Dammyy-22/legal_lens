import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildWebhookEventKey,
  computePaystackSignature,
  generatePaymentReference,
  mapWebhookEventToStateTransition,
  sanitizeProviderMetadata,
  sha256Hex,
  timingSafeEqualHex,
  validateRefundRequest,
  validateVerifiedTransaction,
  verifyPaystackSignature,
} from './paystack.mjs'

const TEST_SECRET = 'sk_test_synthetic_paystack_secret_key_for_unit_tests'

test('Paystack HMAC-SHA512 verifies authentic raw payload and rejects tampered/missing signatures', async () => {
  const rawBody = JSON.stringify({ event: 'charge.success', data: { reference: 'LL-1', amount: 500000 } })
  const sig = await computePaystackSignature(rawBody, TEST_SECRET)
  assert.equal(await verifyPaystackSignature(rawBody, sig, TEST_SECRET), true)
  assert.equal(await verifyPaystackSignature(`${rawBody} `, sig, TEST_SECRET), false)
  assert.equal(await verifyPaystackSignature(rawBody, '', TEST_SECRET), false)
  assert.equal(await verifyPaystackSignature(rawBody, '00'.repeat(64), TEST_SECRET), false)
  assert.equal(timingSafeEqualHex('abcd', 'ABCD'), true)
  assert.equal(timingSafeEqualHex('abcd', 'abce'), false)
  assert.equal(timingSafeEqualHex('abcd', 'abc'), false)
})

test('generatePaymentReference produces unique prefixed references', () => {
  const a = generatePaymentReference('LL')
  const b = generatePaymentReference('LL')
  assert.match(a, /^LL-[A-Z0-9]+-[A-F0-9]{16}$/)
  assert.notEqual(a, b)
})

test('sanitizeProviderMetadata strips sensitive card and authorization fields', () => {
  const clean = sanitizeProviderMetadata({
    channel: 'card',
    gateway_response: 'Successful',
    authorization: {
      authorization_code: 'AUTH_secret',
      last4: '4081',
      bin: '408408',
      card_type: 'visa',
      bank: 'Test Bank',
    },
    customer: { email_token: 'tok_secret' },
  })
  assert.equal(clean.channel, 'card')
  assert.equal(clean.authorization.authorization_code, '[REDACTED]')
  assert.equal(clean.authorization.last4, '[REDACTED]')
  assert.equal(clean.authorization.bin, '[REDACTED]')
  assert.equal(clean.customer.email_token, '[REDACTED]')
})

test('validateVerifiedTransaction enforces success, reference, amount, currency, and owner email', () => {
  const base = {
    id: 123456,
    reference: 'LL-ABC-1',
    status: 'success',
    amount: 500000,
    currency: 'NGN',
    channel: 'card',
    paid_at: '2026-12-29T10:00:00Z',
    customer: { email: 'user@example.com', customer_code: 'CUS_123' },
  }
  const ok = validateVerifiedTransaction({
    providerTx: base,
    expectedReference: 'LL-ABC-1',
    expectedAmountKobo: 500000,
    expectedCurrency: 'NGN',
    expectedEmail: 'user@example.com',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.paystackTransactionId, 123456)

  assert.equal(validateVerifiedTransaction({ providerTx: { ...base, status: 'failed' }, expectedReference: 'LL-ABC-1', expectedAmountKobo: 500000 }).reason, 'payment_not_successful')
  assert.equal(validateVerifiedTransaction({ providerTx: { ...base, amount: 100000 }, expectedReference: 'LL-ABC-1', expectedAmountKobo: 500000 }).reason, 'amount_mismatch')
  assert.equal(validateVerifiedTransaction({ providerTx: { ...base, currency: 'USD' }, expectedReference: 'LL-ABC-1', expectedAmountKobo: 500000, expectedCurrency: 'NGN' }).reason, 'currency_mismatch')
  assert.equal(validateVerifiedTransaction({ providerTx: { ...base, reference: 'OTHER' }, expectedReference: 'LL-ABC-1', expectedAmountKobo: 500000 }).reason, 'reference_mismatch')
  assert.equal(validateVerifiedTransaction({ providerTx: base, expectedReference: 'LL-ABC-1', expectedAmountKobo: 500000, expectedEmail: 'attacker@example.com' }).reason, 'owner_mismatch')
})

test('webhook idempotency key and lifecycle event mapping cover required Paystack events', async () => {
  const hash = await sha256Hex('{"event":"charge.success"}')
  const k1 = buildWebhookEventKey('charge.success', { reference: 'LL-DUP-1' }, hash)
  const k2 = buildWebhookEventKey('charge.success', { reference: 'LL-DUP-1' }, hash)
  assert.equal(k1, k2)

  assert.equal(mapWebhookEventToStateTransition('charge.success').subStatus, 'active')
  assert.equal(mapWebhookEventToStateTransition('subscription.create').subStatus, 'active')
  assert.equal(mapWebhookEventToStateTransition('subscription.disable').subStatus, 'cancelled')
  assert.equal(mapWebhookEventToStateTransition('subscription.not_renew').subStatus, 'non_renewing')
  assert.equal(mapWebhookEventToStateTransition('invoice.create').kind, 'invoice_create')
  assert.equal(mapWebhookEventToStateTransition('invoice.payment_failed').subStatus, 'past_due')
  assert.equal(mapWebhookEventToStateTransition('invoice.update').kind, 'invoice_update')
  assert.equal(mapWebhookEventToStateTransition('refund.processed').refundStatus, 'processed')
  assert.equal(mapWebhookEventToStateTransition('refund.failed').refundStatus, 'failed')
  assert.equal(mapWebhookEventToStateTransition('unhandled.event').kind, 'ignored')
})

test('validateRefundRequest blocks invalid refunds and enforces two-person approval threshold', () => {
  const tx = { status: 'success', amount_kobo: 6_000_000 }
  assert.equal(validateRefundRequest({ transaction: { status: 'failed', amount_kobo: 500000 }, requestedAmountKobo: 500000 }).ok, false)
  assert.equal(validateRefundRequest({ transaction: tx, requestedAmountKobo: -10 }).ok, false)
  assert.equal(validateRefundRequest({ transaction: tx, existingRefundedKobo: 5_500_000, requestedAmountKobo: 1_000_000 }).ok, false)

  const small = validateRefundRequest({ transaction: tx, requestedAmountKobo: 500_000 })
  assert.equal(small.ok, true)
  assert.equal(small.requiresTwoPersonApproval, false)

  const large = validateRefundRequest({ transaction: tx, requestedAmountKobo: 5_500_000 })
  assert.equal(large.ok, true)
  assert.equal(large.requiresTwoPersonApproval, true)
})
