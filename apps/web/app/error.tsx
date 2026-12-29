'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { reportClientError } from '@/lib/monitoring'

export default function GlobalAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    void reportClientError(error, { source: 'app_error_boundary', digest: error.digest })
  }, [error])

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F8F7F4] px-6 text-center text-ink">
      <p className="font-mono text-xs uppercase tracking-[0.16em] text-brass-600">Unexpected error</p>
      <h1 className="mt-2 font-display text-3xl font-medium">Something went wrong</h1>
      <p className="mt-3 max-w-md text-sm text-ink-400">
        We couldn&apos;t complete your request right now. No private details are shown here.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-600"
        >
          Try again
        </button>
        <Link
          href="/"
          className="rounded-lg border border-ink/15 px-4 py-2 text-sm font-medium text-ink hover:bg-ink/5"
        >
          Return home
        </Link>
      </div>
    </main>
  )
}
