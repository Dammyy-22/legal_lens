import assert from 'node:assert/strict'
import test from 'node:test'

import { ANALYSIS_TYPES, buildBoundedDocumentContext } from './logic.mjs'

test('ANALYSIS_TYPES exposes all 6 document intelligence modes with instructions', () => {
  const expectedKeys = [
    'summary',
    'contract_review',
    'clauses',
    'risks',
    'missing_clauses',
    'comparison',
  ]
  assert.deepEqual(Object.keys(ANALYSIS_TYPES), expectedKeys)
  for (const key of expectedKeys) {
    assert.ok(ANALYSIS_TYPES[key].label.length > 0)
    assert.ok(ANALYSIS_TYPES[key].instruction.length > 20)
  }
})

test('buildBoundedDocumentContext escapes XML brackets, labels locations, and enforces maxChars budget', () => {
  const chunks = [
    { id: 'c1', page_number: 2, chunk_index: 0, text: 'Party A <shall> pay within 14 days.' },
    { id: 'c2', page_number: null, chunk_index: 3, text: 'B'.repeat(500) },
  ]

  const built = buildBoundedDocumentContext(chunks, 350, 'Doc A')
  assert.match(built, /<source ref="c1" location="Doc A · Page 2">/)
  assert.match(built, /Party A &lt;shall&gt; pay within 14 days\./)
  assert.ok(!built.includes('ref="c2"'), 'second chunk exceeding maxChars after first block should be omitted')

  const noPrefix = buildBoundedDocumentContext([{ id: 'c3', page_number: null, chunk_index: 1, text: 'Clause text' }])
  assert.match(noPrefix, /location="Text section 2"/)
})
