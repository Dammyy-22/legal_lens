import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, BookOpenText, BriefcaseBusiness, FileText, ShieldCheck } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { LegalFactOfTheDay } from '@/components/LegalFactOfTheDay'
import { LEGAL_IMAGES, type LegalImageKey } from '@/lib/legal-images'

const VALUE_OUTCOMES: {
  Icon: typeof BookOpenText
  imageKey: LegalImageKey
  title: string
  body: string
}[] = [
  {
    Icon: BookOpenText,
    imageKey: 'lawLibrary',
    title: 'Find the exact Nigerian law fast',
    body: 'Search the Constitution, federal Acts, and regulations with exact section citations you can verify.',
  },
  {
    Icon: FileText,
    imageKey: 'contractSigning',
    title: 'Spot contract risks before you sign',
    body: 'Upload contracts, notices, or scans to extract text, review clauses, compare versions, and ask direct questions.',
  },
  {
    Icon: BriefcaseBusiness,
    imageKey: 'legalChambers',
    title: 'Stay organized on every matter',
    body: 'Track deadlines and case notes, create clean first drafts, and walk into a meeting with your lawyer prepared.',
  },
]

const PLAN_STEPS = [
  {
    step: '01',
    title: 'Create your private account',
    body: 'Open your workspace in under a minute. Your uploaded files, case notes, and drafts stay private to you.',
  },
  {
    step: '02',
    title: 'Search the law or upload a document',
    body: 'Ask a question, look up Nigerian statutes, or upload a contract or letter for clause review.',
  },
  {
    step: '03',
    title: 'Act with verified sources in hand',
    body: 'Export cited research, prepare clean first drafts, or share your organized summary with a qualified Nigerian lawyer.',
  },
]

