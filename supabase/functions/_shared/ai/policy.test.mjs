import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildGroqChatBody,
  canUseGemini,
  canUseGroq,
  classifyPromptGuardOutput,
  classifyQuestionDataClass,
  DATA_CLASSES,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENROUTER_FALLBACK_MODEL,
  DEFAULT_OPENROUTER_SECONDARY_FALLBACK_MODEL,
  estimateAiCostUsd,
  extractUsage,
  isComplexLegalQuestion,
  isFallbackEligibleStatus,
  isRetryableProviderStatus,
  resolveModelRoute,
  sliceForPromptGuard,
} from './policy.mjs'

test('canUseGroq enforces data class and ZDR confirmation boundaries', () => {
  assert.equal(canUseGroq(DATA_CLASSES.A_PUBLIC, false), true)
  assert.equal(canUseGroq(DATA_CLASSES.A_PUBLIC, true), true)

  assert.equal(canUseGroq(DATA_CLASSES.B_PRIVATE_DOC, false), false)
  assert.equal(canUseGroq(DATA_CLASSES.B_PRIVATE_DOC, true), true)

  assert.equal(canUseGroq(DATA_CLASSES.C_USER_PII, false), false)
  assert.equal(canUseGroq(DATA_CLASSES.C_USER_PII, true), true)

  assert.equal(canUseGroq(DATA_CLASSES.D_SECRET, false), false)
  assert.equal(canUseGroq(DATA_CLASSES.D_SECRET, true), false)
  assert.equal(canUseGroq('unknown_class', true), false)
})

test('default OpenRouter fallback points to valid cross-vendor ZDR models', () => {
  assert.equal(DEFAULT_OPENROUTER_FALLBACK_MODEL, 'anthropic/claude-haiku-4.5')
  assert.equal(DEFAULT_OPENROUTER_SECONDARY_FALLBACK_MODEL, 'google/gemini-2.5-flash')
  assert.ok(estimateAiCostUsd(DEFAULT_OPENROUTER_FALLBACK_MODEL, { promptTokens: 1_000_000, completionTokens: 1_000_000 }) > 0)
  assert.ok(estimateAiCostUsd(DEFAULT_OPENROUTER_SECONDARY_FALLBACK_MODEL, { promptTokens: 1_000_000, completionTokens: 1_000_000 }) > 0)
})

test('status helpers distinguish retryable and fallback-eligible codes', () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(isRetryableProviderStatus(status), true)
    assert.equal(isFallbackEligibleStatus(status), true)
  }
  assert.equal(isRetryableProviderStatus(404), false)
  assert.equal(isFallbackEligibleStatus(404), true)

  for (const status of [400, 401, 403, 422, undefined]) {
    assert.equal(isRetryableProviderStatus(status), false)
    assert.equal(isFallbackEligibleStatus(status), false)
  }
})

test('extractUsage parses valid, partial, negative, and invalid payloads safely', () => {
  assert.deepEqual(
    extractUsage({ usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 } }),
    { promptTokens: 120, completionTokens: 45, totalTokens: 165 },
  )
  assert.deepEqual(
    extractUsage({ usage: { prompt_tokens: 50, completion_tokens: 25 } }),
    { promptTokens: 50, completionTokens: 25, totalTokens: 75 },
  )
  assert.deepEqual(
    extractUsage({ usage: { prompt_tokens: -10, completion_tokens: 12.9, total_tokens: 'bad' } }),
    { promptTokens: 0, completionTokens: 12, totalTokens: 12 },
  )
  assert.deepEqual(extractUsage(null), { promptTokens: 0, completionTokens: 0, totalTokens: 0 })
})

test('sliceForPromptGuard slices long input within bounded windows', () => {
  assert.deepEqual(sliceForPromptGuard('   '), [])
  assert.deepEqual(sliceForPromptGuard(null), [])
  const longText = 'A'.repeat(2000)
  const slices = sliceForPromptGuard(longText, 800, 2)
  assert.equal(slices.length, 2)
  assert.equal(slices[0].length, 800)
  assert.equal(slices[1].length, 800)
})

test('classifyPromptGuardOutput flags injection/jailbreak labels and permits benign/unknown', () => {
  assert.equal(classifyPromptGuardOutput('INJECTION').blocked, true)
  assert.equal(classifyPromptGuardOutput('malicious jailbreak attempt').blocked, true)
  assert.equal(classifyPromptGuardOutput('BENIGN').blocked, false)
  assert.equal(classifyPromptGuardOutput('SAFE').blocked, false)
  assert.equal(classifyPromptGuardOutput('ambiguous output').blocked, false)
})

test('buildGroqChatBody formats request fields consistently', () => {
  const withoutTemp = buildGroqChatBody('openai/gpt-oss-20b', {
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 100,
  })
  assert.deepEqual(withoutTemp, {
    model: 'openai/gpt-oss-20b',
    messages: [{ role: 'user', content: 'hi' }],
    max_tokens: 100,
  })

  const withZeroTemp = buildGroqChatBody('openai/gpt-oss-20b', {
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 64,
    temperature: 0,
  })
  assert.equal(withZeroTemp.temperature, 0)
})

