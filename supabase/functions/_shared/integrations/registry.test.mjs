import assert from 'node:assert/strict'
import test from 'node:test'

import { getIntegrationStatus, INTEGRATION_REGISTRY } from './registry.mjs'

test('INTEGRATION_REGISTRY defines core providers without secret values', () => {
  assert.ok(INTEGRATION_REGISTRY.openrouter)
  assert.ok(INTEGRATION_REGISTRY.groq)
  assert.ok(INTEGRATION_REGISTRY.gemini)
  assert.ok(INTEGRATION_REGISTRY.unlimited_ocr)
  assert.ok(INTEGRATION_REGISTRY.laws_africa)

  for (const spec of Object.values(INTEGRATION_REGISTRY)) {
    assert.ok(spec.timeoutMs > 0)
    assert.ok(Array.isArray(spec.requiredEnvVars) && spec.requiredEnvVars.length >= 1)
  }
})

test('getIntegrationStatus reports boolean configuration status without leaking env values', () => {
  const status = getIntegrationStatus({
    OPENROUTER_API_KEY: 'placeholder-test-value',
    LAWS_AFRICA_API_TOKEN: '   ',
  })

  assert.equal(status.openrouter.configured, true)
  assert.equal(status.groq.configured, false)
  assert.equal(status.gemini.configured, false)
  assert.equal(status.laws_africa.configured, false)
  assert.equal(JSON.stringify(status).includes('placeholder-test-value'), false)
})
