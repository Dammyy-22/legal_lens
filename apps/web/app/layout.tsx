import type { Metadata } from 'next'

// Display: Clash Display via Fontshare with local Space Grotesk fallback.
// Body & mono: Plus Jakarta Sans and IBM Plex Mono self-hosted via @fontsource.
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import '@fontsource/space-grotesk/700.css'
import '@fontsource/plus-jakarta-sans/400.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'

import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://legallens.ng',
  ),
  title: {
    default: 'LegalLens AI | Nigerian legal information',
    template: '%s | LegalLens AI',
  },
  description:
    'Understand Nigerian law through clear explanations, searchable primary sources, and practical guides.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_NG',
    siteName: 'LegalLens AI',
    title: 'LegalLens AI | Nigerian legal information',
    description:
      'Understand Nigerian law through clear explanations, searchable primary sources, and practical guides.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LegalLens AI | Nigerian legal information',
    description:
      'Understand Nigerian law through clear explanations, searchable primary sources, and practical guides.',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=clash-display@400,500,600,700&display=swap"
        />
      </head>
      <body className="font-body bg-[#F8F7F4] text-ink">
        {children}
      </body>
    </html>
  )
}
