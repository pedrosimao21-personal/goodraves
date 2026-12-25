"use server";

import { revalidateTag } from "next/cache";
import { artistPhotoOf, artistPhotoUrl } from "@/db/artist-image-sql";
import { getArtistRefreshDueAt } from "@/lib/artist-refresh-due";
import { artistPageCacheTag } from "@/lib/artist-page-cache";
import { db } from "@/db";
import { eq, inArray, sql } from "drizzle-orm";
import { artists, genres, artistGenres } from "@/db/schema";
import { spotifySearchArtist, spotifyGetArtistAlbums } from "@/services/spotify/client";
import { spotifySearchArtistTopTracks, type SpotifyTopTrack } from "@/services/spotify/artist-tracks";
import { fetchRArtistByName, type RArtistData, type RAUpcomingEvent } from "@/services/ra/client";
import { requireAuth, enforceRateLimit } from "./festival-helpers";
import { canSpotifyReplacePhoto, raPhotoFieldsFromLookup, spotifyPhotoFields } from "./artist-image-guard";
import { raProfileFieldsFromLookup } from "./artist-ra-profile-core";
import { resolveSimilarArtists, type SimilarArtist, type SimilarArtistRef } from "./artist-similar-core";
import type { ArtistCountry } from "@/services/spotify/artist-match";
import { resolveSpotifyArtist } from "./spotify-verify-core";
import {
  MAX_ARTIST_NAME_LENGTH,
  MAX_ENRICHMENT_BATCH_SIZE,
  RATE_LIMIT_CACHE_MAX,
  RATE_LIMIT_SEARCH_MAX,
  RATE_LIMIT_WINDOW_MS,
  SPOTIFY_STALE_MS,
  RA_EVENTS_STALE_MS,
} from "@/lib/constants";

// Where external artist data comes from: Spotify (match, photo, releases, top tracks via its
// track search) and Resident Advisor (bio, followers, related artists, upcoming events, photo,
// country). Last.fm is gone: its API needs a paid Pro subscription since December 2026. Spotify
// no longer gives this app followers, genres, related artists, top tracks or previews. The bio,
// similar artists, top tracks and genres Last.fm gave before stay as a fallback.

function isStaleSpotify(fetchedAt: Date | string | null | undefined): boolean {
  if (!fetchedAt) return true;
  const ms = fetchedAt instanceof Date ? fetchedAt.getTime() : new Date(fetchedAt).getTime();
  return Date.now() - ms > SPOTIFY_STALE_MS;
}

function isStaleRAEvents(fetchedAt: Date | null | undefined): boolean {
  if (!fetchedAt) return true;
  return Date.now() - fetchedAt.getTime() > RA_EVENTS_STALE_MS;
}

// ── Types ──────────────────────────────────────────────────────────────────

// Cached inside artist pages: bump ARTIST_PAGE_CACHE_VERSION when this shape changes.
export type ArtistData = {
  id: string;
  name: string;
  // Spotify
  spotifyId: string | null;
  imageUrl: string | null;
  spotifyFollowers: number | null;
  spotifyAlbums: SpotifyAlbum[];
  /** RA's bio, else the Last.fm one stored before Last.fm closed its API. */
  bio: string | null;
  bioSource: BioSource | null;
  /** RA's related artists, else Last.fm's stored similar artists. */
  similarArtists: SimilarArtist[];
  genres: string[];
  // Last.fm (stored before its API closed; no longer refreshed)
  lastfmId: string | null;
  lastfmListeners: number | null;
  /** Spotify's best-known tracks, else the stored Last.fm list. */
  topTracks: TopTrack[];
  topTracksSource: TopTracksSource | null;
  // Resident Advisor
  raArtistId: string | null;
  raFollowers: number | null;
  raUpcomingEvents: RAUpcomingEvent[];
  // Country (from RA)
  countryCode: string | null;
  countryName: string | null;
  /** Epoch ms when the external data above is due a refresh (see getArtistRefreshDueAt). */
  refreshDueAt: number;
};

type BioSource = "Resident Advisor" | "Last.fm";
type TopTracksSource = "Spotify" | "Last.fm";
/** Spotify's tracks have a release year, Last.fm's a play count. */
export type TopTrack = { name: string; url: string | null; year?: number | null; playcount?: number };
type SpotifyAlbum = { id: string; name: string; releaseDate: string; image: string | null; url: string | null; type: string };

