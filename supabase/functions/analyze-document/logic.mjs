export const ANALYSIS_TYPES = Object.freeze({
  summary: {
    label: 'Document Summary',
    instruction:
      'Produce a clear, neutral structured summary covering: (1) Document Type & Apparent Purpose, (2) Parties or Entities Mentioned, (3) Key Dates, Terms & Obligations Expressly Stated, and (4) Items to Verify with a Qualified Lawyer.',
  },
  contract_review: {
    label: 'Contract Review',
    instruction:
      'Review the retrieved contract passages using these headings: (1) Commercial & Payment Terms, (2) Term, Renewal & Termination Provisions, (3) Liability, Indemnity & Dispute Clauses, (4) Unclear or One-Sided Wording, and (5) Questions for a Nigerian Lawyer.',
  },
  clauses: {
    label: 'Clause Extraction',
    instruction:
      'Extract and group the key operative clauses expressly present in the retrieved passages (e.g., Payment, Term/Termination, Confidentiality, Intellectual Property, Dispute Resolution, Notices), quoting or citing exact passage refs for each.',
  },
  risks: {
    label: 'Risk Identification',
    instruction:
      'Identify practical and legal risk signals grounded strictly in the retrieved passages (such as vague obligations, unilateral termination, uncapped liability, missing notice timelines, or automatic renewal). State clearly when passages are incomplete and do not constitute a legal opinion.',
  },
  missing_clauses: {
    label: 'Missing-Clause Check',
    instruction:
      'Based on the document type apparent in the retrieved passages, note standard protective or operational topics that DO NOT appear in the retrieved passages (such as governing law, notice period, dispute resolution, confidentiality, or termination mechanics). Explicitly state that absent clauses might appear in unretrieved pages of the full file.',
  },
  comparison: {
    label: 'Document Comparison',
    instruction:
      'Compare Document A and Document B using only the retrieved passages from each under these headings: (1) Shared Provisions, (2) Key Differences in Obligations, Dates & Amounts, and (3) Provisions Present in Only One Document. Always identify whether a point comes from Document A or Document B.',
  },
})

export function buildBoundedDocumentContext(chunks = [], maxChars = 28_000, labelPrefix = '') {
  const blocks = []
  let usedChars = 0
  for (const chunk of Array.isArray(chunks) ? chunks : []) {
    if (!chunk || typeof chunk.id !== 'string' || typeof chunk.text !== 'string') continue
    const location = chunk.page_number
      ? `Page ${chunk.page_number}`
      : `Text section ${(chunk.chunk_index ?? 0) + 1}`
    const prefix = labelPrefix ? `${String(labelPrefix).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')} · ` : ''
    const escapedText = chunk.text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const block = `<source ref="${chunk.id}" location="${prefix}${location}">\n<content>\n${escapedText}\n</content>\n</source>`
    if (usedChars + block.length > maxChars && blocks.length > 0) break
    blocks.push(block.slice(0, maxChars))
    usedChars += block.length
  }
  return blocks.join('\n\n')
}
