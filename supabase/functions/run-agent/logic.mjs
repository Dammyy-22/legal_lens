export const AGENT_REGISTRY = Object.freeze({
  legal_research: {
    id: 'legal_research',
    name: 'Legal Research Agent',
    category: 'research',
    consentKey: 'legalQa',
    description: 'Decomposes research queries, runs parallel hybrid corpus search, and synthesizes cited findings with unresolved gaps.',
    allowedTools: ['hybrid_corpus_search', 'citation_verifier', 'grounded_synthesis'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
  legal_assistant: {
    id: 'legal_assistant',
    name: 'Legal Assistant Agent',
    category: 'assistance',
    consentKey: 'legalQa',
    description: 'Identifies legal issues, explains relevant Nigerian provisions in plain language, and outlines practical next steps.',
    allowedTools: ['safety_triage', 'hybrid_corpus_search', 'grounded_synthesis'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
  document_intelligence: {
    id: 'document_intelligence',
    name: 'Document Intelligence Agent',
    category: 'documents',
    consentKey: 'privateDocuments',
    description: 'Extracts obligations, key dates, risks, and cited passages from an uploaded private document.',
    allowedTools: ['owner_document_chunks', 'document_citation_guard'],
    maxSteps: 3,
    requiresDocument: true,
    requiresMatter: false,
  },
  contract_review: {
    id: 'contract_review',
    name: 'Contract Review Agent',
    category: 'documents',
    consentKey: 'privateDocuments',
    description: 'Reviews contract terms against retrieved document passages and cross-references relevant Nigerian statutory safeguards.',
    allowedTools: ['owner_document_chunks', 'hybrid_corpus_search', 'document_citation_guard'],
    maxSteps: 3,
    requiresDocument: true,
    requiresMatter: false,
  },
  legal_rights: {
    id: 'legal_rights',
    name: 'Legal Rights Agent',
    category: 'rights',
    consentKey: 'legalQa',
    description: 'Explains constitutional, police, workplace, tenant, consumer, or data rights from verified Nigerian sources.',
    allowedTools: ['safety_triage', 'hybrid_corpus_search', 'citation_verifier'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
  scenario_analysis: {
    id: 'scenario_analysis',
    name: 'Scenario Analysis Agent',
    category: 'analysis',
    consentKey: 'legalQa',
    description: 'Breaks down hypothetical fact patterns into legal issues, applicable statutory rules, interpretations, and uncertainty.',
    allowedTools: ['safety_triage', 'hybrid_corpus_search', 'citation_verifier'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
  case_analysis: {
    id: 'case_analysis',
    name: 'Case Analysis Agent',
    category: 'matters',
    consentKey: 'privateDocuments',
    description: 'Builds an owner-scoped chronology, summarizes notes and linked evidence, and flags deadlines and gaps on a Matter.',
    allowedTools: ['owner_matter_reader', 'owner_document_chunks', 'grounded_synthesis'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: true,
  },
  legal_drafting: {
    id: 'legal_drafting',
    name: 'Legal Drafting Agent',
    category: 'drafting',
    consentKey: 'drafting',
    description: 'Checks missing template inputs, retrieves relevant verified principles, and generates an annotated preliminary draft.',
    allowedTools: ['template_validator', 'hybrid_corpus_search', 'draft_leakage_guard'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
  citation_verification: {
    id: 'citation_verification',
    name: 'Citation Verification Agent',
    category: 'verification',
    consentKey: 'legalQa',
    description: 'Extracts statutory/section references from supplied text and deterministically checks each against the verified corpus.',
    allowedTools: ['reference_extractor', 'hybrid_corpus_search', 'deterministic_citation_matrix'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
  legal_compliance: {
    id: 'legal_compliance',
    name: 'Legal Compliance Agent',
    category: 'compliance',
    consentKey: 'legalQa',
    description: 'Evaluates NDPA 2023 and Nigerian business compliance posture, identifies gaps, and builds an actionable checklist.',
    allowedTools: ['compliance_rule_evaluator', 'hybrid_corpus_search', 'grounded_synthesis'],
    maxSteps: 3,
    requiresDocument: false,
    requiresMatter: false,
  },
})

export function extractLegalReferences(text, maxRefs = 5) {
  const input = String(text ?? '')
  const refs = new Set()

  for (const match of input.matchAll(/\b(?:sections?|sec\.?|s\.)\s+\d+[a-z]*(?:\(\d+\))?/gi)) {
    refs.add(match[0].trim())
    if (refs.size >= maxRefs) break
  }
  for (const match of input.matchAll(/\bchapter\s+(?:[ivxlcdm]+|\d+)\b/gi)) {
    if (refs.size >= maxRefs) break
    refs.add(match[0].trim())
  }
  for (const match of input.matchAll(/\b(?:Police Act 2020|Labour Act|FCCPA 2018|Constitution|NDPA 2023|CAMA 2020|ACJA 2015|Evidence Act)\b/gi)) {
    if (refs.size >= maxRefs) break
    refs.add(match[0].trim())
  }

  return [...refs].slice(0, maxRefs)
}

export function buildCitationVerificationMatrix(references = [], chunks = []) {
  const safeChunks = Array.isArray(chunks) ? chunks : []
  const haystack = safeChunks
    .map((c) => `${c.source_title ?? ''} ${c.section_label ?? ''} ${c.section_heading ?? ''} ${c.text ?? ''}`)
    .join('\n')
    .toLowerCase()

  return references.map((ref) => {
    const rawRef = String(ref).trim()
    const normalized = rawRef.toLowerCase()
    const isRepealedCapP19 = /\bcap\.?\s*p19\b/i.test(normalized)
    if (isRepealedCapP19) {
      return {
        reference: ref,
        status: 'REPEALED_WARNING',
        note: 'Police Act Cap P19 LFN 2004 was repealed by the Nigeria Police Act 2020.',
      }
    }

    // Require statute/act title AND section context together (fixes "Fake Act 2099" falsely matching "Part 1").
    const sectionMatch = normalized.match(/\b(?:sections?|sec\.?|s\.)\s*(\d+[a-z]*)\b/i)
    const ofStatuteMatch = normalized.match(/\bof\s+(?:the\s+)?([a-z0-9\s]+)$/i)
    const statuteWords = ofStatuteMatch
      ? ofStatuteMatch[1].replace(/\b(the|act|law|nigeria|nigerian)\b/gi, ' ').trim().split(/\s+/).filter((w) => w.length >= 3)
      : []

    let found = false
    if (safeChunks.length > 0) {
      if (sectionMatch) {
        const secNum = sectionMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const secRegex = new RegExp(`\\b(?:sections?|sec\\.?|s\\.|§)\\s*${secNum}\\b`, 'i')
        const labelRegex = new RegExp(`^\\s*${secNum}(?:\\s|$|\\(|\\.|-)`, 'i')
        found = safeChunks.some((c) => {
          const chunkTitle = String(c.source_title ?? '').toLowerCase()
          const chunkBody = `${c.section_label ?? ''} ${c.section_heading ?? ''} ${c.text ?? ''}`
          const sectionHit = secRegex.test(chunkBody) || labelRegex.test(String(c.section_label ?? ''))
          if (!sectionHit) return false
          if (statuteWords.length === 0) return true
          return statuteWords.every((w) => chunkTitle.includes(w) || chunkBody.toLowerCase().includes(w))
        })
      } else {
        const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        found = new RegExp(`\\b${escaped}\\b`, 'i').test(haystack)
      }
    }

    return {
      reference: ref,
      status: found ? 'VERIFIED_IN_CORPUS' : 'NOT_FOUND_IN_CORPUS',
      note: found
        ? 'Matching provision context located in retrieved verified corpus passages.'
        : 'Not located in the current verified LegalLens corpus; verify against primary official legislation.',
    }
  })
}

export function evaluateCompliancePosture(profile = {}) {
  const answers = profile && typeof profile === 'object' ? profile : {}
  let score = 100
  const findings = []
  const recommendations = []

  const checks = [
    {
      key: 'has_privacy_notice',
      penalty: 18,
      finding: 'Public NDPA-aligned privacy notice is missing or incomplete.',
      rec: 'Publish a clear privacy policy identifying controller identity, lawful bases, retention, and NDPC complaint rights.',
    },
    {
      key: 'has_consent_records',
      penalty: 15,
      finding: 'Verifiable consent capture and withdrawal logs are not confirmed.',
      rec: 'Implement timestamped, withdrawable consent logs for consent-based processing.',
    },
    {
      key: 'has_dpa_with_vendors',
      penalty: 15,
      finding: 'Written Data Processing Agreements (DPAs) with third-party processors are not in place.',
      rec: 'Execute DPAs defining processor instructions, security safeguards, and breach reporting timelines.',
    },
    {
      key: 'has_breach_response_plan',
      penalty: 16,
      finding: 'Personal data breach response and notification procedure is missing.',
      rec: 'Document a 72-hour internal escalation & NDPC/data-subject notification runbook.',
    },
    {
      key: 'has_security_controls',
      penalty: 16,
      finding: 'Encryption, least-privilege access control, and audit logging are not confirmed.',
      rec: 'Enforce role-based access control, TLS/storage encryption, and regular access reviews.',
    },
    {
      key: 'has_dpo_contact',
      penalty: 10,
      finding: 'Designated Data Protection Officer (DPO) or privacy contact is not assigned.',
      rec: 'Designate a privacy contact/DPO and assess NDPC Major Importance registration criteria.',
    },
  ]

  for (const item of checks) {
    if (answers[item.key] !== true) {
      score -= item.penalty
      findings.push(item.finding)
      recommendations.push(item.rec)
    }
  }

  if (answers.processes_cross_border === true && answers.has_cross_border_safeguards !== true) {
    score -= 10
    findings.push('Cross-border transfers lack documented adequacy or contractual safeguards.')
    recommendations.push('Document transfer legal basis and standard contractual safeguards under NDPA.')
  }

  score = Math.max(0, Math.min(100, score))
  const riskTier = score >= 80 ? 'low' : score >= 50 ? 'moderate' : 'high'
  return { score, riskTier, findings, recommendations }
}