// ── Helpers ────────────────────────────────────────────────────────────────

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

// Shape guards for the cached JSON columns. Deliberately minimal — they check
// the identifying required fields so a stale/schema-drifted blob can't flow to
// the UI as if valid; optional/nullable fields are left to the consumer.
const isSpotifyAlbum = (x: unknown): x is SpotifyAlbum =>
  isRecord(x) && typeof x.id === "string" && typeof x.name === "string";
const isSimilarArtistRef = (x: unknown): x is SimilarArtistRef =>
  isRecord(x) && typeof x.name === "string";
const isTopTrack = (x: unknown): x is TopTrack =>
  isRecord(x) && typeof x.name === "string";
const isRAUpcomingEvent = (x: unknown): x is RAUpcomingEvent =>
  isRecord(x) && typeof x.id === "string" && typeof x.date === "string";

/**
 * Parse a cached JSON array column, dropping any element that fails its shape
 * guard (and returning [] for null / parse errors / a non-array payload). This
 * stops a stale or schema-drifted blob from reaching the UI as if valid — e.g.
 * an old spotifyAlbums shape missing fields the artist page reads.
 */
function parseJsonArray<T>(
  value: string | null | undefined,
  isValid: (item: unknown) => item is T
): T[] {
  if (!value) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isValid);
}

type ArtistRow = typeof artists.$inferSelect;

function bioOf(row: ArtistRow): { bio: string | null; bioSource: BioSource | null } {
  if (row.raBio) return { bio: row.raBio, bioSource: "Resident Advisor" };
  if (row.lastfmBio) return { bio: row.lastfmBio, bioSource: "Last.fm" };
  return { bio: null, bioSource: null };
}

/** Spotify's list when there is one, else (not on Spotify, or not fetched yet) Last.fm's stored one. */
function topTracksOf(row: ArtistRow): { topTracks: TopTrack[]; topTracksSource: TopTracksSource | null } {
  const spotify = parseJsonArray(row.spotifyTopTracks, isTopTrack);
  if (spotify.length) return { topTracks: spotify, topTracksSource: "Spotify" };
  const lastfm = parseJsonArray(row.lastfmTopTracks, isTopTrack);
  return { topTracks: lastfm, topTracksSource: lastfm.length ? "Last.fm" : null };
}

/** RA's related artists when RA has some, else the similar artists Last.fm gave before. */
function similarRefsOf(row: ArtistRow): SimilarArtistRef[] {
  const related = parseJsonArray(row.raRelatedArtists, isSimilarArtistRef);
  return related.length ? related : parseJsonArray(row.lastfmSimilar, isSimilarArtistRef);
}

/** The page's view of an artist row, with its similar artists linked and its genres read. */
async function toArtistData(row: ArtistRow): Promise<ArtistData> {
  const [similarArtists, genres] = await Promise.all([
    resolveSimilarArtists(similarRefsOf(row)),
    fetchArtistGenres(row.id),
  ]);
  return {
    id: row.id,
    name: row.name,
    spotifyId: row.spotifyId ?? null,
    imageUrl: artistPhotoOf(row),
    spotifyFollowers: row.spotifyFollowers ?? null,
    spotifyAlbums: parseJsonArray(row.spotifyAlbums, isSpotifyAlbum),
    ...bioOf(row),
    similarArtists,
    genres,
    lastfmId: row.lastfmId ?? null,
    lastfmListeners: row.lastfmListeners ?? null,
    ...topTracksOf(row),
    raArtistId: row.raArtistId ?? null,
    raFollowers: row.raFollowers ?? null,
    raUpcomingEvents: parseJsonArray(row.raUpcomingEvents, isRAUpcomingEvent),
    countryCode: row.countryCode ?? null,
    countryName: row.countryName ?? null,
    refreshDueAt: getArtistRefreshDueAt(row),
  };
}

// ── Main: fetch artist by DB UUID, refresh stale caches ───────────────────

