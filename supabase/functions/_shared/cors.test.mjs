import assert from 'node:assert/strict'
import test from 'node:test'

import { buildCorsHeaders } from './cors.mjs'

test('buildCorsHeaders fails closed when ALLOWED_ORIGINS is empty', () => {
  const headers = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'https://evil.example' },
  }), 'POST, OPTIONS', '')

  assert.equal('Access-Control-Allow-Origin' in headers, false)
  assert.equal(headers.Vary, 'Origin')
})

test('buildCorsHeaders echoes exact origin when present in ALLOWED_ORIGINS', () => {
  const headers = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'https://app.legallens.ng' },
  }), 'POST, OPTIONS', 'https://legallens.ng, https://app.legallens.ng')

  assert.equal(headers['Access-Control-Allow-Origin'], 'https://app.legallens.ng')
  assert.equal(headers.Vary, 'Origin')
})

test('buildCorsHeaders omits Access-Control-Allow-Origin for disallowed origins', () => {
  const headers = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'https://evil.example' },
  }), 'POST, OPTIONS', 'https://legallens.ng, https://app.legallens.ng')

  assert.equal('Access-Control-Allow-Origin' in headers, false)
  assert.equal(headers.Vary, 'Origin')
})
