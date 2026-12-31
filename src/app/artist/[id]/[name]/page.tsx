import type { Metadata } from 'next'
import { cache } from 'react'
import { getArtistPageData } from '@/db/actions/artist-page-core'
import JsonLd from '@/components/JsonLd'
import { buildArtistJsonLd, buildArtistMetadata } from '@/lib/artist-seo'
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

// Read once for both the metadata and the page.
const loadArtistPage = cache(getArtistPageData)

interface Props {
  params: Promise<{ id: string; name: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, name } = await params
  const { artist, followContext } = await loadArtistPage(id)
  if (artist) return buildArtistMetadata(artist, followContext?.upcomingFestivals ?? [])
  // Not in the database: the browser looks the name up, and search engines should skip the page.
  return { title: `${decodeURIComponent(name)} · Goodraves`, robots: { index: false } }
}

export default async function ArtistDetailPage({ params }: Props) {
  const { id } = await params

  // Server-fetch the DB snapshot and the public follow data (no external API calls), so
  // the initial HTML has real content (better LCP/SEO) and a visit needs no database
  // call from the browser. The client refreshes the artist only once it is due.
  const { artist, followContext } = await loadArtistPage(id)

  return (
    <>
      {artist && <JsonLd data={buildArtistJsonLd(artist)} />}
      <ArtistDetailClient initialArtist={artist} initialFollowContext={followContext} />
    </>
  )
}