export async function getArtistData(id: string): Promise<ArtistData | null> {
  const [row] = await db.select().from(artists).where(eq(artists.id, id)).limit(1);
  if (!row) return null;

  // Albums never fetched: the row was made by a flow that saved none.
  // Top tracks never fetched: added after most artists were matched.
  const needsSpotify = isStaleSpotify(row.spotifyFetchedAt) || row.spotifyAlbums === null
    || (row.spotifyId !== null && row.spotifyTopTracks === null);
  // Fetch RA data if we don't have it yet OR if events are stale
  const needsRAData = !row.raArtistId || isStaleRAEvents(row.raEventsFetchedAt);

  if (!needsSpotify && !needsRAData) return toArtistData(row);

  const now = new Date();
  // One RA request gives the id, country, events, photo, bio, followers and related artists.
  // A failed request leaves the stored RA data as it is (null = nothing to write).
  const raRequest = needsRAData ? fetchRArtistByName(row.name).catch((err) => {
    console.error(`[artists] RA refresh failed for "${row.name}":`, err instanceof Error ? err.message : err);
    return null;
  }) : Promise.resolve(null);
  // Spotify matching uses the country, so it only waits for RA when we don't have one yet.
  const country = row.countryCode ? { code: row.countryCode, name: row.countryName } : countryOf(needsSpotify ? await raRequest : null);
  const [spotifyUpdate, raDataUpdate] = await Promise.all([
    needsSpotify ? refreshSpotify(row.name, row.spotifyId, country) : Promise.resolve(null),
    raRequest,
  ]);

  const updateFields: Partial<typeof artists.$inferInsert> = {
    ...(spotifyUpdate ? spotifyFieldsFrom(row, spotifyUpdate, now) : {}),
    ...(raDataUpdate ? raFieldsFrom(row, raDataUpdate, now) : {}),
  };

  if (Object.keys(updateFields).length > 0) {
    const isSaved = await db.update(artists).set(updateFields).where(eq(artists.id, id))
      .then(() => true)
      .catch((err) => {
        console.error(`[artists] Failed to update cache for "${row.name}":`, err);
        return false;
      });
    // Rebuild the cached artist page, so visitors get the fresh data and its new refresh time.
    if (isSaved) revalidateTag(artistPageCacheTag(id));
  }

  // Return merged result immediately without another DB round-trip
  return toArtistData({ ...row, ...updateFields } as ArtistRow);
}

function countryOf(ra: RArtistData | null): ArtistCountry | null {
  return ra?.countryCode ? { code: ra.countryCode, name: ra.countryName } : null;
}

type SpotifyUpdate = NonNullable<Awaited<ReturnType<typeof refreshSpotify>>>;

function spotifyFieldsFrom(row: ArtistRow, update: SpotifyUpdate, now: Date): Partial<typeof artists.$inferInsert> {
  const fields: Partial<typeof artists.$inferInsert> = {
    spotifyId: update.id ?? null,
    spotifyFollowers: update.followers ?? null,
    // null = the request failed: keep what is stored, unless that is the wrong artist's.
    ...(update.albums || update.hadWrongLink ? { spotifyAlbums: update.albums && JSON.stringify(update.albums) } : {}),
    ...(update.topTracks || update.hadWrongLink ? { spotifyTopTracks: update.topTracks && JSON.stringify(update.topTracks) } : {}),
    spotifyFetchedAt: now,
    // An RA or admin-set photo is never replaced by Spotify's.
    ...(canSpotifyReplacePhoto(row) ? spotifyPhotoFields(update.image) : {}),
  };
  return fields;
}

function raFieldsFrom(row: ArtistRow, ra: RArtistData, now: Date): Partial<typeof artists.$inferInsert> {
  return {
    ...(ra.raArtistId ? { raArtistId: ra.raArtistId } : {}),
    ...(ra.countryCode ? { countryCode: ra.countryCode, countryName: ra.countryName } : {}),
    raUpcomingEvents: JSON.stringify(ra.events),
    raEventsFetchedAt: now,
    // RA's photo, bio, followers and related artists, when the profile found is this artist.
    ...raPhotoFieldsFromLookup(row, ra, now),
    ...raProfileFieldsFromLookup(row, ra),
  };
}

