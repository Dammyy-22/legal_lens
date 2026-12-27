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

test('buildCorsHeaders allows matching loopback twin on exact same scheme and port', () => {
  const localhostToLoopback = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'http://127.0.0.1:3000' },
  }), 'POST, OPTIONS', 'http://localhost:3000')
  assert.equal(localhostToLoopback['Access-Control-Allow-Origin'], 'http://127.0.0.1:3000')

  const loopbackToLocalhost = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'http://localhost:3000' },
  }), 'POST, OPTIONS', 'http://127.0.0.1:3000')
  assert.equal(loopbackToLocalhost['Access-Control-Allow-Origin'], 'http://localhost:3000')
})

test('buildCorsHeaders rejects loopback origin on a different port or scheme', () => {
  const wrongPort = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'http://127.0.0.1:3001' },
  }), 'POST, OPTIONS', 'http://localhost:3000')
  assert.equal('Access-Control-Allow-Origin' in wrongPort, false)

  const wrongScheme = buildCorsHeaders(new Request('https://example.test', {
    headers: { Origin: 'https://127.0.0.1:3000' },
  }), 'POST, OPTIONS', 'http://localhost:3000')
  assert.equal('Access-Control-Allow-Origin' in wrongScheme, false)
})
