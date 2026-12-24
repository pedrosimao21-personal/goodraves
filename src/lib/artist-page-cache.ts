/** Cache tag on one artist page's data (see getArtistPageData). */
export function artistPageCacheTag(artistId: string): string {
  return `artist-page:${artistId}`
}

/** Cache tag on every artist page's data, for changes that show on many of them (a photo). */
export const ALL_ARTIST_PAGES_CACHE_TAG = 'artist-pages'

/** An artist page is rebuilt at most this often; changes that matter invalidate it sooner. */
export const ARTIST_PAGE_CACHE_SECONDS = 7 * 24 * 60 * 60
