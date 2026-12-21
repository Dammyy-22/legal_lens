import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F8F7F4] px-6 text-center text-ink">
      <p className="font-mono text-xs uppercase tracking-[0.16em] text-brass-600">404</p>
      <h1 className="mt-2 font-display text-3xl font-medium">Page not found</h1>
      <p className="mt-3 max-w-md text-sm text-ink-400">
        The page you requested does not exist or may have moved.
      </p>
      <div className="mt-6 flex items-center gap-4">
        <Link
          href="/"
          className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-600"
        >
          Go home
        </Link>
        <Link
          href="/dashboard"
          className="rounded-lg border border-ink/15 px-4 py-2 text-sm font-medium text-ink hover:bg-ink/5"
        >
          Open dashboard
        </Link>
      </div>
    </main>
  )
}
