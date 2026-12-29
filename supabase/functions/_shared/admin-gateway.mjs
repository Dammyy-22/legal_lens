// Pure-JS cryptographic, challenge, secret-question, OTP, recovery-code, and
// gateway-session helpers for the LegaLens Super Admin Secure Access Gateway.
// Runs identically in Node 22 (`node --test`) and Deno v2 (Supabase Edge Functions).

import { Buffer } from 'node:buffer'
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const PUZZLE_TTL_MS = 3 * 60_000
export const STAGE_TOKEN_TTL_MS = 10 * 60_000
export const EMAIL_OTP_TTL_MS = 5 * 60_000
export const EMAIL_OTP_RESEND_COOLDOWN_MS = 60_000
export const DEFAULT_GATEWAY_IDLE_TIMEOUT_MS = 30 * 60_000
export const DEFAULT_GATEWAY_SESSION_TTL_MINUTES = 120

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 }
export const RECOVERY_SCRYPT_PARAMS = { N: 4096, r: 8, p: 1 }
const SCRYPT_KEYLEN = 64
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

const LOG_SECRET_KEYS =
  /(password|answer|otp|totp|secret|recovery|token|authorization|cookie|hash|code)/i

export const FORBIDDEN_QUESTION_PATTERNS = [
  /mother'?s?\s+maiden/i,
  /date\s+of\s+birth/i,
  /\bbirth\s*day\b/i,
  /\bdob\b/i,
  /\bfootball\b|\bsoccer\b/i,
  /place\s+of\s+birth|where\s+were\s+you\s+born|city\s+you\s+were\s+born/i,
  /\bschool\b|\buniversity\b|\bcollege\b|\balma\s+mater\b/i,
  /\bpet'?s?\s+name\b|\bfirst\s+pet\b/i,
  /\bfirst\s+car\b/i,
  /\bfavou?rite\s+(colou?r|food|movie|book|song|team)\b/i,
]

function randomInt(min, maxInclusive) {
  const span = maxInclusive - min + 1
  if (span <= 1) return min
  const limit = Math.floor(0x1_0000_0000 / span) * span
  while (true) {
    const val = randomBytes(4).readUInt32BE(0)
    if (val < limit) return min + (val % span)
  }
}

function shuffle(arr) {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length === 0 || bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex')
}

export function hmacSha256Hex(value, secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new Error('Gateway signing secret must be at least 16 characters.')
  }
  return createHmac('sha256', secret).update(String(value ?? ''), 'utf8').digest('hex')
}

// ============================================================
// 1. Dynamic Accessible Security Challenge Generator
// ============================================================

export function generateSecurityChallenge(preferredKind = null, nowMs = Date.now()) {
  const kinds = ['math', 'sequence', 'logic']
  const kind = preferredKind && kinds.includes(preferredKind)
    ? preferredKind
    : kinds[randomInt(0, kinds.length - 1)]
  const id = randomBytes(16).toString('hex')
  const expiresAt = new Date(nowMs + PUZZLE_TTL_MS).toISOString()

  if (kind === 'math') {
    const a = randomInt(11, 29)
    const b = randomInt(4, 15)
    const c = randomInt(2, 9)
    const answer = a + b - c
    return {
      id,
      kind,
      prompt: `Calculate: (${a} + ${b}) − ${c}`,
      hint: 'Enter the single whole number result.',
      options: null,
      expiresAt,
      answerNormalized: String(answer),
    }
  }

  if (kind === 'sequence') {
    const start = randomInt(3, 18)
    const step = randomInt(3, 9)
    const seq = [start, start + step, start + step * 2, start + step * 3]
    const answer = start + step * 4
    return {
      id,
      kind,
      prompt: `What number comes next in this sequence: ${seq.join(', ')}, ?`,
      hint: 'Add the constant difference between consecutive numbers.',
      options: null,
      expiresAt,
      answerNormalized: String(answer),
    }
  }

  // Accessible randomized selection challenge (single even number among odds)
  const even = randomInt(6, 48) * 2
  const odds = new Set()
  while (odds.size < 3) {
    const candidate = randomInt(6, 48) * 2 + 1
    odds.add(candidate)
  }
  const options = shuffle([even, ...odds]).map(String)
  return {
    id,
    kind: 'logic',
    prompt: 'Select the ONLY even number from the choices below:',
    hint: 'An even number is divisible by 2 with no remainder.',
    options,
    expiresAt,
    answerNormalized: String(even),
  }
}

export function normalizePuzzleAnswer(raw) {
  return String(raw ?? '').trim().toLowerCase().replace(/\s+/g, '')
}

export function hashPuzzleAnswer(challengeId, normalizedAnswer, secret) {
  return hmacSha256Hex(`puzzle:${challengeId}:${normalizedAnswer}`, secret)
}

export function verifyPuzzleAnswer(challengeId, submitted, storedHash, secret) {
  if (!challengeId || typeof storedHash !== 'string' || !storedHash) return false
  const candidate = hashPuzzleAnswer(challengeId, normalizePuzzleAnswer(submitted), secret)
  return safeEqualStrings(candidate, storedHash)
}

// ============================================================
// 2. Administrator Secret Question (Memory-Hard scrypt)
// ============================================================

