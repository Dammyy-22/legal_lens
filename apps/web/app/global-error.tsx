'use client'

import { useEffect } from 'react'
import { reportClientError } from '@/lib/monitoring'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    void reportClientError(error, { source: 'global_error_boundary', digest: error.digest })
  }, [error])

  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#F8F7F4] px-6 text-center text-[#14261E]">
        <h1 className="text-2xl font-medium">Unexpected application error</h1>
        <p className="mt-2 max-w-md text-sm text-[#4B5A53]">
          LegaLens encountered an unexpected error. No private information is displayed here.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-5 rounded-md bg-[#14261E] px-4 py-2 text-sm font-medium text-white"
        >
          Reload view
        </button>
      </body>
    </html>
  )
}
