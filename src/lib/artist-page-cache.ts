/** Cache tag on one artist page's data (see getArtistPageData). */
export function artistPageCacheTag(artistId: string): string {
  return `artist-page:${artistId}`
}

/** Cache tag on every artist page's data, for changes that show on many of them (a photo). */
export const ALL_ARTIST_PAGES_CACHE_TAG = 'artist-pages'

/**
 * Bump whenever the shape of ArtistPageData (ArtistData included) changes. Vercel keeps cached
 * data across deploys, so without it new code reads week-old entries in the old shape and
 * sections silently disappear (it happened to the bio when Last.fm was replaced). Also bump it after a
 * script changed many artists at once, which no page hears about.
 */
export const ARTIST_PAGE_CACHE_VERSION = 'v6'

/** An artist page is rebuilt at most this often; changes that matter invalidate it sooner. */
export const ARTIST_PAGE_CACHE_SECONDS = 7 * 24 * 60 * 60
