import type { Metadata } from 'next'
import { getArtistDataSnapshot } from '@/db/actions/artists'
import ArtistDetailClient from './ArtistDetailClient'

// Served from Vercel's cache and rebuilt at most once a day (the root layout reads
// nothing from the request, so this applies). A day, not an hour: crawlers visit many
// different pages, and each rebuild wakes the database. Edits that change a page call
// revalidatePath for it, so they still show straight away.
export const revalidate = 86400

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

  // Server-fetch the cached DB snapshot (no external API calls) so the
  // initial HTML has real content instead of a loading skeleton (better
  // LCP/SEO). The client still refreshes stale data afterward.
  const initialArtist = await getArtistDataSnapshot(id)

  return <ArtistDetailClient initialArtist={initialArtist} />
}
