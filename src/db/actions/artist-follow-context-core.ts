import { db } from "@/db";
import { eq, sql } from "drizzle-orm";
import { userArtistFollows } from "@/db/schema";
import { fetchArtistTimetableSlots, fetchUpcomingLineupRows } from "./artist-upcoming-festivals";
import type { GigSet } from "./following-gig-builder";

const ARTIST_UPCOMING_FESTIVALS_LIMIT = 20;

export type ArtistUpcomingFestival = {
  festivalId: string;
  name: string;
  date: string;
  endDate: string | null;
  location: string | null;
  venue: string | null;
  sets: GigSet[];
};

export type ArtistFollowContext = {
  followerCount: number;
  friendsFollowing: string[];
  upcomingFestivals: ArtistUpcomingFestival[];
};

async function fetchFollowerCount(artistId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(userArtistFollows)
    .where(eq(userArtistFollows.artistId, artistId));
  return row?.count ?? 0;
}

async function fetchUpcomingFestivals(artistId: string): Promise<ArtistUpcomingFestival[]> {
  const rows = await fetchUpcomingLineupRows([artistId], ARTIST_UPCOMING_FESTIVALS_LIMIT);
  const slots = await fetchArtistTimetableSlots(rows.map((r) => r.festivalId), [artistId]);
  return rows.map((row) => ({
    festivalId: row.festivalId,
    name: row.name,
    date: row.date,
    endDate: row.endDate,
    location: row.location,
    venue: row.venue,
    sets: slots
      .filter((slot) => slot.festivalId === row.festivalId)
      .map(({ slotDate, stageName, startTime, endTime }) => ({ slotDate, stageName, startTime, endTime })),
  }));
}

/**
 * The part of the artist page's follow data that is the same for every visitor: the
 * follower count and upcoming festivals on Goodraves. Not a server action, so the
 * server-built (cached) artist page can read it; friendsFollowing is always empty here.
 */
export async function fetchPublicArtistFollowContext(artistId: string): Promise<ArtistFollowContext> {
  const [followerCount, upcomingFestivals] = await Promise.all([
    fetchFollowerCount(artistId),
    fetchUpcomingFestivals(artistId),
  ]);
  return { followerCount, friendsFollowing: [], upcomingFestivals };
}
