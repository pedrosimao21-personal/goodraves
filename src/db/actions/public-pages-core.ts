/**
 * The public festival and artist pages worth showing to search engines: the sitemap lists
 * them all, the home page links to the best known (coming-up section).
 */
import { and, asc, desc, eq, exists, gte, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { artists, festivalArtists, festivals } from "@/db/schema";
import { artistPopularityOf } from "@/db/artist-popularity-sql";
import { festivalDisplayName } from "@/db/festival-display-name-sql";

export type ListedFestival = { id: string; name: string; date: string; endDate: string | null; location: string | null };
export type ListedArtist = { id: string; name: string };

const isPublic = sql`${festivals.source} IS DISTINCT FROM 'custom'`;
const popularity = sql`COALESCE(${festivals.interestedCount}, 0) + COALESCE(${festivals.visitorsCount}, 0)`;

function isUpcoming(today: string): SQL {
  return gte(sql`COALESCE(${festivals.endDate}, ${festivals.date})`, today);
}

/** A stored JSON list with something in it. */
function hasItems(column: typeof artists.spotifyTopTracks | typeof artists.spotifyAlbums | typeof artists.lastfmTopTracks): SQL {
  return sql`COALESCE(${column}, '[]') NOT IN ('[]', 'null')`;
}

/** On an upcoming lineup, with a photo and something to read or hear: a page worth finding. */
function isListedArtist(today: string): SQL {
  const plays = db
    .select({ one: sql`1` })
    .from(festivalArtists)
    .innerJoin(festivals, eq(festivals.id, festivalArtists.festivalId))
    .where(and(eq(festivalArtists.artistId, artists.id), isUpcoming(today), isPublic));
  const hasContent = or(
    isNotNull(artists.raBio),
    isNotNull(artists.lastfmBio),
    hasItems(artists.spotifyTopTracks),
    hasItems(artists.spotifyAlbums),
    hasItems(artists.lastfmTopTracks),
  );
  return and(isNotNull(artists.imageUrl), hasContent, exists(plays))!;
}

export async function fetchSitemapFestivals(today: string, limit: number): Promise<{ id: string; updatedAt: Date }[]> {
  return db
    .select({ id: festivals.id, updatedAt: festivals.updatedAt })
    .from(festivals)
    .where(and(isUpcoming(today), isPublic))
    .orderBy(asc(festivals.date))
    .limit(limit);
}

export async function fetchSitemapArtists(today: string, limit: number): Promise<ListedArtist[]> {
  return db
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(isListedArtist(today))
    .orderBy(desc(artistPopularityOf(artists)), asc(artists.id))
    .limit(limit);
}

/**
 * The best known of the listed artists by RA followers, for the home page. Not artistPopularityOf: its old
 * Last.fm counts put namesakes from other genres on top.
 */
export async function fetchPlayingSoonArtists(today: string, limit: number): Promise<ListedArtist[]> {
  return db
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(isListedArtist(today))
    .orderBy(sql`${artists.raFollowers} DESC NULLS LAST`, asc(artists.id))
    .limit(limit);
}

/** The most followed upcoming festivals, soonest first. */
export async function fetchComingUpFestivals(today: string, limit: number): Promise<ListedFestival[]> {
  const rows = await db
    .select({ id: festivals.id, name: festivalDisplayName, date: festivals.date, endDate: festivals.endDate, location: festivals.location })
    .from(festivals)
    .where(and(isUpcoming(today), isPublic))
    .orderBy(desc(popularity), asc(festivals.date))
    .limit(limit);
  return (rows as ListedFestival[]).sort((a, b) => a.date.localeCompare(b.date));
}
