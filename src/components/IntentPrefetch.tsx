'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** Festival and artist pages: dozens of links per page (a lineup, search results), each a server render if prefetched. */
const PAGE_LINKS = 'a[href^="/festival/"], a[href^="/artist/"]'

/**
 * How long the pointer must rest on a link before its page is prefetched. Moving the mouse
 * across a list of festival cards passes over many links in a second; a short rest means
 * "about to click" (the Vercel log of 22 December showed 7 festival pages prefetched in 4 s
 * with none). Long enough to skip a pass-over, short enough to stay ahead of the click.
 */
const HOVER_DELAY_MS = 120

function pageLinkOf(target: EventTarget | null): HTMLAnchorElement | null {
  return target instanceof Element ? target.closest<HTMLAnchorElement>(PAGE_LINKS) : null
}

/**
 * Prefetches a festival or artist page only when someone shows they are about to open it:
 * resting the pointer on the link, pressing it on a touch screen, or tabbing to it. Those
 * links have `prefetch={false}`, because Next.js would otherwise prefetch every one that
 * scrolls into view, rendering (and querying the database for) pages nobody opens: one look
 * at a 56-artist lineup prefetched over 20 artist pages. Rendered once, in the root layout;
 * listens on the document.
 */
export default function IntentPrefetch() {
  const router = useRouter()

  useEffect(() => {
    const prefetched = new Set<string>()
    let hoverTimer: ReturnType<typeof setTimeout> | null = null

    function prefetch(link: HTMLAnchorElement | null) {
      const href = link?.getAttribute('href')
      if (!href || prefetched.has(href)) return
      prefetched.add(href)
      router.prefetch(href)
    }
    function cancelHover() {
      if (hoverTimer) clearTimeout(hoverTimer)
      hoverTimer = null
    }
    function handlePointerOver(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return // touch is handled on touchstart, without waiting
      const link = pageLinkOf(event.target)
      cancelHover()
      if (link) hoverTimer = setTimeout(() => prefetch(link), HOVER_DELAY_MS)
    }
    function handlePointerOut(event: PointerEvent) {
      if (pageLinkOf(event.target) !== pageLinkOf(event.relatedTarget)) cancelHover()
    }
    const handlePress = (event: Event) => prefetch(pageLinkOf(event.target))

    document.addEventListener('pointerover', handlePointerOver, { passive: true })
    document.addEventListener('pointerout', handlePointerOut, { passive: true })
    document.addEventListener('touchstart', handlePress, { passive: true })
    document.addEventListener('focusin', handlePress)
    return () => {
      cancelHover()
      document.removeEventListener('pointerover', handlePointerOver)
      document.removeEventListener('pointerout', handlePointerOut)
      document.removeEventListener('touchstart', handlePress)
      document.removeEventListener('focusin', handlePress)
    }
  }, [router])

  return null
}
