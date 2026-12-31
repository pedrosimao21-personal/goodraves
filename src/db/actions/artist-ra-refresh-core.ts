import type { artists } from "@/db/schema";
import { isRaImageThere } from "@/services/ra/artist-image";
import { isSameRaNameWithoutSuffix } from "@/services/ra/artist-name";
import { NOT_ON_RA, fetchRArtistById, fetchRArtistByName, type RArtistData } from "@/services/ra/artist-lookup";
import { raPhotoFieldsFromLookup } from "./artist-image-guard";
import { raProfileFieldsFromLookup } from "./artist-ra-profile-core";

type ArtistRow = typeof artists.$inferSelect;

/**
 * Whether the RA artist behind our stored id is still taken as ours: the name matches (give
 * or take RA's "(NL)"), or it was settled before, by an RA photo or an admin's fix.
 */
function isOurs(row: ArtistRow, ra: RArtistData): boolean {
  return row.imageLocked || row.imageSource === "ra" || isSameRaNameWithoutSuffix(row.name, ra.name);
}

async function findRaData(row: ArtistRow): Promise<RArtistData> {
  if (row.raArtistId) {
    const byId = await fetchRArtistById(row.raArtistId);
    if (byId.raArtistId && isOurs(row, byId)) return byId;
  }
  // A locked artist without an RA id was settled by hand as "not the RA artist by that name".
  if (row.imageLocked && !row.raArtistId) return NOT_ON_RA;
  const byName = await fetchRArtistByName(row.name);
  return isSameRaNameWithoutSuffix(row.name, byName.name) ? byName : NOT_ON_RA;
}

/**
 * The artist's RA data for the daily page refresh: by the stored id, else by name. NOT_ON_RA
 * when neither is this artist, so nobody else's events are shown. Throws when a request fails.
 */
export async function fetchRaDataFor(row: ArtistRow): Promise<RArtistData> {
  const ra = await findRaData(row);
  const isNewPhoto = ra.imageUrl !== null && ra.imageUrl !== row.imageUrl;
  return isNewPhoto && !(await isRaImageThere(ra.imageUrl as string)) ? { ...ra, imageUrl: null } : ra;
}

/** The `artists` columns to store for a refresh. An id that turned out to be somebody else's is dropped. */
export function raFieldsFrom(row: ArtistRow, ra: RArtistData, now: Date): Partial<typeof artists.$inferInsert> {
  const isWrongIdDropped = row.raArtistId !== null && ra.raArtistId === null && !row.imageLocked;
  return {
    ...(ra.raArtistId ? { raArtistId: ra.raArtistId } : {}),
    ...(isWrongIdDropped ? { raArtistId: null, countryCode: null, countryName: null } : {}),
    ...(ra.countryCode ? { countryCode: ra.countryCode, countryName: ra.countryName } : {}),
    raUpcomingEvents: JSON.stringify(ra.events),
    raEventsFetchedAt: now,
    // RA's photo, bio, followers and related artists, when the profile found is this artist.
    ...raPhotoFieldsFromLookup(row, ra, now),
    ...raProfileFieldsFromLookup(row, ra),
  };
}
