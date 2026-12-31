import type { MetadataRoute } from 'next'
import { fetchSitemapArtists, fetchSitemapFestivals } from '@/db/actions/public-pages-core'
import { toIsoDate } from '@/lib/dates'
import { artistPath, festivalPath } from '@/lib/public-paths'
import { SITE_URL } from '@/lib/site'

// Rebuilt at most daily: the festival list only changes with the daily imports.
export const revalidate = 86400

// Google's per-file cap is 50,000 URLs; both lists are a few thousand at most.
const MAX_FESTIVAL_URLS = 10_000
const MAX_ARTIST_URLS = 10_000

const STATIC_PATHS = ['/', '/top-djs', '/contact', '/privacy', '/terms']

/**
 * Static pages, every festival that hasn't ended yet, and the artists playing them whose page has a
 * photo and content. User-created (custom) festivals stay out.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const today = toIsoDate(new Date())
  const [festivals, artists] = await Promise.all([
    fetchSitemapFestivals(today, MAX_FESTIVAL_URLS),
    fetchSitemapArtists(today, MAX_ARTIST_URLS),
  ])

  return [
    ...STATIC_PATHS.map(path => ({ url: `${SITE_URL}${path}` })),
    ...festivals.map(row => ({ url: `${SITE_URL}${festivalPath(row.id)}`, lastModified: row.updatedAt })),
    ...artists.map(row => ({ url: `${SITE_URL}${artistPath(row.id, row.name)}` })),
  ]
}
