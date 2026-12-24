import { foldArtistName } from "@/lib/lineup-name";
import type { RArtistData } from "@/services/ra/client";

/**
 * The bio, follower count and related artists of an RA lookup, as `artists` columns.
 * Empty when RA's profile isn't this artist: the lookup goes by a slug made from the
 * name, which can land on somebody else, so RA's spelling of the name must fold to ours
 * (the same check the RA photo gets in artist-image-guard.ts).
 */
export function raProfileFieldsFromLookup(row: { name: string }, ra: RArtistData | null) {
  if (!ra?.raArtistId || !ra.name || foldArtistName(ra.name) !== foldArtistName(row.name)) return {};
  return {
    raBio: ra.bio,
    raFollowers: ra.followers,
    raRelatedArtists: JSON.stringify(ra.relatedArtists),
  };
}
