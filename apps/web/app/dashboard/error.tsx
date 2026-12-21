'use client'

import Link from 'next/link'

export default function DashboardError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center py-24 text-center">
      <p className="font-mono text-xs uppercase tracking-[0.16em] text-brass-600">Workspace error</p>
      <h1 className="mt-2 font-display text-2xl font-medium text-ink">Unable to load this view</h1>
      <p className="mt-2 text-sm text-ink-400">
        A temporary error occurred while loading your legal workspace.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-600"
        >
          Retry
        </button>
        <Link
          href="/dashboard"
          className="rounded-lg border border-ink/15 px-4 py-2 text-sm font-medium text-ink hover:bg-ink/5"
        >
          Dashboard home
        </Link>
      </div>
    </div>
  )
}
