"use server";

import { artistPhotoUrl } from "@/db/artist-image-sql";
import { artistPopularityOf } from "@/db/artist-popularity-sql";
import { unstable_cache } from "next/cache";
import { db } from "@/db";
import { artists } from "@/db/schema";
import { desc, gt } from "drizzle-orm";

const popularity = artistPopularityOf(artists);

const DEFAULT_POPULAR_LIMIT = 12;
const MAX_POPULAR_LIMIT = 50;
const POPULAR_CACHE_REVALIDATE_SECONDS = 60 * 60;

export type PopularArtist = {
  id: string;
  name: string;
  imageUrl: string | null;
  /** The largest audience count we have (RA followers, else stored Last.fm/Spotify counts). */
  followers: number;
};

const getCachedPopularArtists = unstable_cache(
  async (limit: number): Promise<PopularArtist[]> => {
    const rows = await db
      .select({
        id: artists.id,
        name: artists.name,
        imageUrl: artistPhotoUrl,
        followers: popularity,
      })
      .from(artists)
      .where(gt(popularity, 0))
      .orderBy(desc(popularity))
      .limit(limit);

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      imageUrl: r.imageUrl ?? null,
      followers: Number(r.followers) || 0,
    }));
  },
  ["popular-artists"],
  { revalidate: POPULAR_CACHE_REVALIDATE_SECONDS }
);

/**
 * Fetch the most popular artists ordered by audience size (see artistPopularityOf).
 * Used for DJ suggestion chips on the Top DJs page. Public, non-user-specific
 * data — cached for an hour — and `limit` is clamped since it's a
 * client-supplied, unauthenticated argument.
 */
export async function getPopularArtists(
  limit = DEFAULT_POPULAR_LIMIT
): Promise<PopularArtist[]> {
  const cappedLimit = Math.min(Math.max(1, limit), MAX_POPULAR_LIMIT);
  return getCachedPopularArtists(cappedLimit);
}
