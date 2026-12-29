import assert from 'node:assert/strict'
import test from 'node:test'
import {
  evaluateGatewaySessionState,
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
  validateSecurityQuestionInput,
  verifyGatewayPayload,
  verifyPuzzleAnswer,
  verifySecretVerifier,
} from './admin-gateway.mjs'

const SECRET = 'unit_test_gateway_signing_secret_minimum_32_bytes'

test('dynamic security puzzles generate randomized valid math, sequence, and logic challenges', () => {
  const math = generateSecurityChallenge('math')
  assert.equal(math.kind, 'math')
  assert.ok(verifyPuzzleAnswer(math.id, math.answerNormalized, hashPuzzleAnswer(math.id, math.answerNormalized, SECRET), SECRET))
  assert.equal(verifyPuzzleAnswer(math.id, '999999', hashPuzzleAnswer(math.id, math.answerNormalized, SECRET), SECRET), false)

  const seq = generateSecurityChallenge('sequence')
  assert.equal(seq.kind, 'sequence')
  assert.ok(verifyPuzzleAnswer(seq.id, seq.answerNormalized, hashPuzzleAnswer(seq.id, seq.answerNormalized, SECRET), SECRET))

  const logic = generateSecurityChallenge('logic')
  assert.equal(logic.kind, 'logic')
  assert.equal(logic.options.length, 4)
  assert.ok(logic.options.includes(logic.answerNormalized))
  const evens = logic.options.filter((x) => Number(x) % 2 === 0)
  assert.equal(evens.length, 1)
})

test('predictable security questions are rejected and custom answers use scrypt hashing', () => {
  assert.equal(validateSecurityQuestionInput("What is your mother's maiden name?", 'longanswer123').ok, false)
  assert.equal(validateSecurityQuestionInput('What is your date of birth?', '1990-01-01').ok, false)
  assert.equal(validateSecurityQuestionInput('What is your favourite football team?', 'arsenal fc').ok, false)
  assert.equal(validateSecurityQuestionInput('Which school did you attend?', 'lagos model').ok, false)
  assert.equal(validateSecurityQuestionInput('Custom phrase for my vault check?', 'short').ok, false)

  const valid = validateSecurityQuestionInput('What unique passphrase identifies your admin desk?', '  Cedar   River  49  ')
  assert.equal(valid.ok, true)
  assert.equal(valid.normalizedAnswer, 'cedar river 49')

  const hash = hashSecretVerifier(valid.normalizedAnswer)
  assert.match(hash, /^scrypt\$16384\$8\$1\$/)
  assert.equal(hash.includes('cedar'), false)
  assert.equal(verifySecretVerifier(normalizeSecurityAnswer('CEDAR river 49'), hash), true)
  assert.equal(verifySecretVerifier(normalizeSecurityAnswer('wrong answer 49'), hash), false)
})

test('email OTP and single-use recovery codes use secure formats and hashes', () => {
  const otp = generateEmailOtpCode()
  assert.match(otp, /^\d{6}$/)

  const codes = generateRecoveryCodes(10)
  assert.equal(codes.length, 10)
  assert.equal(new Set(codes).size, 10)
  for (const c of codes) {
    assert.match(c, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
  }
  const norm = normalizeRecoveryCode(codes[0].toLowerCase())
  const hashed = hashSecretVerifier(norm, RECOVERY_SCRYPT_PARAMS)
  assert.match(hashed, /^scrypt\$4096\$8\$1\$/)
  assert.equal(verifySecretVerifier(norm, hashed), true)
  assert.equal(verifySecretVerifier('WRONG0000000', hashed), false)
})

test('progressive temporary lockout scales cleanly without permanent lockout', () => {
  assert.equal(evaluateProgressiveLockout({ failedAttempts: 4 }).locked, false)
  const t1 = evaluateProgressiveLockout({ failedAttempts: 5 })
  const t2 = evaluateProgressiveLockout({ failedAttempts: 7 })
  const t3 = evaluateProgressiveLockout({ failedAttempts: 20 })
  assert.equal(t1.locked, true)
  assert.equal(t1.lockoutSeconds, 300)
  assert.equal(t2.lockoutSeconds, 900)
  assert.equal(t3.lockoutSeconds, 3600)
})

test('signed stage tokens enforce expiry and reject tampering', () => {
  const now = Date.now()
  const tok = signGatewayPayload({ stage: 'puzzle', exp: now + 60_000 }, SECRET)
  assert.equal(verifyGatewayPayload(tok, SECRET, now).stage, 'puzzle')
  assert.equal(verifyGatewayPayload(tok, SECRET, now + 120_000), null)
  assert.equal(verifyGatewayPayload(`${tok}x`, SECRET, now), null)
  assert.equal(verifyGatewayPayload(tok, 'different_secret_minimum_16_chars', now), null)
})

test('gateway session validator checks revocation, expiry, idle timeout, and all 4 stages', () => {
  const now = Date.now()
  const iso = (ms) => new Date(ms).toISOString()
  const raw = generateOpaqueSessionToken()
  assert.equal(sha256Hex(raw).length, 64)

  const validRow = {
    puzzle_verified_at: iso(now - 5000),
    password_verified_at: iso(now - 4000),
    question_verified_at: iso(now - 3000),
    mfa_verified_at: iso(now - 2000),
    last_activity_at: iso(now - 60_000),
    expires_at: iso(now + 3_600_000),
    revoked_at: null,
  }
  assert.equal(evaluateGatewaySessionState(validRow, now).valid, true)
  assert.equal(evaluateGatewaySessionState({ ...validRow, revoked_at: iso(now) }, now).reason, 'session_revoked')
  assert.equal(evaluateGatewaySessionState({ ...validRow, expires_at: iso(now - 1000) }, now).reason, 'session_expired')
  assert.equal(evaluateGatewaySessionState({ ...validRow, last_activity_at: iso(now - 31 * 60_000) }, now).reason, 'session_idle_timeout')
  assert.equal(evaluateGatewaySessionState({ ...validRow, mfa_verified_at: null }, now).reason, 'incomplete_verification')
  assert.equal(evaluateGatewaySessionState({ ...validRow, question_verified_at: null }, now).reason, 'incomplete_verification')
})

test('sanitizeGatewayLogMeta strips all authentication secrets from security logs', () => {
  const clean = sanitizeGatewayLogMeta({
    stage: 'mfa_verify',
    password: 'do-not-log',
    secret_answer: 'do-not-log',
    otp_code: '123456',
    totp_secret: 'BASE32',
    recovery_code: 'XXXX-XXXX-XXXX',
    token_hash: 'abcd',
    attempts: 3,
  })
  assert.equal(clean.stage, 'mfa_verify')
  assert.equal(clean.attempts, 3)
  assert.equal(clean.password, '[REDACTED]')
  assert.equal(clean.secret_answer, '[REDACTED]')
  assert.equal(clean.otp_code, '[REDACTED]')
  assert.equal(clean.totp_secret, '[REDACTED]')
  assert.equal(clean.recovery_code, '[REDACTED]')
  assert.equal(clean.token_hash, '[REDACTED]')
})
