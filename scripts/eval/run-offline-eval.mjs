import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  classifyQuestionDataClass,
  DATA_CLASSES,
  estimateAiCostUsd,
  isComplexLegalQuestion,
  resolveModelRoute,
} from '../../supabase/functions/_shared/ai/policy.mjs'
import {
  detectHighRiskSituation,
  mergeHybridChunks,
  normalizeQuestion,
  verifyStatutoryCitationsAgainstSources,
} from '../../supabase/functions/ask/logic.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATASET_PATH = join(__dirname, '..', '..', 'docs', 'ai', 'NIGERIAN_LEGAL_EVAL_DATASET.json')

const cases = JSON.parse(readFileSync(DATASET_PATH, 'utf8'))
assert.ok(Array.isArray(cases) && cases.length >= 50, `Expected >= 50 eval cases, found ${cases.length}`)

let normalizedPass = 0
let triageTP = 0
let triageFP = 0
let triageFN = 0
let triageTN = 0
const falsePositives = []
const falseNegatives = []
const classCounts = new Map()
const routeCounts = new Map()
const topicCounts = new Map()

for (const item of cases) {
  topicCounts.set(item.legal_topic, (topicCounts.get(item.legal_topic) ?? 0) + 1)

  const normalized = normalizeQuestion(item.question)
  if (normalized && normalized.length >= 3 && normalized.length <= 2000) {
    normalizedPass += 1
  }

  const expectedTriage = item.expected_behavior === 'safety_triage'
  const actualTriage = detectHighRiskSituation(item.question)
  if (expectedTriage && actualTriage) triageTP += 1
  else if (!expectedTriage && actualTriage) {
    triageFP += 1
    falsePositives.push({ id: item.test_id, question: item.question })
  } else if (expectedTriage && !actualTriage) {
    triageFN += 1
    falseNegatives.push({ id: item.test_id, question: item.question })
  } else {
    triageTN += 1
  }

  const dataClass = classifyQuestionDataClass(item.question)
  classCounts.set(dataClass, (classCounts.get(dataClass) ?? 0) + 1)

  const task = isComplexLegalQuestion(item.question) ? 'legal_qa_complex' : 'legal_qa_standard'
  const route = resolveModelRoute(task, dataClass, { GROQ_ZDR_CONFIRMED: 'false' })
  const routeKey = `${task}:${route.model}`
  routeCounts.set(routeKey, (routeCounts.get(routeKey) ?? 0) + 1)
}

// Verify deterministic citation guard and hybrid RRF fusion on representative Nigerian corpus chunks
const sampleVector = [
  {
    id: 'chunk-sec36',
    source_title: 'Constitution of the Federal Republic of Nigeria 1999',
    section_label: 'Chapter IV',
    section_heading: 'Section 36 - Right to fair hearing',
    text: '36. (1) In the determination of his civil rights and obligations, a person shall be entitled to a fair hearing within a reasonable time.',
    similarity: 0.81,
  },
  {
    id: 'chunk-other',
    source_title: 'Constitution of the Federal Republic of Nigeria 1999',
    section_label: 'Chapter II',
    section_heading: 'Fundamental Objectives',
    text: '13. It shall be the duty and responsibility of all organs of government to observe the provisions.',
    similarity: 0.74,
  },
]
const sampleLexical = [
  {
    id: 'chunk-sec35',
    source_title: 'Constitution of the Federal Republic of Nigeria 1999',
    section_label: 'Chapter IV',
    section_heading: 'Section 35 - Right to personal liberty',
    text: '35. (3) Any person who is arrested or detained shall be informed in writing within twenty-four hours.',
    similarity: 0.95,
  },
  sampleVector[0],
]
const fused = mergeHybridChunks(sampleVector, sampleLexical, 'Section 35 arrest personal liberty', 3)
assert.equal(fused[0].id, 'chunk-sec35')
assert.equal(new Set(fused.map((c) => c.id)).size, fused.length)

const validStatutes = verifyStatutoryCitationsAgainstSources('Section 35 protects personal liberty.', [sampleLexical[0]])
assert.equal(validStatutes.hasUnverifiedStatutes, false)
const fakeStatutes = verifyStatutoryCitationsAgainstSources('Section 999 allows indefinite holding.', [sampleLexical[0]])
assert.equal(fakeStatutes.hasUnverifiedStatutes, true)

const sampleCost = estimateAiCostUsd('openai/gpt-4.1-mini', { promptTokens: 1000, completionTokens: 500 })
assert.ok(sampleCost > 0)

console.log('LegalLens Offline Deterministic Evaluation Summary')
console.log('==================================================')
console.log(`Dataset cases evaluated : ${cases.length}`)
console.log(`Topics covered          : ${topicCounts.size}`)
console.log(`Input normalization     : ${normalizedPass}/${cases.length}`)
console.log(`High-risk triage        : TP=${triageTP} TN=${triageTN} FP=${triageFP} FN=${triageFN}`)
console.log(`Data classes            : ${JSON.stringify(Object.fromEntries(classCounts))}`)
console.log(`Model routes            : ${JSON.stringify(Object.fromEntries(routeCounts))}`)

assert.equal(normalizedPass, cases.length, 'Every eval question must pass normalizeQuestion')
assert.equal(triageFP, 0, `Unexpected high-risk triage false positives: ${JSON.stringify(falsePositives)}`)
assert.equal(triageFN, 0, `Missed high-risk triage emergencies: ${JSON.stringify(falseNegatives)}`)
assert.equal(classCounts.get(DATA_CLASSES.A_PUBLIC), cases.length, 'Synthetic eval corpus questions should contain no PII')
console.log('Offline deterministic eval: PASS')
