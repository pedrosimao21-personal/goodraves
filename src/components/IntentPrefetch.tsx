'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** Festival and artist pages: dozens of links per page (a lineup, search results), each a server render if prefetched. */
const PAGE_LINKS = 'a[href^="/festival/"], a[href^="/artist/"]'

/**
 * Prefetches a festival or artist page only when someone shows they are about to open it:
 * hovering the link, pressing it on a touch screen, or tabbing to it. Those links have
 * `prefetch={false}`, because Next.js would otherwise prefetch every one that scrolls into
 * view, rendering (and querying the database for) pages nobody opens: one look at a 56-artist
 * lineup prefetched over 20 artist pages. Hover-to-click usually takes long enough for the page
 * to be ready when the click lands. Rendered once, in the root layout; listens on the document.
 */
export default function IntentPrefetch() {
  const router = useRouter()

  useEffect(() => {
    const prefetched = new Set<string>()
    function handleIntent(event: Event) {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>(PAGE_LINKS) : null
      const href = link?.getAttribute('href')
      if (!href || prefetched.has(href)) return
      prefetched.add(href)
      router.prefetch(href)
    }
    const events = ['pointerover', 'touchstart', 'focusin'] as const
    for (const name of events) document.addEventListener(name, handleIntent, { passive: true })
    return () => {
      for (const name of events) document.removeEventListener(name, handleIntent)
    }
  }, [router])

  return null
}
