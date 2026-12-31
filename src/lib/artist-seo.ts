import type { Metadata } from 'next'
import type { ArtistData } from '@/db/actions/artists'
import type { ArtistUpcomingFestival } from '@/db/actions/artist-follow-context-core'
import { formatDateRange } from '@/lib/format-date'
import { artistPath } from '@/lib/public-paths'
import { SITE_URL } from '@/lib/site'

const DESCRIBED_SHOWS = 2
const DESCRIBED_GENRES = 3

/** "a", "a & b", "a, b & c". */
function joinList(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}`
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** What the page really has, so the title promises nothing that's missing. */
function pageSections(artist: ArtistData, upcoming: ArtistUpcomingFestival[]): string[] {
  return [
    upcoming.length > 0 || artist.raUpcomingEvents.length > 0 ? 'upcoming festivals' : null,
    artist.topTracks.length > 0 ? 'top tracks' : null,
    artist.bio ? 'bio' : null,
  ].filter((section): section is string => section !== null)
}

/** Title, description, address and share card of an artist page. */
export function buildArtistMetadata(artist: ArtistData, upcoming: ArtistUpcomingFestival[]): Metadata {
  const path = artistPath(artist.id, artist.name)
  const sections = pageSections(artist, upcoming)
  const about = [artist.genres.slice(0, DESCRIBED_GENRES).join(', '), artist.countryName].filter(Boolean).join(', ')
  const shows = upcoming.slice(0, DESCRIBED_SHOWS).map((show) => `${show.name} (${formatDateRange(show.date, show.endDate)})`)
  const description = [
    `${artist.name}${about ? ` (${about})` : ''} on Goodraves.`,
    shows.length > 0 ? `Next up: ${joinList(shows)}.` : null,
    sections.length > 0 ? `See ${joinList(sections)}, and rate the sets you saw.` : 'Rate the sets you saw.',
  ].filter(Boolean).join(' ')
  const images = artist.imageUrl ? { images: [artist.imageUrl] } : {}

  return {
    title: `${artist.name}${sections.length > 0 ? ` · ${capitalise(joinList(sections))}` : ''} · Goodraves`,
    description,
    alternates: { canonical: path },
    openGraph: { title: artist.name, description, url: path, siteName: 'Goodraves', ...images },
    twitter: { card: 'summary', title: artist.name, description, ...images },
  }
}

/** schema.org markup linking the page to the same artist elsewhere. DJs are a MusicGroup there, solo acts included. */
export function buildArtistJsonLd(artist: ArtistData): object {
  const sameAs = [
    artist.spotifyId ? `https://open.spotify.com/artist/${artist.spotifyId}` : null,
    artist.raArtistId ? `https://ra.co/dj/${artist.raArtistId}` : null,
  ].filter(Boolean)
  return {
    '@context': 'https://schema.org',
    '@type': 'MusicGroup',
    name: artist.name,
    url: `${SITE_URL}${artistPath(artist.id, artist.name)}`,
    ...(artist.imageUrl ? { image: artist.imageUrl } : {}),
    ...(artist.genres.length > 0 ? { genre: artist.genres } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  }
}
