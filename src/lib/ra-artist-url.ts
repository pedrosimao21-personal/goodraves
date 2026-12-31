/**
 * An artist's page on Resident Advisor, by RA's id. Without a known id it is RA's search: an
 * address guessed from the name can open somebody else's page ("Storm" is /dj/storm-nl there).
 */
export function raArtistUrl(raArtistId: string | null | undefined, artistName: string): string {
  return raArtistId ? `https://ra.co/dj/${raArtistId}` : `https://ra.co/search?q=${encodeURIComponent(artistName)}`
}
