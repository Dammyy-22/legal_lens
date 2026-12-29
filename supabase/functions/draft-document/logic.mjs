export const DRAFT_TEMPLATES = Object.freeze({
  information_request: {
    label: 'Request information or records',
    category: 'correspondence',
    instruction: 'A neutral request for information or copies of records',
    requiredFields: ['recipient_name', 'records_requested', 'timeframe'],
    fieldLabels: {
      recipient_name: 'Recipient name or organization',
      records_requested: 'Specific records or details requested',
      timeframe: 'Relevant dates or period covered',
    },
    clauseExplanations: [
      'Identification of Records: Specifies exact documents requested to reduce ambiguity.',
      'Response Channel: States how and where the recipient can send copies.',
    ],
  },
  repair_request: {
    label: 'Report a repair issue',
    category: 'correspondence',
    instruction: 'A polite request to a property manager or landlord to inspect or address a reported repair issue',
    requiredFields: ['recipient_name', 'property_address', 'issue_description'],
    fieldLabels: {
      recipient_name: 'Landlord or property manager',
      property_address: 'Property address / unit',
      issue_description: 'Description of defect and when it started',
    },
    clauseExplanations: [
      'Factual Defect Notice: Documents the issue and date reported for tenancy records.',
      'Inspection Scheduling: Requests reasonable inspection access without threats.',
    ],
  },
  consumer_complaint: {
    label: 'Write to a seller or service provider',
    category: 'correspondence',
    instruction: 'A factual complaint to a seller or service provider requesting a response or proposed resolution',
    requiredFields: ['recipient_name', 'purchase_details', 'issue_description', 'requested_resolution'],
    fieldLabels: {
      recipient_name: 'Business or service provider name',
      purchase_details: 'Order/receipt reference and purchase date',
      issue_description: 'Defect or service failure',
      requested_resolution: 'Repair, replacement, refund, or explanation requested',
    },
    clauseExplanations: [
      'Transaction Reference: Ties the complaint to a verifiable receipt or booking.',
      'Proposed Resolution: States the specific remedy sought clearly.',
    ],
  },
  workplace_records: {
    label: 'Request workplace records or clarification',
    category: 'correspondence',
    instruction: 'A neutral request to an employer for clarification or copies of employment records',
    requiredFields: ['recipient_name', 'records_requested'],
    fieldLabels: {
      recipient_name: 'Employer / HR contact',
      records_requested: 'Employment contract, payslips, or written clarification sought',
    },
    clauseExplanations: [
      'Record Request: Keeps workplace communication factual and documented.',
    ],
  },
  meeting_follow_up: {
    label: 'Summarize a conversation',
    category: 'correspondence',
    instruction: 'A neutral summary of a conversation, listing points the sender wants confirmed',
    requiredFields: ['recipient_name', 'meeting_date', 'key_points'],
    fieldLabels: {
      recipient_name: 'Recipient name',
      meeting_date: 'Date of meeting or call',
      key_points: 'Key points discussed and next actions',
    },
    clauseExplanations: [
      'Confirmation Request: Invites written confirmation or correction of stated points.',
    ],
  },
  demand_letter: {
    label: 'Formal demand letter (preliminary)',
    category: 'letter',
    instruction: 'A calm, factual preliminary demand letter setting out background facts, unpaid sum or unfulfilled obligation, and a requested response date',
    requiredFields: ['sender_name', 'recipient_name', 'obligation_summary', 'amount_or_remedy', 'response_deadline'],
    fieldLabels: {
      sender_name: 'Sender full name / entity',
      recipient_name: 'Recipient full name / entity',
      obligation_summary: 'Agreement, invoice, or transaction background',
      amount_or_remedy: 'Exact sum owed or action requested',
      response_deadline: 'Requested response date',
    },
    clauseExplanations: [
      'Background & Obligation: Summarizes the factual basis from your inputs.',
      'Requested Action & Timeline: States what is requested and by when, without making unsupported legal threats.',
    ],
  },
  complaint_letter: {
    label: 'Formal regulatory or service complaint letter',
    category: 'letter',
    instruction: 'A structured formal complaint letter summarizing chronology, supporting attachments, and requested corrective action',
    requiredFields: ['sender_name', 'recipient_name', 'incident_chronology', 'requested_resolution'],
    fieldLabels: {
      sender_name: 'Complainant name',
      recipient_name: 'Agency, institution, or company addressed',
      incident_chronology: 'Chronology of events and prior steps taken',
      requested_resolution: 'Specific corrective action requested',
    },
    clauseExplanations: [
      'Chronology of Events: Organizes dates and prior correspondence for reviewers.',
      'Attachments List: Flags receipts or records to enclose before sending.',
    ],
  },
  employment_agreement: {
    label: 'Employment Agreement (Nigeria)',
    category: 'agreement',
    instruction: 'A structured preliminary Nigerian employment agreement covering role, probation, remuneration, working hours, leave, confidentiality, and termination notice using placeholders for missing terms',
    requiredFields: ['employer_name', 'employee_name', 'job_title', 'start_date', 'salary_and_pay_cycle', 'notice_period'],
    fieldLabels: {
      employer_name: 'Employer legal name & address',
      employee_name: 'Employee full name',
      job_title: 'Role / job title & duties',
      start_date: 'Commencement date',
      salary_and_pay_cycle: 'Gross/net pay and payment schedule',
      notice_period: 'Termination notice period',
    },
    clauseExplanations: [
      'Scope & Written Particulars: Captures role, workplace, and start date.',
      'Remuneration & Deductions: States salary, pay date, and statutory deduction placeholders.',
      'Termination & Notice: Sets mutual notice terms aligned with Nigerian practice (confirm Labour Act applicability for manual/clerical workers).',
      'Confidentiality & IP: Protects employer proprietary records during and after employment.',
    ],
  },
  tenancy_agreement: {
    label: 'Residential / Commercial Tenancy Agreement',
    category: 'agreement',
    instruction: 'A structured preliminary Nigerian tenancy agreement covering landlord, tenant, premises, term, rent, caution deposit, repair responsibilities, and notice placeholders qualified by state',
    requiredFields: ['landlord_name', 'tenant_name', 'property_address', 'tenancy_term', 'annual_rent', 'state'],
    fieldLabels: {
      landlord_name: 'Landlord name',
      tenant_name: 'Tenant name',
      property_address: 'Premises address',
      tenancy_term: 'Term / duration (e.g., 1 year fixed)',
      annual_rent: 'Rent amount & payment timing',
      state: 'Nigerian State / FCT where property is located',
    },
    clauseExplanations: [
      'Premises & Term: Identifies the exact property, start date, and duration.',
      'Rent & Caution Deposit: Specifies rent schedule, service charges, and deposit return terms.',
      'Repair Covenants: Allocates structural vs. internal day-to-day maintenance.',
      'State Law Qualification: Tenancy and quit-notice rules vary by Nigerian state; verify local statute before execution.',
    ],
  },
  service_agreement: {
    label: 'Service Agreement',
    category: 'agreement',
    instruction: 'A structured preliminary service agreement covering scope of services, deliverables, fees, payment milestones, acceptance, liability cap placeholder, and termination',
    requiredFields: ['client_name', 'provider_name', 'services_scope', 'fees_and_schedule'],
    fieldLabels: {
      client_name: 'Client legal name',
      provider_name: 'Service provider legal name',
      services_scope: 'Description of services & deliverables',
      fees_and_schedule: 'Fee structure and invoicing schedule',
    },
    clauseExplanations: [
      'Scope & Deliverables: Prevents scope creep by tying fees to defined outputs.',
      'Payment & Late Fee Placeholders: Sets clear invoice milestones.',
      'Intellectual Property & Confidentiality: Clarifies ownership of deliverables upon payment.',
    ],
  },
  consultancy_agreement: {
    label: 'Independent Consultancy Agreement',
    category: 'agreement',
    instruction: 'A structured preliminary independent consultancy agreement emphasizing independent-contractor status, deliverables, fees, tax responsibility, confidentiality, and termination',
    requiredFields: ['client_name', 'consultant_name', 'deliverables', 'fee_terms'],
    fieldLabels: {
      client_name: 'Client organization',
      consultant_name: 'Consultant name / firm',
      deliverables: 'Advisory scope & deliverables',
      fee_terms: 'Retainer or milestone fees',
    },
    clauseExplanations: [
      'Independent Contractor Status: Distinguishes consultancy from employment.',
      'Tax & Statutory Remittance: Notes each party handles its own applicable taxes.',
      'Work Product & Confidentiality: Protects client sensitive data and defines deliverable rights.',
    ],
  },
  nda: {
    label: 'Non-Disclosure Agreement (NDA)',
    category: 'agreement',
    instruction: 'A structured preliminary Nigerian confidentiality / non-disclosure agreement (mutual or one-way) defining confidential information, exclusions, permitted disclosures, term, and return of materials',
    requiredFields: ['disclosing_party', 'receiving_party', 'purpose', 'duration_years'],
    fieldLabels: {
      disclosing_party: 'Disclosing party (or Party A)',
      receiving_party: 'Receiving party (or Party B)',
      purpose: 'Permitted business purpose',
      duration_years: 'Confidentiality duration (e.g., 3 years)',
    },
    clauseExplanations: [
      'Definition & Standard Exclusions: Excludes public-domain, independently developed, and legally compelled disclosures.',
      'Purpose Limitation: Restricts use strictly to the stated evaluation or transaction.',
      'Return / Destruction: Requires returning or destroying confidential records at termination.',
    ],
  },
  privacy_policy: {
    label: 'NDPA-Aligned Privacy Policy Draft',
    category: 'compliance',
    instruction: 'A structured preliminary privacy policy aligned with the Nigeria Data Protection Act (NDPA 2023) principles using only organization facts provided and clear bracketed placeholders for unverified details',
    requiredFields: ['organization_name', 'contact_email', 'data_collected', 'processing_purposes'],
    fieldLabels: {
      organization_name: 'Organization legal name',
      contact_email: 'Privacy / DPO contact email',
      data_collected: 'Categories of personal data collected',
      processing_purposes: 'Purposes and lawful bases',
    },
    clauseExplanations: [
      'Controller Identity & Contact: Identifies who controls the data and how data subjects reach the DPO/privacy desk.',
      'Lawful Bases & Retention: Lists categories, purposes, retention brackets, and cross-border transfer disclosures.',
      'Data Subject Rights: Summarizes access, correction, erasure, objection, withdrawal of consent, and NDPC complaint rights.',
    ],
  },
  terms_and_conditions: {
    label: 'Website / Platform Terms & Conditions',
    category: 'compliance',
    instruction: 'A structured preliminary website or digital service Terms & Conditions covering eligibility, acceptable use, fees/refunds placeholders, IP ownership, disclaimers, and dispute resolution',
    requiredFields: ['business_name', 'service_description', 'contact_email'],
    fieldLabels: {
      business_name: 'Business / platform name',
      service_description: 'Products or services offered',
      contact_email: 'Customer support email',
    },
    clauseExplanations: [
      'Acceptable Use & Accounts: Sets user account responsibilities and prohibited conduct.',
      'Consumer & Refund Terms: Flags alignment with fair consumer disclosures.',
      'Governing Law & Jurisdiction: Includes Nigerian governing-law placeholder.',
    ],
  },
  data_processing_agreement: {
    label: 'Data Processing Agreement (DPA)',
    category: 'compliance',
    instruction: 'A structured preliminary Data Processing Agreement between a Data Controller and Data Processor covering processing instructions, security safeguards, sub-processors, breach notification timeline, and cross-border controls',
    requiredFields: ['controller_name', 'processor_name', 'processing_subject', 'data_categories'],
    fieldLabels: {
      controller_name: 'Data Controller name',
      processor_name: 'Data Processor / Vendor name',
      processing_subject: 'Subject matter and duration of processing',
      data_categories: 'Types of personal data and data subjects',
    },
    clauseExplanations: [
      'Documented Instructions: Prohibits the processor from processing data for unrelated purposes.',
      'Security & Breach Notice: Requires technical safeguards and prompt breach notification.',
      'Sub-Processor & Audit Controls: Requires prior authorization and deletion/return at termination.',
    ],
  },
  mou: {
    label: 'Memorandum of Understanding (MoU)',
    category: 'agreement',
    instruction: 'A structured preliminary Memorandum of Understanding outlining party roles, shared objectives, non-binding vs. binding confidentiality/IP clauses, duration, and exit notice',
    requiredFields: ['party_a', 'party_b', 'shared_objective', 'duration'],
    fieldLabels: {
      party_a: 'First party name',
      party_b: 'Second party name',
      shared_objective: 'Purpose and collaboration scope',
      duration: 'Duration / review date',
    },
    clauseExplanations: [
      'Binding vs. Non-Binding Split: Clarifies which operational goals are non-binding and which clauses (confidentiality, IP, dispute notice) bind.',
      'Governance & Exit: Names points of contact and termination notice.',
    ],
  },
})

