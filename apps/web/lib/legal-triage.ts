export const INTAKE_HANDOFF_STORAGE_KEY = 'legallens:intake_handoff'

export type IntakeHandoffPayload = {
  source: 'intake' | 'draft' | 'ask'
  title: string
  area?: string
  state?: string
  summary: string
  matterId?: string | null
}

export type ClarifyingChip = {
  label: string
  followUp: string
}

export type ClarifyingPromptGroup = {
  prompt: string
  chips: ClarifyingChip[]
}

export type VerificationBadge = {
  tone: 'verified' | 'caution' | 'review'
  label: string
  detail: string
}

export type DraftReviewStatus = 'first_draft' | 'waiting_lawyer_review' | 'reviewed'

export const DRAFT_REVIEW_OPTIONS: Array<{
  value: DraftReviewStatus
  label: string
  badgeClass: string
}> = [
  {
    value: 'first_draft',
    label: 'First draft',
    badgeClass: 'border-ink/15 bg-paper/60 text-ink-600',
  },
  {
    value: 'waiting_lawyer_review',
    label: 'Waiting for lawyer review',
    badgeClass: 'border-brass/40 bg-paper text-brass-600',
  },
  {
    value: 'reviewed',
    label: 'Reviewed',
    badgeClass: 'border-ink/20 bg-ink text-white',
  },
]

export function readDraftReviewStatus(inputs: unknown): DraftReviewStatus {
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) {
    return 'first_draft'
  }
  const raw = (inputs as Record<string, unknown>)._review_status
  if (raw === 'waiting_lawyer_review' || raw === 'reviewed' || raw === 'first_draft') {
    return raw
  }
  return 'first_draft'
}

export function getDraftReviewBadge(status: DraftReviewStatus) {
  return DRAFT_REVIEW_OPTIONS.find((opt) => opt.value === status) ?? DRAFT_REVIEW_OPTIONS[0]
}

const STATE_MENTION_RE =
  /\b(lagos|abuja|fct|rivers|kano|ogun|oyo|enugu|anambra|kaduna|delta|edo|imo|abia|akwa\s+ibom|plateau|cross\s+river|kwara|ondo|osun|ekiti|benue|borno|bayelsa|ebonyi|adamawa|bauchi|gombe|jigawa|katsina|kebbi|kogi|nasarawa|niger|sokoto|taraba|yobe|zamfara)\b/i

const TENANCY_STAGE_RE =
  /\b(quit\s+notice|7[- ]?day|seven[- ]?day|summons|hearing|evict(?:ed|ion)|bailiff|writ|court\s+order|deposit|repair)\b/i

const POLICE_STAGE_RE =
  /\b(stop(?:ped)?\s+on|roadblock|checkpoint|invit(?:ed|ation)|station|custody|cell|24\s*hours?|bail|search(?:ed)?\s+(?:my\s+)?phone|warrant)\b/i

const EMPLOYMENT_STAGE_RE =
  /\b(unpaid|salary|wages|owed|dismiss|terminat|fired|redundan|query|disciplinary|suspension|notice\s+period)\b/i

const CONSUMER_STAGE_RE =
  /\b(written\s+complaint|refund|fccpc|chargeback|bank\s+dispute|receipt|invoice|breach|demand\s+letter)\b/i

