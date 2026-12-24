import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

type PopularityColumns = { raFollowers: AnyPgColumn; lastfmListeners: AnyPgColumn; spotifyFollowers: AnyPgColumn };

/**
 * The best guess at how well known an artist is: the largest audience count we have. RA's
 * follower count is the one still refreshed; Last.fm listeners and Spotify followers are what
 * those APIs gave before they stopped. Takes the `artists` table or an alias of it.
 */
export function artistPopularityOf(t: PopularityColumns): SQL<number> {
  return sql<number>`GREATEST(COALESCE(${t.raFollowers}, 0), COALESCE(${t.lastfmListeners}, 0), COALESCE(${t.spotifyFollowers}, 0))`;
}
