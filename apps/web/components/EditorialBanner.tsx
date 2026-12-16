import Image from 'next/image'
import { LEGAL_IMAGES, type LegalImageKey } from '@/lib/legal-images'

export function EditorialBanner({
  imageKey,
  eyebrow,
  title,
  subtitle,
  priority = false,
}: {
  imageKey: LegalImageKey
  eyebrow: string
  title: string
  subtitle: string
  priority?: boolean
}) {
  const image = LEGAL_IMAGES[imageKey]

  return (
    <header className="relative mb-6 min-w-0 overflow-hidden rounded-lg border border-ink/10 bg-ink px-5 py-6 text-white sm:px-7 sm:py-7">
      <Image
        src={image.src}
        alt={image.alt}
        fill
        priority={priority}
        quality={75}
        sizes="(max-width: 1024px) 100vw, 1024px"
        className="object-cover object-center opacity-45"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-ink/95 via-ink/80 to-ink/45"
      />
      <div className="relative z-10 max-w-2xl">
 <p className="font-mono text-[11px] text-brass-400">
          {eyebrow}
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-white sm:text-3xl">
          {title}
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-paper/80">{subtitle}</p>
      </div>
    </header>
  )
}
