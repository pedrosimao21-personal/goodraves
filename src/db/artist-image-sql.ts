import { sql } from "drizzle-orm";
import { artists } from "@/db/schema";

/**
 * The photo to show for an artist: our own copy in the R2 bucket when it was made from the current
 * `image_url`, otherwise the original link. A copy made from an older link (an admin fixed the photo
 * since) is never shown. Use this in place of `artists.imageUrl` in every query that feeds a page.
 */
export const artistPhotoUrl = sql<string | null>`CASE WHEN ${artists.mirroredFrom} = ${artists.imageUrl} AND ${artists.mirroredImageUrl} IS NOT NULL THEN ${artists.mirroredImageUrl} ELSE ${artists.imageUrl} END`;

/** The same choice for a whole `artists` row already read from the database. */
export function artistPhotoOf(row: { imageUrl: string | null; mirroredFrom: string | null; mirroredImageUrl: string | null }): string | null {
  return row.mirroredImageUrl && row.mirroredFrom === row.imageUrl ? row.mirroredImageUrl : row.imageUrl;
}