async function fetchArtistGenres(artistId: string): Promise<string[]> {
  const rows = await db
    .select({ name: genres.name })
    .from(artistGenres)
    .innerJoin(genres, eq(artistGenres.genreId, genres.id))
    .where(eq(artistGenres.artistId, artistId));
  return rows.map(r => r.name);
}

/** Batched form of fetchArtistGenres — one query for many artist ids. */
async function fetchArtistGenresBatch(artistIds: string[]): Promise<Map<string, string[]>> {
  if (!artistIds.length) return new Map();
  const rows = await db
    .select({ artistId: artistGenres.artistId, name: genres.name })
    .from(artistGenres)
    .innerJoin(genres, eq(artistGenres.genreId, genres.id))
    .where(inArray(artistGenres.artistId, artistIds));

  const byArtistId = new Map<string, string[]>();
  for (const row of rows) {
    const list = byArtistId.get(row.artistId);
    if (list) list.push(row.name);
    else byArtistId.set(row.artistId, [row.name]);
  }
  return byArtistId;
}

/** Result of refreshSpotify when a wrong stored link is dropped. */
const CLEARED_SPOTIFY = {
  id: null as string | null,
  image: null as string | null,
  followers: 0,
  albums: [] as any[],
  topTracks: [] as SpotifyTopTrack[],
  hadWrongLink: true,
};

async function refreshSpotify(name: string, existingSpotifyId: string | null, country: ArtistCountry | null) {
  try {
    // The stored link is only kept while it still points at an artist with our
    // name (Franck was linked to Frank Ocean); otherwise re-matched by exact name.
    const { artist: spArtist, hadWrongLink } = await resolveSpotifyArtist(name, existingSpotifyId, country);

    if (!spArtist) {
      console.warn(`[artists] No Spotify artist found for "${name}"`);
      // A stored link that pointed at somebody else, with nothing to replace it, is cleared.
      return hadWrongLink ? CLEARED_SPOTIFY : null;
    }

    // Top tracks come from Spotify's track search: its top-tracks endpoint is refused (see artist-tracks.ts).
    // Each is null on failure, so what is already stored is kept rather than replaced by nothing.
    const [albums, topTracks] = await Promise.all([
      spotifyGetArtistAlbums(spArtist.id).catch((err): any[] | null => {
        console.error(`[spotify] Failed to fetch albums for "${spArtist.name}":`, err instanceof Error ? err.message : err);
        return null;
      }),
      spotifySearchArtistTopTracks(spArtist.id, spArtist.name).catch((err): SpotifyTopTrack[] | null => {
        console.error(`[spotify] Failed to fetch top tracks for "${spArtist.name}":`, err instanceof Error ? err.message : err);
        return null;
      }),
    ]);
    albums?.sort((a: any, b: any) => (b.releaseDate || '').localeCompare(a.releaseDate || ''));

    return { ...spArtist, albums, topTracks, hadWrongLink };
  } catch (err) {
    console.error(`[artists] Spotify refresh failed for "${name}":`, err instanceof Error ? err.message : err);
    return null;
  }
}


// ── Snapshot: fast DB-only read, no external API calls ────────────────────
// Used for progressive loading — returns cached data immediately so the page
// can render, while a separate call to getArtistData refreshes stale data.

export async function getArtistDataSnapshot(id: string): Promise<ArtistData | null> {
  const [row] = await db.select().from(artists).where(eq(artists.id, id)).limit(1);
  if (!row) return null;

  return toArtistData(row);
}

// ── Clear artist cache: wipes the external data so it re-fetches on next load ─
// Used by the "Report wrong data" button on the artist page. The Last.fm bio, similar
// artists and top tracks are kept: Last.fm's API is closed, so nothing could replace them.

export async function clearArtistCache(artistId: string): Promise<void> {
  // Destructive global cache wipe — restrict to authenticated users and rate-limit.
  await requireAuth();
  await enforceRateLimit("cache-clear", RATE_LIMIT_CACHE_MAX, RATE_LIMIT_WINDOW_MS);
  await db.update(artists).set({
    spotifyId: null,
    imageUrl: null,
    spotifyFollowers: null,
    spotifyAlbums: null,
    spotifyTopTracks: null,
    spotifyFetchedAt: null,
    relatedArtists: null,
    relatedArtistsFetchedAt: null,
    raArtistId: null,
    raUpcomingEvents: null,
    raEventsFetchedAt: null,
    raBio: null,
    raFollowers: null,
    raRelatedArtists: null,
    countryCode: null,
    countryName: null,
  }).where(eq(artists.id, artistId));
}