export function getClarifyingSuggestions(
  latestQuestion: string,
  conversationText = '',
): ClarifyingPromptGroup | null {
  const combined = `${conversationText}\n${latestQuestion}`.trim()
  if (!combined) return null

  const hasState = STATE_MENTION_RE.test(combined)

  if (/\b(landlord|tenant|tenancy|rent|evict|notice\s+to\s+quit|lease|house\s+agent)\b/i.test(combined)) {
    if (!TENANCY_STAGE_RE.test(combined)) {
      return {
        prompt: 'Which stage of the tenancy issue are you in?',
        chips: [
          { label: 'Quit notice received', followUp: 'My landlord gave me a quit notice. How do notice periods and procedures work?' },
          { label: '7-day notice received', followUp: 'I received a 7-day notice of owner intention to recover premises. What does that mean?' },
          { label: 'Court summons received', followUp: 'I have received a court summons for a tenancy case. What deadlines and steps apply?' },
          { label: 'Deposit or repair dispute', followUp: 'My landlord is withholding my deposit or refusing repairs. What steps can I take?' },
        ],
      }
    }
    if (!hasState) {
      return {
        prompt: 'Tenancy laws vary by state in Nigeria. Which state is the property in?',
        chips: [
          { label: 'Lagos State', followUp: 'The property is in Lagos State. How do Lagos tenancy notice rules apply here?' },
          { label: 'Abuja (FCT)', followUp: 'The property is in Abuja (FCT). How do FCT recovery of premises rules apply?' },
          { label: 'Rivers State', followUp: 'The property is in Rivers State. What state-specific tenancy points should I verify?' },
          { label: 'Another Nigerian state', followUp: 'The property is in another Nigerian state outside Lagos and Abuja. What should I check?' },
        ],
      }
    }
  }

  if (/\b(police|arrest|detain|detention|bail|sars|checkpoint|stop\s+and\s+search|custody)\b/i.test(combined)) {
    if (!POLICE_STAGE_RE.test(combined)) {
      return {
        prompt: 'Which situation applies right now?',
        chips: [
          { label: 'Stopped on the road', followUp: 'What are my rights during a police stop or checkpoint under Nigerian law?' },
          { label: 'Invited to police station', followUp: 'I received a police invitation to report to a station. What should I know before going?' },
          { label: 'Held over 24 hours', followUp: 'Someone has been held at a police station for over 24 hours. What constitutional rules apply?' },
          { label: 'Phone or bag search', followUp: 'Police officers asked to search my phone or personal bag. What authority do they need?' },
        ],
      }
    }
  }

  if (/\b(employer|salary|wages|job|workplace|termination|dismiss|labour|labor|staff)\b/i.test(combined)) {
    if (!EMPLOYMENT_STAGE_RE.test(combined)) {
      return {
        prompt: 'What kind of workplace issue is this?',
        chips: [
          { label: 'Unpaid salary', followUp: 'My employer owes me unpaid salary. Which Nigerian labour protections and records apply?' },
          { label: 'Dismissal or notice', followUp: 'My employment was terminated without notice. What does Nigerian labour law say?' },
          { label: 'Disciplinary query', followUp: 'I received a formal disciplinary query at work. What fair hearing steps should I watch for?' },
          { label: 'Contract terms', followUp: 'What terms should I check in a Nigerian employment agreement before signing?' },
        ],
      }
    }
  }

  if (/\b(refund|seller|vendor|merchant|bank|transfer|debit|contract|agreement|invoice|scam|defective)\b/i.test(combined)) {
    if (!CONSUMER_STAGE_RE.test(combined)) {
      return {
        prompt: 'What step have you taken so far?',
        chips: [
          { label: 'Not contacted them yet', followUp: 'I have not written to the seller or other party yet. What should I put in a first letter?' },
          { label: 'Complaint ignored', followUp: 'I already sent a written complaint with no response. How do I escalate under Nigerian consumer law?' },
          { label: 'Bank or transfer dispute', followUp: 'This involves a failed transfer or unauthorized bank charge. What records and regulator deadlines apply?' },
          { label: 'Breach of contract', followUp: 'The other party did not perform their side of our contract. What are my next steps?' },
        ],
      }
    }
  }

  if (!hasState && /\b(court|small\s+claims|magistrate|high\s+court|probate|land|c\s+of\s+o|deed)\b/i.test(combined)) {
    return {
      prompt: 'Procedures differ across Nigeria. Which state court applies?',
      chips: [
        { label: 'Lagos State', followUp: 'This matter is in Lagos State. What state-specific court or land rules should I verify?' },
        { label: 'Abuja (FCT)', followUp: 'This matter is in Abuja (FCT). What FCT rules apply?' },
        { label: 'Another state', followUp: 'This matter is outside Lagos and FCT. Which local court rules should a lawyer confirm?' },
      ],
    }
  }

  return null
}

export function getAnswerVerificationBadge(
  turn: {
    citations: Array<{ source_title?: string }>
    uncertain: boolean
    risk_level: string
    answer_mode?: string
  },
  questionContext = '',
): VerificationBadge {
  if (turn.risk_level === 'high_risk') {
    return {
      tone: 'review',
      label: 'Needs urgent help',
      detail: 'Prioritize immediate safety and contact emergency services or a lawyer.',
    }
  }

  if (turn.answer_mode === 'source_extract') {
    return {
      tone: 'caution',
      label: 'Source excerpts only',
      detail: 'Direct passages returned without AI synthesis.',
    }
  }

  if (turn.uncertain || turn.citations.length === 0) {
    return {
      tone: 'review',
      label: 'Needs lawyer review',
      detail: 'Citation coverage is incomplete or sources did not fully answer the question.',
    }
  }

  const stateSensitiveTopic = /\b(tenancy|landlord|rent|evict|land|probate|magistrate|small\s+claims)\b/i.test(
    questionContext,
  )
  const citesStateLaw = turn.citations.some((c) =>
    /\b(lagos|abuja|fct|rivers|kano|ogun|oyo|state)\b/i.test(c.source_title ?? ''),
  )
  if (stateSensitiveTopic && !citesStateLaw) {
    return {
      tone: 'caution',
      label: 'State law check needed',
      detail: 'Federal provisions are cited, so verify the specific law in your Nigerian state.',
    }
  }

  return {
    tone: 'verified',
    label: 'Verified in corpus',
    detail: 'All claims are linked to verified texts retrieved from the LegalLens database.',
  }
}

export function deriveConversationTitle(rawText: string, maxLen = 64): string {
  const cleaned = String(rawText ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:please\s+|can you\s+|could you\s+|tell me\s+|i want to know\s+)/i, '')
    .replace(/[?.!]+$/, '')
    .trim()

  if (!cleaned) return 'Legal inquiry'

  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
  if (capitalized.length <= maxLen) return capitalized

  const slice = capitalized.slice(0, maxLen)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxLen / 2) ? slice.slice(0, lastSpace) : slice
  return cut.trimEnd()
}
