"use server";

import { festivalFlyerUrl } from "@/db/festival-flyer-sql";
import { db } from "@/db";
import { festivals } from "@/db/schema";
import { festivalDisplayName } from "@/db/festival-display-name-sql";
import { sql } from "drizzle-orm";

const NEARBY_SHOWS_LIMIT = 5;
const NEARBY_SHOWS_MAX_LIMIT = 20;

export type NearbyShow = {
  id: string;
  name: string;
  date: string;
  endDate: string | null;
  location: string | null;
  venue: string | null;
  imageUrl: string | null;
};

/**
 * Fetch upcoming shows near a city, ordered by date ascending (soonest first).
 * Matches on city name as a substring of the location or venue fields.
 */
export async function getNearbyShows(
  city: string | null,
  limit = NEARBY_SHOWS_LIMIT
): Promise<NearbyShow[]> {
  if (!city || city.trim().length === 0) return [];

  const cappedLimit = Math.min(Math.max(1, limit), NEARBY_SHOWS_MAX_LIMIT);
  const todayStr = new Date().toISOString().split("T")[0];
  const escaped = city.trim().replace(/[%_\\]/g, "\\$&");
  const pattern = `%${escaped}%`;

  try {
    const rows = await db
      .select({
        id: festivals.id,
        name: festivalDisplayName,
        date: festivals.date,
        endDate: festivals.endDate,
        location: festivals.location,
        venue: festivals.venue,
        imageUrl: festivalFlyerUrl,
      })
      .from(festivals)
      .where(
        sql`${festivals.date} >= ${todayStr}
            AND (${festivals.location} ILIKE ${pattern} OR ${festivals.venue} ILIKE ${pattern})`
      )
      .orderBy(festivals.date)
      .limit(cappedLimit);

    return rows;
  } catch {
    return [];
  }
}