// Used when navigating to a similar artist that may not be in the DB yet.

export async function getOrCreateArtistByName(name: string): Promise<{ id: string; name: string }> {
  // Reachable from public (logged-out) artist pages, so this is intentionally
  // not auth-gated. Validate input to prevent junk/oversized rows; abuse of the
  // create path is further mitigated by rate limiting (see SECURITY_PLAN #6).
  const trimmed = name?.trim() ?? "";
  if (!trimmed || trimmed.length > MAX_ARTIST_NAME_LENGTH) {
    throw new Error("Invalid artist name");
  }
  name = trimmed;

  const [existing] = await db.select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(sql`lower(${artists.name}) = lower(${name})`)
    .limit(1);

  if (existing) return existing;

  // Only new-artist creation is rate-limited; existing-artist lookups above are
  // unthrottled so public navigation/enrichment is not degraded.
  await enforceRateLimit("artist-create", RATE_LIMIT_SEARCH_MAX, RATE_LIMIT_WINDOW_MS);

  const [created] = await db
    .insert(artists)
    .values({ name })
    .onConflictDoNothing()
    .returning({ id: artists.id, name: artists.name });

  if (created) return created;

  // Race condition: another request inserted between our select and insert
  const [raced] = await db.select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(sql`lower(${artists.name}) = lower(${name})`)
    .limit(1);

  return raced;
}

// ── Legacy: bulk Spotify image fetch for lineup cards ─────────────────────
// Extracted to artist-images.ts for SRP compliance.
// Import directly: import { getArtistsWithImages } from "@/db/actions/artist-images"

// ── Batch enrichment server action for Top DJs page ───────────────────────
// Called from useSpotifyEnrichment hook on the client side.
// Returns the photo (stored, else Spotify) and stored genres for each artist name.

export async function enrichArtistNamesBatch(
  names: string[]
): Promise<Record<string, { name: string; image: string | null; genres: string[] }>> {
  // Reachable from the public Top DJs page, so not auth-gated. Cap the batch
  // size to bound outbound Spotify traffic (see SECURITY_PLAN #15);
  // rate limiting (#6) further constrains abuse.
  if (names.length > MAX_ENRICHMENT_BATCH_SIZE) {
    throw new Error(`Batch size must not exceed ${MAX_ENRICHMENT_BATCH_SIZE}`);
  }
  await enforceRateLimit("enrich", RATE_LIMIT_SEARCH_MAX, RATE_LIMIT_WINDOW_MS);
  const results: Record<string, { name: string; image: string | null; genres: string[] }> = {};

  // Reuse cached artists rows instead of re-hitting Spotify for names already
  // enriched elsewhere (e.g. via festival lineup imports). Genres are only what
  // is stored: no source we can still call has them.
  const lowerNames = names.map((n) => n.toLowerCase());
  const cachedRows = await db.select({
    id: artists.id,
    name: artists.name,
    imageUrl: artistPhotoUrl,
    spotifyFetchedAt: artists.spotifyFetchedAt,
  }).from(artists).where(sql`lower(${artists.name}) IN ${lowerNames}`);

  const cachedByLower = new Map(cachedRows.map((r) => [r.name.toLowerCase(), r]));
  const genresByArtistId = await fetchArtistGenresBatch(cachedRows.map((r) => r.id));
  // A stored photo (RA, manual, Spotify) wins; Spotify is only asked for a photo we lack.
  const hasPhoto = (r: (typeof cachedRows)[number]) => Boolean(r.imageUrl) || !isStaleSpotify(r.spotifyFetchedAt);

  await Promise.all(
    names.map(async (name) => {
      const row = cachedByLower.get(name.toLowerCase());
      const genres = row ? genresByArtistId.get(row.id) ?? [] : [];
      const image = row && hasPhoto(row)
        ? row.imageUrl ?? null
        : (await spotifySearchArtist(name).catch(() => null))?.image ?? null;
      results[name.toLowerCase()] = { name, image, genres };
    })
  );

  return results;
}
