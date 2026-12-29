import type { Metadata } from 'next'
import Link from 'next/link'
import { BrandLogo } from '@/components/BrandLogo'

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms governing the use of LegaLens, including legal information disclaimers, AI limitations, acceptable use, and Nigerian governing law.',
  alternates: { canonical: '/terms' },
}

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-[#F8F7F4] text-ink">
      <header className="border-b border-ink/10 bg-[#F8F7F4]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link href="/" aria-label="LegaLens home">
            <BrandLogo compact />
          </Link>
          <Link href="/auth/login" className="text-sm font-medium text-ink-400 hover:text-ink">
            Sign in
          </Link>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-4xl px-6 py-12">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-brass-600">
          Effective 2026-12-21
        </p>
        <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-ink">
          Terms of Service
        </h1>
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          These Terms govern use of LegaLens and should be finalized by a qualified Nigerian legal
          practitioner prior to general public launch.
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-ink-400">
          <section>
            <h2 className="font-display text-xl font-medium text-ink">1. Legal information, not legal advice</h2>
            <p className="mt-2">
              LegaLens provides general legal information, research tools, document analysis, and
              preliminary drafts relating to Nigerian law. LegaLens is not a law firm and does not
              create a lawyer–client relationship. Always consult a qualified lawyer licensed to
              practice in Nigeria before making binding legal decisions.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">2. AI-generated content limitations</h2>
            <p className="mt-2">
              AI outputs may contain errors or omit unindexed statutes, amendments, or judicial
              decisions. Always verify citations directly against primary legislation and official
              gazettes.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">3. Acceptable use &amp; account security</h2>
            <p className="mt-2">
              You are responsible for keeping your credentials secure and complying with applicable
              law. You must not upload unlawful or malicious files, bypass rate limits or security
              controls, or attempt unauthorized access to other accounts.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">4. Intellectual property &amp; user content</h2>
            <p className="mt-2">
              You retain ownership of documents and inputs you upload and authorize LegaLens to
              process them solely to deliver requested features as described in our{' '}
              <Link href="/privacy" className="underline hover:text-ink">
                Privacy Policy
              </Link>
              .
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">5. Termination, liability &amp; governing law</h2>
            <p className="mt-2">
              You may delete your account at any time in <strong>Settings → Privacy &amp; AI consent</strong>.
              To the fullest extent permitted by Nigerian law, LegaLens is provided &ldquo;as is&rdquo;
              without warranties of completeness or uninterrupted availability. Paid subscriptions,
              when enabled, are processed via Paystack and subject to server-side payment
              verification; refund requests require documented review. These Terms are governed
              by the laws of the Federal Republic of Nigeria.
            </p>
          </section>
        </div>
      </main>

      <footer className="border-t border-ink/10 py-6 text-center text-xs text-ink-400">
        <Link href="/privacy" className="underline hover:text-ink">
          Privacy Policy
        </Link>
        {' · '}
        <Link href="/" className="underline hover:text-ink">
          Return home
        </Link>
      </footer>
    </div>
  )
}
