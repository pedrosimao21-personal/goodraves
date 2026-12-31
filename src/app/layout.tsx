import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { Anybody, Big_Shoulders, Hanken_Grotesk } from 'next/font/google'
import './globals.css'
import Navbar from '@/components/navbar/Navbar'
import ErrorBoundary from '@/components/ErrorBoundary'
import SiteFooter from '@/components/SiteFooter'
import StructuredData from '@/components/StructuredData'
import Providers from '@/components/Providers'
import IntentPrefetch from '@/components/IntentPrefetch'
import { UserDataProvider } from '@/context/UserDataContext'
import { FollowsProvider } from '@/context/FollowsContext'
import { ThemeProvider } from '@/context/ThemeContext'
import { THEME_STORAGE_KEY, THEME_COLORS } from '@/lib/theme-constants'
import { SITE_URL } from '@/lib/site'
import { Suspense } from 'react'

// Runs before hydration so the correct theme (and matching browser-chrome
// color) is set on first paint — no flash of the wrong theme.
const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem('${THEME_STORAGE_KEY}');
    var theme = stored === 'light' || stored === 'dark'
      ? stored
      : (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '${THEME_COLORS.light}' : '${THEME_COLORS.dark}');
  } catch (e) {}
})();
`

// Festival and artist names: condensed by design; the optical-size axis keeps it
// legible when a name is set small.
const bigShoulders = Big_Shoulders({
  subsets: ['latin'],
  variable: '--font-big-shoulders',
  axes: ['opsz'],
  display: 'swap',
})

// Running text.
const hankenGrotesk = Hanken_Grotesk({
  subsets: ['latin'],
  variable: '--font-hanken-grotesk',
  display: 'swap',
})

// Every date, set time, count and label, stretched wide (font-stretch, see
// --label-stretch in globals.css) against the narrow names.
const anybody = Anybody({
  subsets: ['latin'],
  variable: '--font-anybody',
  axes: ['wdth'],
  display: 'swap',
})

export const metadata: Metadata = {
  // Resolves relative share-image and canonical URLs to the public domain.
  metadataBase: new URL(SITE_URL),
  title: 'Goodraves',
  description: 'Goodraves – discover raves & festivals, track what you attended, rate the DJs you saw.',
  // The headphones G on a dark tile. favicon.ico carries 16/32/48 px (Google wants a
  // multiple of 48 for search results), icon.svg is for browsers that take SVG,
  // and the PNGs are all rendered by scripts/generate-brand-icons.mjs
  // (iOS ignores SVG touch icons).
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Goodraves',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Static fallback for the pre-JS instant and non-JS clients; the inline
  // script below immediately corrects this to the active theme's color
  // (THEME_COLORS in lib/theme-constants.ts, kept in sync with --bg-primary
  // in globals.css by hand).
  themeColor: THEME_COLORS.dark,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Nothing here reads the request (no auth(), cookies() or headers()): that would make
  // every route render per request, so public pages (festival, artist, home) could never
  // be served from Vercel's cache and every visit, crawlers included, would wake the
  // database. The browser asks for the session itself (SessionProvider, a cookie-only
  // check that needs no database) and UserDataProvider loads the signed-in user's data
  // client-side.
  return (
    <html lang="en" className={`${bigShoulders.variable} ${hankenGrotesk.variable} ${anybody.variable}`} suppressHydrationWarning>
      <body>
        <StructuredData />
        <Script id="theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <ThemeProvider>
          <Providers>
            <UserDataProvider>
              <FollowsProvider>
                <Navbar />
                <IntentPrefetch />
                <ErrorBoundary>
                  <Suspense fallback={null}>
                    {children}
                  </Suspense>
                </ErrorBoundary>
                <SiteFooter />
              </FollowsProvider>
            </UserDataProvider>
          </Providers>
        </ThemeProvider>
      </body>
    </html>
  )
}
