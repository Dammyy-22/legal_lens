import test from 'node:test'
import assert from 'node:assert/strict'
import {
  redactMessagesPii,
  redactTextPii,
  restorePiiText,
} from './pii-redaction.mjs'

test('redacts labeled Nigerian NIN and BVN and restores them accurately', () => {
  const input = 'My NIN: 12345678901 and BVN 98765432109 were exposed.'
  const redacted = redactTextPii(input)
  assert.equal(redacted.count, 2)
  assert.equal(redacted.text, 'My NIN: [NIN_1] and BVN [BVN_1] were exposed.')
  assert.equal(restorePiiText(redacted.text, redacted.replacements), input)
})

test('redacts Nigerian phone formats while keeping statutory section references untouched', () => {
  const input = 'Call +234 803 123 4567 or 08091234567 or 0912-345-6789 regarding Section 36(1) of 1999.'
  const redacted = redactTextPii(input)
  assert.equal(redacted.text.includes('[PHONE_1]'), true)
  assert.equal(redacted.text.includes('[PHONE_2]'), true)
  assert.equal(redacted.text.includes('[PHONE_3]'), true)
  assert.equal(redacted.text.includes('Section 36(1) of 1999'), true)
  assert.equal(restorePiiText(redacted.text, redacted.replacements), input)
})

test('redacts personal emails while keeping official .gov.ng addresses intact', () => {
  const input = 'Send notice from ada.okafor@gmail.com and copy info@ndpc.gov.ng.'
  const redacted = redactTextPii(input)
  assert.equal(redacted.text, 'Send notice from [EMAIL_1] and copy info@ndpc.gov.ng.')
  assert.equal(restorePiiText(redacted.text, redacted.replacements), input)
})

test('redacts 10-digit NUBAN bank account numbers only near banking context', () => {
  const bankInput = 'Transfer 500000 to GTBank account 0123456789 immediately.'
  const bankRedacted = redactTextPii(bankInput)
  assert.equal(bankRedacted.text, 'Transfer 500000 to GTBank account [BANK_ACCOUNT_1] immediately.')
  assert.equal(restorePiiText(bankRedacted.text, bankRedacted.replacements), bankInput)

  const nonBankInput = 'Suit reference number 0123456789 was mentioned in 2024.'
  const nonBankRedacted = redactTextPii(nonBankInput)
  assert.equal(nonBankRedacted.count, 0)
  assert.equal(nonBankRedacted.text, nonBankInput)
})

test('redacts Luhn-valid payment card numbers', () => {
  const input = 'Charged card 4111 1111 1111 1111 twice.'
  const redacted = redactTextPii(input)
  assert.equal(redacted.text, 'Charged card [CARD_1] twice.')
  assert.equal(restorePiiText(redacted.text, redacted.replacements), input)
})

test('preserves UUIDs, citation tags, and scope="public" <source> blocks verbatim', () => {
  const sourceBlock = '<source scope="public" ref="123e4567-e89b-12d3-a456-426614174000" jurisdiction="Nigeria">\nContact 08031112222\n</source>'
  const input = `${sourceBlock}\n<user_question>My number is 08039998888 and ref [[cite:123e4567-e89b-12d3-a456-426614174000]].</user_question>`
  const redacted = redactTextPii(input)
  assert.equal(redacted.text.includes('Contact 08031112222'), true)
  assert.equal(redacted.text.includes('[[cite:123e4567-e89b-12d3-a456-426614174000]]'), true)
  assert.equal(redacted.text.includes('[PHONE_1]'), true)
  assert.equal(restorePiiText(redacted.text, redacted.replacements), input)
})

test('redacts PII inside private <source> blocks without scope="public" (LL-CRIT-02)', () => {
  const input = '<source ref="doc-1">NIN: 12345678901, BVN: 22345678901, email: ada@gmail.com, phone: 08031234567</source>'
  const redacted = redactTextPii(input)
  assert.equal(redacted.count >= 4, true)
  assert.equal(redacted.text.includes('12345678901'), false)
  assert.equal(redacted.text.includes('22345678901'), false)
  assert.equal(redacted.text.includes('ada@gmail.com'), false)
  assert.equal(redacted.text.includes('08031234567'), false)
  assert.equal(restorePiiText(redacted.text, redacted.replacements), input)
})

test('shares redaction tokens across multi-turn messages and restores cleanly', () => {
  const out = redactMessagesPii([
    { role: 'user', content: 'Call me on 08031234567 or email chidi@yahoo.com.' },
    { role: 'assistant', content: 'I will refer to 08031234567 cautiously.' },
  ])
  assert.equal(out.count, 2)
  assert.equal(out.messages[0].content, 'Call me on [PHONE_1] or email [EMAIL_1].')
  assert.equal(out.messages[1].content, 'I will refer to [PHONE_1] cautiously.')
  assert.equal(
    restorePiiText('Reply to [EMAIL_1] or call [PHONE_1].', out.replacements),
    'Reply to chidi@yahoo.com or call 08031234567.',
  )
})
