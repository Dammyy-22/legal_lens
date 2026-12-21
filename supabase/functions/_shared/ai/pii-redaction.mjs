const CITE_TAG_RE = /\[\[cite:[0-9a-f-]+\]\]/gi
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

const LABELED_NIN_RE = /\b((?:NIN|National\s+Identification\s+Number)\s*[:#-]?\s*)(\d{11})\b/gi
const LABELED_BVN_RE = /\b((?:BVN|Bank\s+Verification\s+Number)\s*[:#-]?\s*)(\d{11})\b/gi
const CARD_RE = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g
const NIGERIAN_PHONE_RE = /(?<!\d)((?:\+?234[\s-]?(?:0[\s-]?)?|0)(?:70|80|81|90|91|71)\d[\s-]?\d{3}[\s-]?\d{4}|\+?234[\s-]?\d{10})(?!\d)/g
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
const TEN_DIGIT_RE = /(?<!\d)\d{10}(?!\d)/g
const BANK_CONTEXT_RE = /\b(?:account|acct|nuban|gtb|gtbank|zenith|access|uba|first\s*bank|opay|kuda|moniepoint|palmpay|sterling|fidelity|fcmb|wema|polaris|stanbic|iban|beneficiary)\b/i

function passesLuhn(digits) {
  if (!/^\d{13,19}$/.test(digits)) return false
  let sum = 0
  let doubleDigit = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i])
    if (doubleDigit) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    doubleDigit = !doubleDigit
  }
  return sum % 10 === 0
}

export function createRedactionState() {
  return {
    counters: new Map(),
    tokenByValue: new Map(),
    replacements: [],
  }
}

function registerToken(state, kind, prefix, original) {
  const key = `${kind}:${original}`
  const existing = state.tokenByValue.get(key)
  if (existing) return existing

  const nextNum = (state.counters.get(prefix) ?? 0) + 1
  state.counters.set(prefix, nextNum)
  const token = `[${prefix}_${nextNum}]`
  state.tokenByValue.set(key, token)
  state.replacements.push({ token, original, kind })
  return token
}

function redactPlainSegment(segment, state) {
  if (!segment) return ''

  // Hold UUIDs and [[cite:...]] tags in temporary sentinels so phone/digit patterns never corrupt them.
  const preserved = []
  let working = String(segment).replace(CITE_TAG_RE, (match) => {
    const marker = `\u0000P${preserved.length}\u0000`
    preserved.push(match)
    return marker
  })
  working = working.replace(UUID_RE, (match) => {
    const marker = `\u0000P${preserved.length}\u0000`
    preserved.push(match)
    return marker
  })

  working = working.replace(LABELED_NIN_RE, (_full, prefix, digits) => {
    const token = registerToken(state, 'nin', 'NIN', digits)
    return `${prefix}${token}`
  })

  working = working.replace(LABELED_BVN_RE, (_full, prefix, digits) => {
    const token = registerToken(state, 'bvn', 'BVN', digits)
    return `${prefix}${token}`
  })

  working = working.replace(CARD_RE, (match) => {
    const trimmed = match.trim()
    const digits = trimmed.replace(/\D/g, '')
    if (!passesLuhn(digits)) return match
    const token = registerToken(state, 'card', 'CARD', trimmed)
    const lead = match.startsWith(' ') ? ' ' : ''
    const trail = match.endsWith(' ') ? ' ' : ''
    return `${lead}${token}${trail}`
  })

  working = working.replace(NIGERIAN_PHONE_RE, (match) => {
    return registerToken(state, 'phone', 'PHONE', match)
  })

  working = working.replace(EMAIL_RE, (match) => {
    const domain = match.split('@')[1]?.toLowerCase() ?? ''
    if (domain.endsWith('.gov.ng')) return match
    return registerToken(state, 'email', 'EMAIL', match)
  })

  working = working.replace(TEN_DIGIT_RE, (match, offset, source) => {
    const start = Math.max(0, offset - 60)
    const end = Math.min(source.length, offset + match.length + 60)
    const windowText = source.slice(start, end)
    if (!BANK_CONTEXT_RE.test(windowText)) return match
    return registerToken(state, 'bank_account', 'BANK_ACCOUNT', match)
  })

  working = working.replace(/\u0000P(\d+)\u0000/g, (_m, idx) => preserved[Number(idx)] ?? '')
  return working
}

// Linear-time scanner that preserves ONLY explicitly marked public statutory blocks
// (<source ... scope="public" ...>...</source>). Private document blocks (<source ref="...">)
// and any untagged text are always PII-redacted (fixes LL-CRIT-02 and quadratic backtracking).
const PUBLIC_SOURCE_OPEN_RE = /<source\b[^>]*\bscope="public"[^>]*>/i

function splitPreservingPublicSources(input) {
  const segments = []
  let cursor = 0
  const lower = input.toLowerCase()
  const closeTag = '</source>'

  while (cursor < input.length) {
    const nextOpen = lower.indexOf('<source', cursor)
    if (nextOpen < 0) {
      segments.push({ text: input.slice(cursor), isPublic: false })
      break
    }
    const openEnd = input.indexOf('>', nextOpen)
    if (openEnd < 0) {
      segments.push({ text: input.slice(cursor), isPublic: false })
      break
    }
    const openTag = input.slice(nextOpen, openEnd + 1)
    if (!PUBLIC_SOURCE_OPEN_RE.test(openTag)) {
      segments.push({ text: input.slice(cursor, openEnd + 1), isPublic: false })
      cursor = openEnd + 1
      continue
    }
    const closeIdx = lower.indexOf(closeTag, openEnd + 1)
    if (closeIdx < 0) {
      segments.push({ text: input.slice(cursor), isPublic: false })
      break
    }
    if (nextOpen > cursor) {
      segments.push({ text: input.slice(cursor, nextOpen), isPublic: false })
    }
    segments.push({ text: input.slice(nextOpen, closeIdx + closeTag.length), isPublic: true })
    cursor = closeIdx + closeTag.length
  }

  return segments
}

export function redactTextPii(text, state = createRedactionState(), options = {}) {
  const input = String(text ?? '')
  if (!input) {
    return { text: '', replacements: state.replacements, count: state.replacements.length }
  }

  const preservePublicSources = options?.preservePublicSources !== false
  if (!preservePublicSources) {
    const output = redactPlainSegment(input, state)
    return {
      text: output,
      replacements: state.replacements,
      count: state.replacements.length,
    }
  }

  const segments = splitPreservingPublicSources(input)
  const output = segments
    .map((seg) => (seg.isPublic ? seg.text : redactPlainSegment(seg.text, state)))
    .join('')

  return {
    text: output,
    replacements: state.replacements,
    count: state.replacements.length,
  }
}

export function redactMessagesPii(messages, options = {}) {
  const state = createRedactionState()
  const safeList = Array.isArray(messages) ? messages : []
  const redactedMessages = safeList.map((msg) => ({
    ...msg,
    content: redactTextPii(msg?.content ?? '', state, options).text,
  }))
  return {
    messages: redactedMessages,
    replacements: state.replacements,
    count: state.replacements.length,
  }
}

export function restorePiiText(text, replacements) {
  let output = String(text ?? '')
  if (!Array.isArray(replacements) || replacements.length === 0) return output
  for (const entry of replacements) {
    if (!entry?.token || typeof entry.original !== 'string') continue
    output = output.split(entry.token).join(entry.original)
  }
  return output
}
