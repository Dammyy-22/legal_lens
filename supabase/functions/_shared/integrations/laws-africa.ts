import { redactTextPii } from '../ai/pii-redaction.mjs'

// Authorized server-side adapter for Laws.Africa Content API v3 (https://api.laws.africa/v3/).
// Used only for Class A public legislation searches when LAWS_AFRICA_API_TOKEN is configured.

export type ExternalLegalReference = {
  external_id: string
  source_title: string
  issuing_authority: string
  jurisdiction: string
  document_type: 'legislation'
  effective_date: string | null
  source_url: string
  excerpt: string
  provenance: 'laws_africa_api_v3'
}

export type LawsAfricaSearchResponse = {
  configured: boolean
  results: ExternalLegalReference[]
  error?: string
}

const DEFAULT_LAWS_AFRICA_BASE_URL = 'https://api.laws.africa/v3'
const TIMEOUT_MS = 12_000

export async function searchLawsAfricaNigeria(
  query: string,
  limit = 5,
): Promise<LawsAfricaSearchResponse> {
  const token = Deno.env.get('LAWS_AFRICA_API_TOKEN')?.trim()
  if (!token) {
    return { configured: false, results: [] }
  }

  const trimmed = query.trim()
  if (trimmed.length < 2) {
    return { configured: true, results: [] }
  }

  const rawBaseUrl = (Deno.env.get('LAWS_AFRICA_API_BASE_URL')?.trim() || DEFAULT_LAWS_AFRICA_BASE_URL)
    .replace(/\/$/, '')
  let parsedBase: URL
  try {
    parsedBase = new URL(rawBaseUrl)
  } catch {
    return { configured: true, results: [], error: 'External legislation API configuration invalid' }
  }
  if (
    (parsedBase.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsedBase.hostname)) ||
    parsedBase.username ||
    parsedBase.password
  ) {
    return { configured: true, results: [], error: 'External legislation API must use HTTPS' }
  }

  const sanitizedQuery = redactTextPii(trimmed, undefined, { preservePublicSources: false }).text
    .replace(/\[(?:NIN|BVN|CARD|PHONE|EMAIL|BANK_ACCOUNT)_\d+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (sanitizedQuery.length < 2) {
    return { configured: true, results: [] }
  }

  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 10)
  const url = new URL(`${parsedBase.toString().replace(/\/$/, '')}/akn/ng/.json`)
  url.searchParams.set('search', sanitizedQuery.slice(0, 200))
  url.searchParams.set('page_size', String(safeLimit))

  try {
    let response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Token ${token}`,
        Accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (!response.ok && response.status >= 500) {
      await new Promise((resolve) => setTimeout(resolve, 350))
      response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Token ${token}`,
          Accept: 'application/json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    }

    if (!response.ok) {
      return {
        configured: true,
        results: [],
        error: `Laws.Africa API returned HTTP ${response.status}`,
      }
    }

    const payload = await response.json()
    const items = Array.isArray(payload?.results) ? payload.results : []
    const normalized: ExternalLegalReference[] = []

    for (const item of items.slice(0, safeLimit)) {
      if (!item || typeof item !== 'object') continue
      const title = typeof item.title === 'string' ? item.title.trim() : ''
      const frbrUri = typeof item.frbr_uri === 'string' ? item.frbr_uri.trim() : ''
      if (!title) continue
      const workUrl = typeof item.url === 'string' && /^https:\/\//i.test(item.url)
        ? item.url
        : frbrUri
          ? `https://laws.africa${frbrUri.startsWith('/') ? '' : '/'}${frbrUri}`
          : 'https://laws.africa/'

      normalized.push({
        external_id: frbrUri || title,
        source_title: title,
        issuing_authority: typeof item.publication_name === 'string' && item.publication_name.trim()
          ? item.publication_name.trim()
          : 'Federal Republic of Nigeria (Laws.Africa)',
        jurisdiction: 'Nigeria',
        document_type: 'legislation',
        effective_date: typeof item.commencement_date === 'string'
          ? item.commencement_date
          : typeof item.date === 'string'
            ? item.date
            : null,
        source_url: workUrl,
        excerpt: typeof item.citation === 'string' && item.citation.trim()
          ? `${item.citation.trim()} — Official legislation record indexed via Laws.Africa Content API v3.`
          : 'Official Nigerian legislation record indexed via Laws.Africa Content API v3.',
        provenance: 'laws_africa_api_v3',
      })
    }

    return { configured: true, results: normalized }
  } catch (err) {
    console.warn('Laws.Africa API lookup failed:', err instanceof Error ? err.name : 'unknown')
    return {
      configured: true,
      results: [],
      error: 'External legislation API temporarily unavailable',
    }
  }
}