export function normalizeSecurityAnswer(raw) {
  return String(raw ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

export function validateSecurityQuestionInput(prompt, answer) {
  const cleanPrompt = String(prompt ?? '').trim()
  if (cleanPrompt.length < 10 || cleanPrompt.length > 200) {
    return { ok: false, error: 'Security question must be between 10 and 200 characters.' }
  }
  if (FORBIDDEN_QUESTION_PATTERNS.some((re) => re.test(cleanPrompt))) {
    return {
      ok: false,
      error: 'Choose a non-public custom prompt. Predictable questions (birth date, maiden name, school, pet, football team) are blocked.',
    }
  }
  const normalized = normalizeSecurityAnswer(answer)
  if (normalized.length < 8 || normalized.length > 128) {
    return { ok: false, error: 'Security answer must be at least 8 characters (up to 128 characters).' }
  }
  return { ok: true, questionPrompt: cleanPrompt, normalizedAnswer: normalized }
}

// Prefix-versioned format allows drop-in upgrade to argon2id when native Argon2id
// bindings become available in both Supabase Edge Runtime and Node CI without migration breakage.
export function hashSecretVerifier(normalizedSecret, scryptParams = SCRYPT_PARAMS) {
  const salt = randomBytes(16)
  const key = scryptSync(String(normalizedSecret), salt, SCRYPT_KEYLEN, scryptParams)
  return `scrypt$${scryptParams.N}$${scryptParams.r}$${scryptParams.p}$${salt.toString('hex')}$${key.toString('hex')}`
}

export function verifySecretVerifier(normalizedSecret, storedHash) {
  if (typeof normalizedSecret !== 'string' || typeof storedHash !== 'string') return false
  const parts = storedHash.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const N = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N < 1024) return false
  try {
    const salt = Buffer.from(parts[4], 'hex')
    const expected = Buffer.from(parts[5], 'hex')
    if (salt.length < 8 || expected.length !== SCRYPT_KEYLEN) return false
    const actual = scryptSync(normalizedSecret, salt, expected.length, { N, r, p })
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

// ============================================================
// 3. Email OTP & Single-Use Recovery Codes
// ============================================================

export function generateEmailOtpCode() {
  return String(randomInt(0, 999_999)).padStart(6, '0')
}

export function normalizeRecoveryCode(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function generateRecoveryCodes(count = 10) {
  const codes = []
  for (let i = 0; i < count; i += 1) {
    let raw = ''
    for (let j = 0; j < 12; j += 1) {
      raw += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length - 1)]
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`)
  }
  return codes
}

// Progressive temporary lockouts (5m -> 15m -> 30m -> 60m cap) — never permanent denial-of-service.
export function evaluateProgressiveLockout({
  failedAttempts = 0,
  maxBeforeLockout = 5,
  baseLockoutSeconds = 300,
  nowMs = Date.now(),
}) {
  if (failedAttempts < maxBeforeLockout) {
    return { locked: false, lockedUntil: null, lockoutSeconds: 0 }
  }
  const tier = Math.min(3, Math.floor((failedAttempts - maxBeforeLockout) / 2))
  const multipliers = [1, 3, 6, 12]
  const lockoutSeconds = Math.min(3600, baseLockoutSeconds * multipliers[tier])
  return {
    locked: true,
    lockoutSeconds,
    lockedUntil: new Date(nowMs + lockoutSeconds * 1000).toISOString(),
  }
}

// ============================================================
// 4. Signed Short-Lived Stage Tokens & Session Validation
// ============================================================

function toBase64Url(input) {
  return Buffer.from(input, 'utf8').toString('base64url')
}

function fromBase64Url(input) {
  return Buffer.from(input, 'base64url').toString('utf8')
}

export function signGatewayPayload(payload, secret) {
  const encoded = toBase64Url(JSON.stringify(payload))
  const sig = hmacSha256Hex(encoded, secret)
  return `${encoded}.${sig}`
}

export function verifyGatewayPayload(token, secret, nowMs = Date.now()) {
  if (typeof token !== 'string' || !token.includes('.')) return null
  const [encoded, sig] = token.split('.')
  if (!encoded || !sig) return null
  try {
    const expected = hmacSha256Hex(encoded, secret)
    if (!safeEqualStrings(expected, sig)) return null
    const parsed = JSON.parse(fromBase64Url(encoded))
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.exp === 'number' && nowMs > parsed.exp) return null
    return parsed
  } catch {
    return null
  }
}

export function generateOpaqueSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function evaluateGatewaySessionState(
  sessionRow,
  nowMs = Date.now(),
  idleTimeoutMs = DEFAULT_GATEWAY_IDLE_TIMEOUT_MS,
) {
  if (!sessionRow) return { valid: false, reason: 'missing_session' }
  if (sessionRow.revoked_at) return { valid: false, reason: 'session_revoked' }
  const expiresMs = Date.parse(String(sessionRow.expires_at ?? ''))
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return { valid: false, reason: 'session_expired' }
  }
  const lastActiveMs = Date.parse(String(sessionRow.last_activity_at ?? sessionRow.created_at ?? ''))
  if (!Number.isFinite(lastActiveMs) || lastActiveMs + idleTimeoutMs <= nowMs) {
    return { valid: false, reason: 'session_idle_timeout' }
  }
  if (
    !sessionRow.puzzle_verified_at ||
    !sessionRow.password_verified_at ||
    !sessionRow.question_verified_at ||
    !sessionRow.mfa_verified_at
  ) {
    return { valid: false, reason: 'incomplete_verification' }
  }
  return { valid: true, reason: 'ok' }
}

export function sanitizeGatewayLogMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {}
  const out = {}
  for (const [k, v] of Object.entries(meta).slice(0, 25)) {
    if (LOG_SECRET_KEYS.test(k)) {
      out[k] = '[REDACTED]'
    } else if (typeof v === 'string') {
      out[k] = v.length > 200 ? `${v.slice(0, 200)}…` : v
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[k] = v
    }
  }
  return out
}
