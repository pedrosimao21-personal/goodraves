import {
  LASTFM_STALE_MS,
  RA_EVENTS_STALE_MS,
  RELATED_ARTISTS_STALE_MS,
  SPOTIFY_STALE_MS,
} from '@/lib/constants'

type FetchedAt = Date | string | null | undefined

// At most one refresh a day: the RA window, the shortest one. Also stops a source that
// keeps failing (its stamp never moves) from making every visit ask again.
const MIN_REFRESH_INTERVAL_MS = RA_EVENTS_STALE_MS

/** The fetch times that decide when an artist's Spotify / Last.fm / RA data goes stale. */
export type ArtistFetchStamps = {
  spotifyId: string | null
  spotifyFetchedAt: FetchedAt
  lastfmFetchedAt: FetchedAt
  relatedArtistsFetchedAt: FetchedAt
  raEventsFetchedAt: FetchedAt
}

/** Epoch ms of a fetch time; 0 when never fetched. */
function toMs(fetchedAt: FetchedAt): number {
  return fetchedAt ? new Date(fetchedAt).getTime() : 0
}

/** When data fetched at `fetchedAt` goes stale (epoch ms); 0 = never fetched, so due now. */
function staleAt(fetchedAt: FetchedAt, staleMs: number): number {
  if (!fetchedAt) return 0
  return toMs(fetchedAt) + staleMs
}

/**
 * Epoch ms at which the artist page should ask the server to refresh this artist's
 * external data: the earliest of the staleness windows getArtistData checks, but no
 * sooner than a day after the last fetch that succeeded. It travels inside the cached
 * page, so a visit before then makes no database call.
 */
export function getArtistRefreshDueAt(stamps: ArtistFetchStamps): number {
  const due = [
    staleAt(stamps.lastfmFetchedAt, LASTFM_STALE_MS),
    staleAt(stamps.spotifyFetchedAt, SPOTIFY_STALE_MS),
    staleAt(stamps.raEventsFetchedAt, RA_EVENTS_STALE_MS),
  ]
  // Related artists come from Spotify, so they only go stale for a Spotify-matched artist.
  if (stamps.spotifyId !== null) due.push(staleAt(stamps.relatedArtistsFetchedAt, RELATED_ARTISTS_STALE_MS))
  const lastFetch = Math.max(
    toMs(stamps.lastfmFetchedAt),
    toMs(stamps.spotifyFetchedAt),
    toMs(stamps.relatedArtistsFetchedAt),
    toMs(stamps.raEventsFetchedAt),
  )
  const earliest = lastFetch > 0 ? lastFetch + MIN_REFRESH_INTERVAL_MS : 0
  return Math.max(Math.min(...due), earliest)
}
