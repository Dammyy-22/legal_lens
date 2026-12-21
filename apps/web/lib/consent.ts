import { createClient } from '@/lib/supabase/client'

// MUST equal CONSENT_POLICY_VERSION in supabase/functions/_shared/consent.mjs
// (a test there fails if they drift). Bump when the consent wording changes;
// everyone is then asked again because the server only accepts the current version.
export const CONSENT_POLICY_VERSION = '2026-11-v1'

export type ConsentPurpose = 'private_document_processing' | 'drafting_assistance' | 'legal_qa'

export const CONSENT_PURPOSES: Record<string, ConsentPurpose> = {
  privateDocuments: 'private_document_processing',
  drafting: 'drafting_assistance',
  legalQa: 'legal_qa',
}

type PostgrestLikeError = {
  code?: string
  message?: string
}

function localConsentKey(purpose: ConsentPurpose): string {
  return `legalens_consent_${purpose}_${CONSENT_POLICY_VERSION}`
}

function describeConsentError(
  purpose: ConsentPurpose,
  error: PostgrestLikeError | null | undefined,
  action: 'record' | 'withdraw',
): string {
  const code = error?.code ?? ''
  const message = error?.message ?? ''
  console.error(`Could not ${action} consent for ${purpose}:`, code || 'NO_CODE', message)

  if (
    code === '28000' ||
    code === '42501' ||
    code === 'PGRST301' ||
    /Authentication required|JWT|permission denied/i.test(message)
  ) {
    return 'Your session expired or lacks permission to update consent. Please sign out, sign back in, and try again.'
  }

  return `We could not ${action} your consent right now. Please try again in a moment.`
}

function setLocalConsent(purpose: ConsentPurpose, granted: boolean): void {
  if (typeof window === 'undefined') return
  try {
    if (granted) {
      window.localStorage.setItem(localConsentKey(purpose), 'granted')
    } else {
      window.localStorage.removeItem(localConsentKey(purpose))
    }
  } catch {
    // Ignore storage quota/privacy mode failures.
  }
}

// Records the user's consent on the server (append-only audit log). The Edge
// Functions refuse to process content unless this has been recorded.
export async function recordConsent(purpose: ConsentPurpose): Promise<void> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) {
    throw new Error('Your session has expired. Please sign in again to save your AI consent.')
  }

  const { error } = await supabase.rpc('grant_consent', {
    p_purpose: purpose,
    p_policy_version: CONSENT_POLICY_VERSION,
  })
  if (error) {
    setLocalConsent(purpose, false)
    throw new Error(describeConsentError(purpose, error, 'record'))
  }
  setLocalConsent(purpose, true)
}

// Records consent only if there is no current consent yet, so the audit log is
// not filled with a new event on every action.
export async function ensureConsent(purpose: ConsentPurpose): Promise<void> {
  if (await hasCurrentConsent(purpose)) return
  await recordConsent(purpose)
}

export async function withdrawConsent(purpose: ConsentPurpose): Promise<void> {
  const supabase = createClient()
  setLocalConsent(purpose, false)
  const { error } = await supabase.rpc('withdraw_consent', { p_purpose: purpose })
  if (error) {
    throw new Error(describeConsentError(purpose, error, 'withdraw'))
  }
}

export async function hasCurrentConsent(purpose: ConsentPurpose): Promise<boolean> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('has_current_consent', {
    p_purpose: purpose,
    p_policy_version: CONSENT_POLICY_VERSION,
  })
  if (!error && data === true) return true
  setLocalConsent(purpose, false)
  return false
}
