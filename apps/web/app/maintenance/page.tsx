import type { Metadata } from 'next'
import Link from 'next/link'
import { Wrench } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'

export const metadata: Metadata = {
  title: 'Scheduled Maintenance',
  description: 'LegaLens is temporarily undergoing scheduled maintenance.',
  robots: { index: false, follow: false },
}

export default function MaintenancePage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#F8F7F4] text-ink">
      <header className="border-b border-ink/10 bg-[#F8F7F4]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <BrandLogo href="/" compact />
          <Link
            href="/admin"
            className="text-xs font-medium text-ink-400 underline hover:text-ink"
          >
            Administrator sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-brass/35 bg-paper text-brass-600">
          <Wrench size={26} aria-hidden="true" />
        </div>
        <p className="mt-6 font-mono text-[10.5px] uppercase tracking-[0.14em] text-brass-600">
          HTTP 503 · Maintenance Mode
        </p>
        <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-ink">
          LegaLens is undergoing scheduled maintenance
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-400">
          We are applying updates to keep your legal research workspace reliable and secure. Your
          saved documents, matters, and conversations remain safely stored. Please check back
          shortly.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex h-10 items-center rounded-md bg-ink px-5 text-sm font-medium text-white transition-colors hover:bg-ink-600"
          >
            Check status
          </Link>
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-md border border-ink/15 bg-white px-5 text-sm font-medium text-ink transition-colors hover:bg-paper"
          >
            Return home
          </Link>
        </div>
      </main>
    </div>
  )
}
