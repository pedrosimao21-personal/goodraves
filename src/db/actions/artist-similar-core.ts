import { inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { artistPhotoUrl } from "@/db/artist-image-sql";
import { artists } from "@/db/schema";

/** A similar artist as the artist page shows it; id is null for an artist we don't have yet. */
export type SimilarArtist = { name: string; id: string | null; image: string | null };

/** A similar artist as stored: RA's related artists carry RA's id, Last.fm's only a name. */
export type SimilarArtistRef = { name: string; raArtistId?: string | null };

type ArtistRow = { id: string; name: string; raArtistId: string | null; imageUrl: string | null };

async function findArtists(refs: SimilarArtistRef[]): Promise<ArtistRow[]> {
  const lowerNames = refs.map((r) => r.name.toLowerCase());
  const raIds = refs.flatMap((r) => (r.raArtistId ? [r.raArtistId] : []));
  // lower(name) hits the case-insensitive unique index; ra_artist_id its partial index.
  const byName = inArray(sql`lower(${artists.name})`, lowerNames);
  return db
    .select({ id: artists.id, name: artists.name, raArtistId: artists.raArtistId, imageUrl: artistPhotoUrl })
    .from(artists)
    .where(raIds.length ? or(byName, inArray(artists.raArtistId, raIds)) : byName);
}

/**
 * Our id and photo for each similar artist we already have, matched on RA's id first and
 * then on the name, so the page can link straight to them without a lookup per card.
 */
export async function resolveSimilarArtists(refs: SimilarArtistRef[]): Promise<SimilarArtist[]> {
  if (!refs.length) return [];
  const rows = await findArtists(refs);
  const byRaId = new Map(rows.flatMap((r) => (r.raArtistId ? [[r.raArtistId, r] as const] : [])));
  const byLowerName = new Map(rows.map((r) => [r.name.toLowerCase(), r] as const));
  return refs.map((ref) => {
    const row = (ref.raArtistId ? byRaId.get(ref.raArtistId) : undefined) ?? byLowerName.get(ref.name.toLowerCase());
    return { name: ref.name, id: row?.id ?? null, image: row?.imageUrl ?? null };
  });
}