export function analyzeDraftInputs(draftType, structuredInputs = {}, rawFacts = '') {
  const template = DRAFT_TEMPLATES[draftType]
  if (!template) {
    return {
      missingFields: [],
      clauseExplanations: [],
      formattedFacts: String(rawFacts ?? '').trim(),
    }
  }

  const inputs = structuredInputs && typeof structuredInputs === 'object' ? structuredInputs : {}
  const missingFields = []
  const filledLines = []

  for (const field of template.requiredFields) {
    const rawVal = typeof inputs[field] === 'string' ? inputs[field].trim() : ''
    const label = template.fieldLabels[field] || field
    if (rawVal) {
      filledLines.push(`${label}: ${rawVal}`)
    } else if (!rawFacts || rawFacts.trim().length < 30) {
      missingFields.push({ field, label })
    } else {
      // Even with freeform facts, surface structured checklist reminders for agreements/compliance.
      if (template.category === 'agreement' || template.category === 'compliance' || template.category === 'letter') {
        missingFields.push({ field, label })
      }
    }
  }

  for (const [k, v] of Object.entries(inputs)) {
    if (template.requiredFields.includes(k)) continue
    if (typeof v === 'string' && v.trim()) {
      filledLines.push(`${k.replace(/_/g, ' ')}: ${v.trim()}`)
    }
  }

  const trimmedFacts = typeof rawFacts === 'string' ? rawFacts.trim() : ''
  const formattedFacts = [
    ...(filledLines.length > 0 ? ['Structured details provided:', ...filledLines] : []),
    ...(trimmedFacts ? [`Additional context / instructions:\n${trimmedFacts}`] : []),
  ].join('\n').trim()

  return {
    missingFields,
    clauseExplanations: [...template.clauseExplanations],
    formattedFacts,
  }
}

export function detectDraftPromptLeakage(text) {
  const value = String(text ?? '')
  return (
    /You are a writing assistant for (?:LegaLens|LegalLens)/i.test(value) ||
    /Treat all text inside <recipient> and <sender_facts>/i.test(value) ||
    /<sender_facts>[\s\S]*<\/sender_facts>/i.test(value) ||
    /\bTask type:\s*(?:A neutral|A polite|A factual|A structured)/i.test(value)
  )
}

export function validateDraftOutput(draft, maxChars = 16000) {
  const value = typeof draft === 'string' ? draft.trim() : ''
  if (!value) {
    return { ok: false, reason: 'empty', error: 'The draft could not be generated safely. Please try again.' }
  }
  if (value.length > maxChars) {
    return { ok: false, reason: 'too_long', error: 'The draft was too long to return safely. Try a shorter description.' }
  }
  if (detectDraftPromptLeakage(value)) {
    return { ok: false, reason: 'prompt_leakage', error: 'The draft could not be generated safely. Please rephrase your facts.' }
  }
  return { ok: true, draft: value }
}
