import { sql } from "drizzle-orm";
import { festivals } from "@/db/schema";

/**
 * The flyer to show for a festival: our own copy in the R2 bucket when it was made from the current
 * `image_url`, otherwise the original link. Use this in place of `festivals.imageUrl` in every query
 * that feeds a page; matching, imports and backfills keep reading `festivals.imageUrl`.
 */
export const festivalFlyerUrl = sql<string | null>`CASE WHEN ${festivals.mirroredFrom} = ${festivals.imageUrl} AND ${festivals.mirroredImageUrl} IS NOT NULL THEN ${festivals.mirroredImageUrl} ELSE ${festivals.imageUrl} END`;

/** The same choice for a whole `festivals` row already read from the database. */
export function festivalFlyerOf(row: { imageUrl: string | null; mirroredFrom: string | null; mirroredImageUrl: string | null }): string | null {
  return row.mirroredImageUrl && row.mirroredFrom === row.imageUrl ? row.mirroredImageUrl : row.imageUrl;
}