export default function Home() {
  return (
    <div className="min-h-screen bg-[#F8F7F4] text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>
      <header className="border-b border-ink/10 bg-[#F8F7F4]/95">
        <nav
          aria-label="Main navigation"
          className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-8 sm:py-3.5"
        >
          <BrandLogo compact priority />
          <div className="flex items-center gap-2 sm:gap-5">
            <Link
              href="/auth/login"
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-ink-400 transition-colors hover:text-ink sm:px-3 sm:text-sm"
            >
              Sign in
            </Link>
            <Link
              href="/auth/register"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-ink-600 sm:gap-2 sm:px-4 sm:py-2 sm:text-sm"
            >
              Start researching <ArrowRight size={14} />
            </Link>
          </div>
        </nav>
      </header>

      <main id="main-content">

      {/* SB7 Hero + Statutory Citation Specimen */}
      <section className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-8 px-4 py-10 sm:px-8 sm:py-14 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-12 lg:py-16">
        <div className="pt-1">
          <p className="font-mono text-[11px] text-brass-600">
            Nigerian legal research
          </p>
          <h1 className="mt-3 font-display text-3xl font-medium leading-[1.08] tracking-[-0.035em] text-ink sm:text-4xl lg:text-5xl">
            Understand Nigerian law and review your documents with confidence.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-ink-400">
            Stop guessing what the law says. Search verified Nigerian statutes, review your contracts
            and letters, and keep your legal matters organized in one place.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/auth/register"
              className="inline-flex items-center gap-2 rounded-md bg-ink px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink-600"
            >
              Start researching <ArrowRight size={15} />
            </Link>
            <a
              href="#how-it-works"
              className="rounded-md border border-ink/15 bg-white px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-paper"
            >
              See how it works
            </a>
            <Link
              href="/auth/login"
              className="px-2 py-2 text-sm font-medium text-ink-400 transition-colors hover:text-ink"
            >
              Sign in
            </Link>
          </div>
          <p className="mt-6 flex items-center gap-2 text-xs text-ink-400">
            <ShieldCheck size={14} className="shrink-0 text-brass-600" />
            For legal information only. Speak with a qualified Nigerian lawyer before making legal decisions.
          </p>
        </div>

        {/* Statutory Citation Specimen (unmodified primary text & citation) */}
        <aside
          aria-label="Sample statutory citation record"
          className="min-w-0 overflow-hidden rounded-lg border border-ink/15 bg-white"
        >
          <div className="relative h-40 w-full overflow-hidden rounded-t-lg bg-ink sm:h-44">
            <Image
              src={LEGAL_IMAGES.courthouseColumns.src}
              alt={LEGAL_IMAGES.courthouseColumns.alt}
              fill
              priority
              quality={75}
              sizes="(max-width: 1024px) 100vw, 520px"
              className="object-cover object-center"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/20 to-transparent"
            />
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-5 py-3">
              <span className="font-mono text-[10px] text-brass-400">
                Verified statutory record
              </span>
              <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-[10px] text-white backdrop-blur-sm">
                Federal, current
              </span>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            <div>
              <h2 className="font-display text-base font-medium text-ink">
                Constitution of the Federal Republic of Nigeria 1999 (as altered)
              </h2>
              <p className="mt-0.5 font-mono text-xs text-ink-400">
                Chapter IV, Section 36(1): Right to fair hearing
              </p>
            </div>

            <blockquote className="mt-4 border-l-2 border-brass bg-paper/45 px-4 py-3 text-sm leading-6 text-ink">
              &ldquo;In the determination of his civil rights and obligations, including any question
              or determination by or against any government or authority, a person shall be entitled
              to a fair hearing within a reasonable time by a court or other tribunal established by
              law and constituted in such manner as to secure its independence and impartiality.&rdquo;
            </blockquote>

            <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-ink/10 pt-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10px] text-ink-400">Authority</dt>
                <dd className="mt-0.5 font-medium text-ink">Primary constitution</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] text-ink-400">Retrieval rule</dt>
                <dd className="mt-0.5 font-medium text-ink">Verified &amp; current only</dd>
              </div>
            </dl>
          </div>
        </aside>
      </section>

      {/* SB7 Problem & Stakes */}
      <section className="border-t border-ink/10 bg-[#F2EFE8]/60">
        <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
 <p className="font-mono text-[10px] text-brass-600">
            The problem
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-medium text-ink">
            Legal questions should not leave you guessing.
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-ink-400">
            Important Nigerian laws are scattered across dense PDFs, contracts hide one-sided terms,
            and acting on unverified advice can cost you money, time, or your rights. You should be
            able to see the actual law before you decide what to do next.
          </p>
        </div>
      </section>

      {/* SB7 Value Proposition (3 Outcomes) */}
      <section className="border-y border-ink/10 bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-1 divide-y divide-ink/10 md:grid-cols-3 md:divide-x md:divide-y-0">
          {VALUE_OUTCOMES.map(({ Icon, imageKey, title, body }) => (
            <article key={title} className="min-w-0 overflow-hidden">
              <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-ink/10 bg-ink">
                <Image
                  src={LEGAL_IMAGES[imageKey].src}
                  alt={LEGAL_IMAGES[imageKey].alt}
                  fill
                  quality={75}
                  sizes="(max-width: 768px) 100vw, 33vw"
                  className="object-cover object-center"
                />
              </div>
              <div className="p-5 sm:p-6">
                <div className="flex items-center gap-2.5">
                  <Icon size={17} strokeWidth={1.8} className="shrink-0 text-brass-600" />
                  <h2 className="font-display text-base font-medium text-ink">{title}</h2>
                </div>
                <p className="mt-2 text-sm leading-6 text-ink-400">{body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* SB7 Guide (Empathy + Authority) + Auto-Playing Slideshow */}
      <section className="mx-auto max-w-6xl space-y-6 px-5 py-10 sm:px-8">
        <div className="max-w-3xl">
 <p className="font-mono text-[10px] text-brass-600">
            Why LegalLens
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-medium text-ink">
            Built for clarity when the stakes are high.
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-400">
            Facing a legal dispute, contract, or compliance deadline is stressful when you do not
            know where you stand. LegalLens checks verified Nigerian primary texts, cites exact
            sections, and tells you plainly when a rule is missing or unclear.
          </p>
        </div>

        <LegalFactOfTheDay />
      </section>

      {/* SB7 3-Step Plan */}
      <section id="how-it-works" className="border-y border-ink/10 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
 <p className="font-mono text-[10px] text-brass-600">
            How it works
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-medium text-ink">
            Three steps from legal question to clear next steps.
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3">
            {PLAN_STEPS.map((item) => (
              <div key={item.step} className="rounded-lg border border-ink/10 bg-[#F8F7F4] p-5">
                <span className="font-mono text-xs font-semibold text-brass-600">
                  Step {item.step}
                </span>
                <h3 className="mt-2 font-display text-base font-medium text-ink">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-6 text-ink-400">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SB7 Success Transformation & Final CTA */}
      <section className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
        <div className="relative overflow-hidden rounded-lg border border-ink/15 bg-ink p-6 text-white sm:p-8">
          <Image
            src={LEGAL_IMAGES.courthouseStone.src}
            alt={LEGAL_IMAGES.courthouseStone.alt}
            fill
            quality={75}
            sizes="(max-width: 1280px) 100vw, 1152px"
            className="object-cover object-center opacity-30"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-ink/95 via-ink/85 to-ink/60"
          />
          <div className="relative z-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
            <div className="max-w-2xl">
 <p className="font-mono text-[10px] text-brass-400">
                Move forward prepared
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-medium text-white">
                Walk into every legal decision knowing where you stand.
              </h2>
              <p className="mt-2 text-sm leading-6 text-paper/80">
                Stop wasting hours hunting through scattered documents or worrying about clauses you
                missed. Check the law directly, keep your records in order, and take your next step
                with confidence.
              </p>
            </div>
            <Link
              href="/auth/register"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-brass px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-brass-400"
            >
              Start researching <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>

      </main>

      <footer className="border-t border-ink/10 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <BrandLogo compact />
          <div className="flex max-w-2xl flex-col gap-2 sm:items-end">
            <p className="text-xs leading-5 text-ink-400 sm:text-right">
              LegalLens gives legal information, not legal advice. Speak with a qualified Nigerian
              lawyer before relying on any document or analysis.
            </p>
            <div className="flex items-center gap-4 text-xs text-ink-400">
              <Link href="/privacy" className="underline hover:text-ink">
                Privacy Policy
              </Link>
              <Link href="/terms" className="underline hover:text-ink">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
