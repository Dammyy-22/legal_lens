export default function DashboardLoading() {
  return (
    <div
      role="status"
      aria-label="Loading workspace"
      className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8"
    >
      <div className="mb-7 border-b border-ink/10 pb-6">
        <div className="skeleton-card h-3 w-28 rounded bg-ink/10" />
        <div className="skeleton-card mt-2.5 h-8 w-64 max-w-full rounded bg-ink/10" />
        <div className="skeleton-card mt-2 h-4 w-96 max-w-full rounded bg-ink/5" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)]">
        <div className="min-w-0 space-y-5">
          <div className="rounded-lg border border-ink/10 bg-white p-5">
            <div className="skeleton-card h-5 w-44 rounded bg-ink/10" />
            <div className="skeleton-card mt-4 h-12 rounded bg-ink/5" />
            <div className="skeleton-card mt-2.5 h-12 rounded bg-ink/5" />
          </div>
          <div className="rounded-lg border border-ink/10 bg-white p-5">
            <div className="skeleton-card h-5 w-40 rounded bg-ink/10" />
            <div className="skeleton-card mt-4 h-20 rounded bg-ink/5" />
          </div>
        </div>
        <div className="min-w-0 space-y-5">
          <div className="rounded-lg border border-ink/10 bg-white p-5">
            <div className="skeleton-card h-5 w-32 rounded bg-ink/10" />
            <div className="skeleton-card mt-4 h-28 rounded bg-ink/5" />
          </div>
        </div>
      </div>
    </div>
  )
}
