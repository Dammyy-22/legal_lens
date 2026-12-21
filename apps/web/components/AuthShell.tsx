import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { BrandLogo } from '@/components/BrandLogo'
import { LEGAL_IMAGES } from '@/lib/legal-images'

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <div className="min-h-screen bg-[#F8F7F4] lg:grid lg:grid-cols-[400px_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden border-r border-ink/10 bg-ink p-10 text-paper lg:flex lg:flex-col lg:justify-between">
        <Image
          src={LEGAL_IMAGES.lawLibrary.src}
          alt={LEGAL_IMAGES.lawLibrary.alt}
          fill
          quality={75}
          sizes="400px"
          className="object-cover object-center opacity-20"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-ink/85 via-ink/80 to-ink/95"
        />
        <div className="relative z-10">
          <BrandLogo dark />
          <p className="mt-8 font-mono text-[11px] text-brass-400">
            Nigerian legal research
          </p>
          <h2 className="mt-3 font-display text-2xl font-medium leading-snug tracking-tight text-white">
            Stop guessing what Nigerian law says before you sign or act.
          </h2>
          <p className="mt-4 text-sm leading-6 text-paper/75">
            Find exact statutory answers, spot risks in your contracts, and keep your case notes
            and drafts private to your account.
          </p>
        </div>

        <div className="relative z-10 space-y-4 border-t border-paper/15 pt-6 text-xs leading-5 text-paper/75">
          <div>
 <p className="font-mono text-[10px] text-brass-400">
              Verified citations
            </p>
            <p className="mt-1">Every answer points to exact sections from Nigerian laws instead of guessing.</p>
          </div>
          <div>
 <p className="font-mono text-[10px] text-brass-400">
              Private workspace
            </p>
            <p className="mt-1">Your files stay private and AI tools only run with your consent through zero-data-retention providers.</p>
          </div>
          <div>
            <p className="font-mono text-[10px] text-brass-400">
              Notice
            </p>
            <p className="mt-1">
              LegalLens gives legal information, not legal advice or legal representation.{' '}
              <Link href="/privacy" className="underline hover:text-white">
                Privacy Policy
              </Link>
              {' · '}
              <Link href="/terms" className="underline hover:text-white">
                Terms
              </Link>
            </p>
          </div>
        </div>
      </aside>

      <main className="flex flex-col items-center justify-center px-4 py-8 sm:px-8 sm:py-10">
        <div className="w-full max-w-md rounded-lg border border-ink/10 bg-white p-5 sm:p-8">
          <div className="mb-6 lg:hidden">
            <BrandLogo compact />
          </div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-ink">{title}</h1>
          <p className="mt-1 text-sm text-ink-400">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  )
}
