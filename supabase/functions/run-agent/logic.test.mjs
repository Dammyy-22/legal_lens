import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_REGISTRY,
  buildCitationVerificationMatrix,
  evaluateCompliancePosture,
  extractLegalReferences,
} from './logic.mjs'

test('AGENT_REGISTRY defines all 10 specialized agents with valid consent keys and bounded step limits', () => {
  const expectedIds = [
    'legal_research',
    'legal_assistant',
    'document_intelligence',
    'contract_review',
    'legal_rights',
    'scenario_analysis',
    'case_analysis',
    'legal_drafting',
    'citation_verification',
    'legal_compliance',
  ]
  assert.deepEqual(Object.keys(AGENT_REGISTRY), expectedIds)

  const validConsentKeys = new Set(['legalQa', 'privateDocuments', 'drafting'])
  for (const id of expectedIds) {
    const agent = AGENT_REGISTRY[id]
    assert.equal(agent.id, id)
    assert.ok(agent.maxSteps >= 1 && agent.maxSteps <= 3)
    assert.ok(validConsentKeys.has(agent.consentKey))
    assert.ok(Array.isArray(agent.allowedTools) && agent.allowedTools.length >= 2)
  }
})

test('extractLegalReferences extracts section, chapter, and statute identifiers safely', () => {
  const refs = extractLegalReferences(
    'Under Section 36(1) of the Constitution and Chapter IV, plus NDPA 2023 and Police Act 2020.',
    5,
  )
  assert.ok(refs.some((r) => /Section 36\(1\)/i.test(r)))
  assert.ok(refs.some((r) => /Chapter IV/i.test(r)))
  assert.ok(refs.some((r) => /NDPA 2023/i.test(r)))
  assert.ok(refs.some((r) => /Police Act 2020/i.test(r)))
})

test('buildCitationVerificationMatrix distinguishes verified tokens, missing tokens, and repealed Cap P19', () => {
  const matrix = buildCitationVerificationMatrix(
    ['Section 36', 'Police Act Cap P19 LFN 2004', 'Section 999'],
    [
      {
        source_title: 'Constitution of the Federal Republic of Nigeria 1999',
        section_label: 'Section 36',
        section_heading: 'Right to fair hearing',
        text: 'In the determination of civil rights and obligations, every person is entitled to a fair hearing.',
      },
    ],
  )

  assert.equal(matrix[0].status, 'VERIFIED_IN_CORPUS')
  assert.equal(matrix[1].status, 'REPEALED_WARNING')
  assert.equal(matrix[2].status, 'NOT_FOUND_IN_CORPUS')
})

test('evaluateCompliancePosture scores full posture at 100 low risk and penalizes gaps accurately', () => {
  const perfect = evaluateCompliancePosture({
    has_privacy_notice: true,
    has_consent_records: true,
    has_dpa_with_vendors: true,
    has_breach_response_plan: true,
    has_security_controls: true,
    has_dpo_contact: true,
    processes_cross_border: true,
    has_cross_border_safeguards: true,
  })
  assert.equal(perfect.score, 100)
  assert.equal(perfect.riskTier, 'low')
  assert.equal(perfect.findings.length, 0)

  const weak = evaluateCompliancePosture({
    processes_cross_border: true,
    has_cross_border_safeguards: false,
  })
  assert.equal(weak.score, 0)
  assert.equal(weak.riskTier, 'high')
  assert.ok(weak.findings.length >= 6)
})
