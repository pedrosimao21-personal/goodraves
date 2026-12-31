import { db } from "@/db";
import { and, desc, eq } from "drizzle-orm";
import { festivalArtists, festivals } from "@/db/schema";
import { isSameRaName, isSameRaNameWithoutSuffix, raSlugFor, withoutRaNameSuffix } from "@/services/ra/artist-name";
import {
  fetchRAEventArtists,
  lookupRAArtistById,
  lookupRAArtistBySlug,
  searchRAArtists,
  type RAArtistProfile,
  type RAArtistRef,
  type RAProfileLookup,
} from "@/services/ra/artist-profile";

/**
 * Which RA artist is ours? Tried from most to least certain, and every step needs RA's name
 * to be ours, so an artist we can't tell apart stays without a photo rather than getting
 * somebody else's:
 *   1. the RA id we stored;
 *   2. the RA lineups the artist is on in our database, which carry exact ids;
 *   3. RA's page address made from the name;
 *   4. RA's search, only when RA has a single artist by that name.
 */

/** How many of an artist's RA lineups to read: one can list them without a link. */
const MAX_LINEUPS_TO_READ = 2;

export type FoundBy = "stored id" | "lineup" | "page address" | "search";

export type FinderArtist = { id: string; name: string; raArtistId: string | null };

export type FinderResult =
  | { status: "found"; profile: RAArtistProfile; foundBy: FoundBy }
  | { status: "missing" }
  /** RA has artists with (nearly) this name, but none we can be sure of. */
  | { status: "unsure"; raName: string | null }
  | { status: "error"; error: unknown };

/** Lineups read during one run, so a festival with twenty missing photos is fetched once. */
export type LineupCache = Map<string, Promise<RAArtistRef[]>>;

function readLineup(raEventId: string, cache: LineupCache): Promise<RAArtistRef[]> {
  const cached = cache.get(raEventId);
  if (cached) return cached;
  const request = fetchRAEventArtists(raEventId);
  cache.set(raEventId, request);
  return request;
}

/** The id RA's own lineups give this artist, or null when they don't settle it. */
async function findIdInLineups(artist: FinderArtist, cache: LineupCache): Promise<string | null> {
  const events = await db
    .select({ raEventId: festivals.sourceId })
    .from(festivalArtists)
    .innerJoin(festivals, eq(festivals.id, festivalArtists.festivalId))
    .where(and(eq(festivalArtists.artistId, artist.id), eq(festivals.source, "ra")))
    .orderBy(desc(festivals.date))
    .limit(MAX_LINEUPS_TO_READ);

  for (const { raEventId } of events) {
    if (!raEventId) continue;
    const matches = (await readLineup(raEventId, cache)).filter((a) => isSameRaName(artist.name, a.name));
    if (matches.length === 1) return matches[0].raArtistId;
  }
  return null;
}

/** The only RA artist by this name in RA's search, or null when there is none or more than one. */
async function findIdBySearch(name: string): Promise<{ raArtistId: string | null; closest: string | null }> {
  const sameName = (await searchRAArtists(withoutRaNameSuffix(name))).filter((a) => isSameRaNameWithoutSuffix(name, a.name));
  const only = sameName.length === 1 && isSameRaName(name, sameName[0].name) ? sameName[0] : null;
  return { raArtistId: only?.raArtistId ?? null, closest: sameName[0]?.name ?? null };
}

/** A lookup's profile when it has our artist's name. Throws when the request failed. */
function profileIfSame(artist: FinderArtist, lookup: RAProfileLookup): RAArtistProfile | null {
  if (lookup.status === "error") throw lookup.error;
  return lookup.status === "found" && isSameRaName(artist.name, lookup.profile.name) ? lookup.profile : null;
}

async function find(artist: FinderArtist, cache: LineupCache): Promise<FinderResult> {
  if (artist.raArtistId) {
    const profile = profileIfSame(artist, await lookupRAArtistById(artist.raArtistId));
    if (profile) return { status: "found", profile, foundBy: "stored id" };
  }

  const lineupId = await findIdInLineups(artist, cache);
  if (lineupId) {
    const profile = profileIfSame(artist, await lookupRAArtistById(lineupId));
    if (profile) return { status: "found", profile, foundBy: "lineup" };
  }

  const bySlug = await lookupRAArtistBySlug(raSlugFor(artist.name));
  const slugProfile = profileIfSame(artist, bySlug);
  if (slugProfile) return { status: "found", profile: slugProfile, foundBy: "page address" };

  const { raArtistId, closest } = await findIdBySearch(artist.name);
  if (raArtistId) {
    const profile = profileIfSame(artist, await lookupRAArtistById(raArtistId));
    if (profile) return { status: "found", profile, foundBy: "search" };
  }

  const nearMiss = closest ?? (bySlug.status === "found" ? bySlug.profile.name : null);
  return nearMiss ? { status: "unsure", raName: nearMiss } : { status: "missing" };
}

/** Finds our artist on RA. A failed request gives "error" (try again later), never "missing". */
export async function findRaArtist(artist: FinderArtist, cache: LineupCache = new Map()): Promise<FinderResult> {
  try {
    return await find(artist, cache);
  } catch (error) {
    return { status: "error", error };
  }
}
