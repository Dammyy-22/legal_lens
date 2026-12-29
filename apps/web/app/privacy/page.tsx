import type { Metadata } from 'next'
import Link from 'next/link'
import { BrandLogo } from '@/components/BrandLogo'

export const metadata: Metadata = {
  title: 'Privacy & AI Processing Policy',
  description:
    'How LegaLens collects, protects, redacts, and processes personal data and uploaded legal documents under the Nigeria Data Protection Act (NDPA) 2023.',
  alternates: { canonical: '/privacy' },
}

export default function PrivacyPolicyPage() {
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
          Policy version: 2026-11-v1 · Effective 2026-12-21
        </p>
        <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-ink">
          Privacy &amp; AI Processing Policy
        </h1>
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          This policy reflects LegaLens&apos;s current technical data flows and NDPA 2023 controls.
          Final publication terms and DPO contact details should be confirmed by a qualified Nigerian
          legal practitioner prior to general public launch.
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-ink-400">
          <section>
            <h2 className="font-display text-xl font-medium text-ink">1. Personal data we collect</h2>
            <p className="mt-2">
              We collect account details (full name, email address, optional phone/state/city), your
              legal questions, conversation history, uploaded private documents (PDF, DOCX, UTF-8 TXT,
              PNG, JPEG), drafts, legal matters, compliance checklists, saved searches, and security
              audit logs (consent history, rate-limit events, AI token/latency/cost telemetry).
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">2. Lawful bases &amp; withdrawable consent</h2>
            <p className="mt-2">
              Core account storage and authentication operate to provide the service you request.
              Sending your questions (<code>legal_qa</code>), private uploaded documents
              (<code>private_document_processing</code>), or drafting facts
              (<code>drafting_assistance</code>) to AI providers requires explicit, versioned consent
              (<code>2026-11-v1</code>), which you can withdraw at any time under{' '}
              <strong>Settings → Privacy &amp; AI consent</strong>.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">3. Subprocessors &amp; cross-border transfers</h2>
            <ul className="mt-2 list-disc space-y-2 pl-5">
              <li>
                <strong>Supabase (EU Central):</strong> Authentication, PostgreSQL database with Row
                Level Security, and private file storage.
              </li>
              <li>
                <strong>OpenRouter (Zero Data Retention locked):</strong> Primary LLM inference,
                embeddings, and image OCR fallback configured with{' '}
                <code>zdr: true</code> and <code>data_collection: &quot;deny&quot;</code>. Detected
                NIN, BVN, NUBAN account numbers, payment cards, Nigerian phone numbers, and personal
                emails are redacted before outbound transmission.
              </li>
              <li>
                <strong>Groq (optional):</strong> Prompt-injection screening and fast public-query
                rewriting; blocked for private documents and PII unless Zero Data Retention is
                contractually confirmed.
              </li>
              <li>
                <strong>Laws.Africa Content API v3 (optional):</strong> Public legislation search
                when explicitly enabled; queries are PII-redacted before transmission.
              </li>
              <li>
                <strong>Self-hosted OCR gateway (optional):</strong> Scanned PDF/image extraction
                over authenticated HTTPS.
              </li>
              <li>
                <strong>Fontshare &amp; Unsplash:</strong> External web font and editorial image
                delivery (receives standard browser request metadata).
              </li>
              <li>
                <strong>Paystack (when paid billing is enabled):</strong> Subscription checkout and
                refund processing. LegaLens never receives or stores full card PAN, CVV, or PIN.
              </li>
              <li>
                <strong>Sentry (optional, when configured):</strong> Error and stability telemetry
                with strict scrubbing of emails, NIN/BVN, phones, card numbers, tokens, and
                document text prior to transmission.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">4. Cookies &amp; local storage</h2>
            <p className="mt-2">
              LegaLens uses strictly necessary Supabase authentication cookies (<code>SameSite=Lax</code>,{' '}
              <code>Secure</code> in production) and local storage for inactivity timeout tracking.
              No advertising or third-party tracking cookies are used.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-medium text-ink">5. Retention, deletion &amp; your rights</h2>
            <p className="mt-2">
              Under the Nigeria Data Protection Act (NDPA) 2023, you may access and export your data,
              correct your profile, withdraw AI consent, delete individual records, or permanently
              delete your account and all stored files in{' '}
              <strong>Settings → Privacy &amp; AI consent</strong>. You also have the right to lodge
              a complaint with the Nigeria Data Protection Commission (NDPC) at{' '}
              <a
                href="https://ndpc.gov.ng"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-ink"
              >
                ndpc.gov.ng
              </a>
              .
            </p>
          </section>
        </div>
      </main>

      <footer className="border-t border-ink/10 py-6 text-center text-xs text-ink-400">
        <Link href="/terms" className="underline hover:text-ink">
          Terms of Service
        </Link>
        {' · '}
        <Link href="/" className="underline hover:text-ink">
          Return home
        </Link>
      </footer>
    </div>
  )
}
