// app/layout.tsx
// Fonts are stored in public/fonts and declared in globals.css under their plain names
// ('Fraunces', 'DM Sans', 'DM Mono'), so the build never has to reach Google Fonts.
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'

export const viewport: Viewport = {
  width:        'device-width',
  initialScale: 1,
  maximumScale: 5,
}

export const metadata: Metadata = {
  title:       'Stratify — See exactly why businesses win',
  description: 'Evidence-backed business intelligence. Understand why any company works — and where it could break.',
  openGraph: {
    title:       'Stratify — Business Intelligence',
    description: 'See exactly why businesses win.',
    type:        'website',
  },
  twitter: {
    card:  'summary_large_image',
    title: 'Stratify — See exactly why businesses win',
  },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/Fraunces-Variable.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/DMSans-Variable.woff2"   as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        {children}
        <p style={{ borderTop: '1px solid var(--border)', padding: '16px 32px', textAlign: 'center', fontSize: 12, color: 'var(--muted)', background: 'var(--cream)' }}>
          Stratify is still in development. Reports and features may change.
        </p>
      </body>
    </html>
  )
}