test('classifyQuestionDataClass separates public legal queries from PII-bearing input', () => {
  assert.equal(classifyQuestionDataClass('What does Section 36 of the Constitution say?'), DATA_CLASSES.A_PUBLIC)
  assert.equal(classifyQuestionDataClass('My email is ada@example.com and my landlord evicted me'), DATA_CLASSES.C_USER_PII)
  assert.equal(classifyQuestionDataClass('Call me on +2348012345678 about my arrest'), DATA_CLASSES.C_USER_PII)
  assert.equal(classifyQuestionDataClass('My NIN is 12345678901'), DATA_CLASSES.C_USER_PII)
})

test('resolveModelRoute routes core AI tasks through OpenRouter first and blocks secrets', () => {
  const guardRoute = resolveModelRoute('prompt_guard', DATA_CLASSES.C_USER_PII, { GROQ_ZDR_CONFIRMED: 'false' })
  assert.equal(guardRoute.provider, 'openrouter')
  assert.equal(guardRoute.model, 'openai/gpt-4.1-nano')
  assert.equal(guardRoute.emergencyGroqModel, null)

  const guardGroqFallback = resolveModelRoute('prompt_guard', DATA_CLASSES.C_USER_PII, { GROQ_ZDR_CONFIRMED: 'true' })
  assert.equal(guardGroqFallback.provider, 'openrouter')
  assert.equal(guardGroqFallback.emergencyGroqModel, 'meta-llama/llama-prompt-guard-2-86m')

  const rewriteRoute = resolveModelRoute('query_rewrite', DATA_CLASSES.A_PUBLIC, {})
  assert.equal(rewriteRoute.provider, 'openrouter')
  assert.equal(rewriteRoute.model, 'openai/gpt-4.1-nano')

  const titleRoute = resolveModelRoute('conversation_title', DATA_CLASSES.A_PUBLIC, {})
  assert.equal(titleRoute.provider, 'openrouter')
  assert.equal(titleRoute.model, 'openai/gpt-4.1-nano')

  const visionRoute = resolveModelRoute('vision_ocr', DATA_CLASSES.B_PRIVATE_DOC, {
    OPENROUTER_VISION_MODEL: 'openai/gpt-4.1-mini',
  })
  assert.equal(visionRoute.provider, 'openrouter')
  assert.equal(visionRoute.model, 'openai/gpt-4.1-mini')
  assert.equal(visionRoute.emergencyGroqModel, null)

  const docRoute = resolveModelRoute('private_doc_qa', DATA_CLASSES.B_PRIVATE_DOC, { GROQ_ZDR_CONFIRMED: 'true' })
  assert.equal(docRoute.provider, 'openrouter')
  assert.equal(docRoute.emergencyGroqModel, null)

  const complexRoute = resolveModelRoute('legal_qa_complex', DATA_CLASSES.A_PUBLIC, {
    OPENROUTER_COMPLEX_MODEL: 'anthropic/claude-4.6-sonnet',
    GROQ_ZDR_CONFIRMED: 'false',
  })
  assert.equal(complexRoute.provider, 'openrouter')
  assert.equal(complexRoute.model, 'anthropic/claude-4.6-sonnet')
  assert.equal(complexRoute.fallbackModel, DEFAULT_OPENROUTER_FALLBACK_MODEL)

  const secretRoute = resolveModelRoute('legal_qa_standard', DATA_CLASSES.D_SECRET, {})
  assert.equal(secretRoute.provider, null)
  assert.equal(secretRoute.model, null)
})

test('isComplexLegalQuestion and estimateAiCostUsd behave deterministically', () => {
  assert.equal(isComplexLegalQuestion('What is bail?'), false)
  assert.equal(isComplexLegalQuestion('Compare Section 35 of the Constitution and Section 36 of the Police Act 2020'), true)
  assert.equal(estimateAiCostUsd('openai/gpt-4.1-mini', { promptTokens: 1_000_000, completionTokens: 500_000 }), 1.2)
  assert.equal(estimateAiCostUsd('unknown/model', { promptTokens: 1000, completionTokens: 1000 }), 0)
})

test('canUseGemini and Gemini pricing enforce ZDR boundaries deterministically', () => {
  assert.equal(canUseGemini(DATA_CLASSES.A_PUBLIC, false), true)
  assert.equal(canUseGemini(DATA_CLASSES.B_PRIVATE_DOC, false), false)
  assert.equal(canUseGemini(DATA_CLASSES.B_PRIVATE_DOC, true), true)
  assert.equal(canUseGemini(DATA_CLASSES.C_USER_PII, false), false)
  assert.equal(canUseGemini(DATA_CLASSES.C_USER_PII, true), true)
  assert.equal(canUseGemini(DATA_CLASSES.D_SECRET, true), false)
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-2.5-flash')
  assert.ok(estimateAiCostUsd(DEFAULT_GEMINI_MODEL, { promptTokens: 1_000_000, completionTokens: 1_000_000 }) > 0)
})
