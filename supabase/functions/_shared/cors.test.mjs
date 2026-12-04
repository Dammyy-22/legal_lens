import assert from 'node:assert/strict'
import test from 'node:test'

import { buildCorsHeaders } from './cors.mjs'

test('buildCorsHeaders returns wildcard in local/dev when ALLOWED_ORIGINS is empty', () => {
  const headers = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'http://localhost:3000' },
  }), 'POST, OPTIONS', '')

  assert.equal(headers['Access-Control-Allow-Origin'], '*')
  assert.equal(headers.Vary, undefined)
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
