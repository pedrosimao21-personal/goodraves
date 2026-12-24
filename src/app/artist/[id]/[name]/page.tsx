import type { Metadata } from 'next'
import { getArtistPageData } from '@/db/actions/artist-page-core'
import ArtistDetailClient from './ArtistDetailClient'

// Served from Vercel's cache and rebuilt at most once a week (the root layout reads
// nothing from the request, so this applies). Crawlers visit thousands of different
// pages and each rebuild wakes the database, so the window is long. A refresh of the
// artist's data and admin photo fixes invalidate the page's cache tag (see
// getArtistPageData), so those still show straight away.
export const revalidate = 604800

/**
 * No pages are built ahead of time; each one is rendered on its first visit and then cached
 * (the revalidate window above). Without this, a route with a dynamic segment is rendered on
 * every request.
 */
export function generateStaticParams() {
  return []
}

interface Props {
  params: Promise<{ id: string; name: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await params
  const artistName = decodeURIComponent(name)
  return {
    title: `${artistName} – Goodraves`,
    description: `${artistName} – view bio, top tracks, releases, genres and similar artists on Goodraves.`,
    openGraph: {
      title: artistName,
      description: `Artist profile for ${artistName} on Goodraves`,
    },
  }
}

export default async function ArtistDetailPage({ params }: Props) {
  const { id } = await params

  // Server-fetch the DB snapshot and the public follow data (no external API calls), so
  // the initial HTML has real content (better LCP/SEO) and a visit needs no database
  // call from the browser. The client refreshes the artist only once it is due.
  const { artist, followContext } = await getArtistPageData(id)

  return <ArtistDetailClient initialArtist={artist} initialFollowContext={followContext} />
}
