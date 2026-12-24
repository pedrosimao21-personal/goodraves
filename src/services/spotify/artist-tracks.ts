/**
 * An artist's best-known tracks, from Spotify's track search.
 *
 * Spotify refuses this app its top-tracks endpoint (403), and Last.fm, which gave
 * top tracks before, needs a paid Pro subscription since December 2026. The search
 * still works: Spotify orders it by relevance, which roughly follows popularity, but
 * gives no play counts or previews, and at most 10 results.
 *
 * Plain server-only transport module, like client.ts: call only from src/db/actions/*.
 */

import { SPOTIFY_MARKET, apiFetch } from "./client";

/** Spotify's maximum page size for this app's searches; a larger limit is refused. */
const TRACK_SEARCH_LIMIT = 10;

export type SpotifyTopTrack = { name: string; url: string | null; year: number | null };

/** "Roar - Extended Mix" and "Roar" are one track to a listener: compare on the part before " - ". */
function baseTitle(name: string): string {
  return name.split(" - ")[0].trim().toLowerCase();
}

function releaseYear(releaseDate: unknown): number | null {
  const year = typeof releaseDate === "string" ? Number(releaseDate.slice(0, 4)) : NaN;
  return Number.isFinite(year) && year > 0 ? year : null;
}

/**
 * Up to 10 tracks credited to this Spotify artist (alone or with others, remixes
 * included), in Spotify's order, with later edits of a title already listed dropped.
 */
export async function spotifySearchArtistTopTracks(spotifyId: string, artistName: string): Promise<SpotifyTopTrack[]> {
  const data = await apiFetch("/search", {
    q: `artist:"${artistName.replace(/"/g, "")}"`,
    type: "track",
    limit: TRACK_SEARCH_LIMIT,
    market: SPOTIFY_MARKET,
  });
  const seen = new Set<string>();
  const tracks: SpotifyTopTrack[] = [];
  for (const t of data.tracks?.items ?? []) {
    const isTheirs = (t?.artists ?? []).some((a: any) => a?.id === spotifyId);
    if (!isTheirs || typeof t.name !== "string" || seen.has(baseTitle(t.name))) continue;
    seen.add(baseTitle(t.name));
    tracks.push({ name: t.name, url: t.external_urls?.spotify ?? null, year: releaseYear(t.album?.release_date) });
  }
  return tracks;
}
