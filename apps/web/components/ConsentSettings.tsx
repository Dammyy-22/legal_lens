'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  CONSENT_PURPOSES,
  ensureConsent,
  hasCurrentConsent,
  withdrawConsent,
  type ConsentPurpose,
} from '@/lib/consent'

const ROWS: { purpose: ConsentPurpose; title: string; description: string }[] = [
  {
    purpose: CONSENT_PURPOSES.legalQa,
    title: 'Legal Q&A assistant',
    description:
      'Allows sending legal research questions through zero-data-retention AI providers to explain verified sources.',
  },
  {
    purpose: CONSENT_PURPOSES.privateDocuments,
    title: 'Private document processing',
    description:
      'Allows indexing uploaded documents and answering questions or extracting clauses using AI models.',
  },
  {
    purpose: CONSENT_PURPOSES.drafting,
    title: 'Drafting assistant',
    description: 'Allows sending supplied template inputs to an AI model to prepare a preliminary draft.',
  },
]

export default function ConsentSettings() {
  const [granted, setGranted] = useState<Record<string, boolean | null>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    const entries = await Promise.all(
      ROWS.map(async (row) => [row.purpose, await hasCurrentConsent(row.purpose)] as const),
    )
    setGranted(Object.fromEntries(entries))
  }, [])

  useEffect(() => {
    let active = true
    Promise.all(ROWS.map(async (row) => [row.purpose, await hasCurrentConsent(row.purpose)] as const))
      .then((entries) => {
        if (active) setGranted(Object.fromEntries(entries))
      })
      .catch(() => {
        if (active) setError('Unable to load your consent settings.')
      })
    return () => {
      active = false
    }
  }, [])

  async function handleToggle(purpose: ConsentPurpose, currentlyGranted: boolean) {
    setBusy(purpose)
    setError('')
    try {
      if (currentlyGranted) {
        await withdrawConsent(purpose)
      } else {
        await ensureConsent(purpose)
      }
      await refresh()
    } catch (consentError) {
      setError(consentError instanceof Error ? consentError.message : 'Unable to update consent.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
      <h2 className="font-display text-lg font-medium text-ink">AI processing consent</h2>
      <p className="mt-1 text-xs leading-5 text-ink-400">
        Consent is recorded per purpose before any AI processing runs. Withdrawing consent stops AI calls immediately while keeping your uploaded files intact. Read our{' '}
        <Link href="/privacy" className="font-medium text-ink underline hover:text-brass-600">
          Privacy &amp; AI Processing Policy (v2026-11-v1)
        </Link>
        .
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-seal/25 bg-seal/5 p-3 text-xs text-seal">
          {error}
        </p>
      )}
      <ul className="mt-4 divide-y divide-ink/10">
        {ROWS.map((row) => {
          const status = granted[row.purpose]
          const isGranted = status === true
          const isLoading = status === undefined
          const isBusy = busy === row.purpose
          return (
            <li key={row.purpose} className="flex flex-wrap items-start justify-between gap-4 py-4 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-ink">{row.title}</p>
                  <span
 className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                      isLoading
                        ? 'bg-paper text-ink-400'
                        : isGranted
                          ? 'bg-ink text-white'
                          : 'border border-ink/15 bg-[#F8F7F4] text-ink-400'
                    }`}
                  >
                    {isLoading ? 'Checking...' : isGranted ? 'Active' : 'Not granted'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-400">{row.description}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggle(row.purpose, isGranted)}
                disabled={busy !== null || isLoading}
                className={
                  isGranted
                    ? 'shrink-0 rounded-md border border-seal/30 px-3.5 py-1.5 text-xs font-medium text-seal transition-colors hover:bg-seal/5 disabled:opacity-40'
                    : 'shrink-0 rounded-md bg-ink px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-40'
                }
              >
                {isBusy ? 'Updating...' : isGranted ? 'Withdraw' : 'Enable'}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
