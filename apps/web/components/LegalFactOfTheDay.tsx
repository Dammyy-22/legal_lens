'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { getLegalFactsForToday } from '@/lib/legal-facts'

const SLIDE_INTERVAL_MS = 6500

export function LegalFactOfTheDay() {
  const facts = getLegalFactsForToday()
  const [activeIndex, setActiveIndex] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [isHovered, setIsHovered] = useState(false)

  useEffect(() => {
    if (facts.length <= 1 || isPaused || isHovered) return
    const timer = window.setTimeout(() => {
      setActiveIndex((index) => (index + 1) % facts.length)
    }, SLIDE_INTERVAL_MS)
    return () => window.clearTimeout(timer)
  }, [activeIndex, facts.length, isPaused, isHovered])

  const showPrevious = () => {
    setActiveIndex((index) => (index - 1 + facts.length) % facts.length)
  }

  const showNext = () => {
    setActiveIndex((index) => (index + 1) % facts.length)
  }

  return (
    <section
      aria-labelledby="legal-fact-heading"
      aria-roledescription="carousel"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsHovered(false)
        }
      }}
      className="min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-white p-4 sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">
            Nigerian law
          </p>
          <h2 id="legal-fact-heading" className="mt-0.5 font-display text-lg font-medium text-ink">
            Constitutional provision
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="mr-1 font-mono text-[11px] tabular-nums text-ink-400">
            {String(activeIndex + 1).padStart(2, '0')} / {String(facts.length).padStart(2, '0')}
          </span>
          <button
            aria-label={isPaused ? 'Play slideshow' : 'Pause slideshow'}
            aria-pressed={isPaused}
            onClick={() => setIsPaused((paused) => !paused)}
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-ink/15 bg-white text-ink transition-colors hover:bg-paper"
          >
            {isPaused ? <Play size={14} /> : <Pause size={14} />}
          </button>
          <button
            aria-label="Previous note"
            onClick={showPrevious}
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-ink/15 bg-white text-ink transition-colors hover:bg-paper"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            aria-label="Next note"
            onClick={showNext}
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-ink/15 bg-white text-ink transition-colors hover:bg-paper"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="overflow-hidden">
        <div
          className="flex transition-transform duration-500 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${activeIndex * 100}%)` }}
        >
          {facts.map((item) => (
            <div key={`${item.section}-${item.title}`} className="w-full min-w-0 shrink-0">
              <article className="min-w-0 break-words border-l-2 border-brass pl-3.5 sm:pl-4">
                <h3 className="font-display text-base font-medium leading-snug text-ink sm:text-lg">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-ink-400">{item.detail}</p>
                <p className="mt-3 font-mono text-[11px] text-brass-600">
                  {item.section}, <span className="text-ink-400">{item.source}</span>
                </p>
              </article>
            </div>
          ))}
        </div>
      </div>

      {facts.length > 1 && (
        <div className="mt-4 flex items-center gap-1.5" role="group" aria-label="Slide controls">
          {facts.map((item, idx) => (
            <button
              key={`${item.section}-${item.title}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`Show note ${idx + 1} of ${facts.length}`}
              aria-current={idx === activeIndex ? 'true' : undefined}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeIndex
                  ? 'w-6 bg-brass'
                  : 'w-2.5 bg-ink/15 hover:bg-ink/30'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  )
}
