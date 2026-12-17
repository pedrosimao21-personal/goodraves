"use server";

import { isOurImageUrl } from "@/lib/mirrored-image-loader";
import { db } from "@/db";
import { eq, sql } from "drizzle-orm";
import { festivals, festivalArtists } from "@/db/schema";
import {
  requireAuth,
  enforceRateLimit,
  ensureArtistsAndGetIds,
  findExistingFestivalByNameDate,
  isUserAdmin,
  MAX_FESTIVAL_NAME_LENGTH,
} from "./festival-helpers";
import { RATE_LIMIT_IMPORT_MAX, RATE_LIMIT_WINDOW_MS } from "@/lib/constants";
import { canonicalizeLineupIds } from "./lineup-canonical";
import { festivalDisplayName } from "@/db/festival-display-name-sql";

/**
 * The name to store. Pages show a venue night under its display name ("Thuishaven:
 * Mall Grab, Milion +6", see festival-display-name-sql.ts), and cards and the admin edit
 * form send that back here. Storing it would replace the source's name with text built
 * from it, so a name equal to the row's current display name means "unchanged".
 */
function resolveStoredName(incomingName: string, existingRow?: { name: string; displayName: string }): string {
  if (existingRow && incomingName === existingRow.displayName) return existingRow.name;
  return incomingName;
}

// ── Upsert a custom festival ──────────────────────────
export async function upsertFestival(data: {
  id: string;
  name: string;
  date: string;
  endDate?: string | null;
  venue?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  imageUrl?: string | null;
  source?: string | null;
  sourceId?: string | null;
  interestedCount?: number | null;
  lineup?: string[];
}): Promise<{ id: string }> {
  const userId = await requireAuth();
  await enforceRateLimit("import", RATE_LIMIT_IMPORT_MAX, RATE_LIMIT_WINDOW_MS);

  if (!data.id || !data.name || data.name.length > MAX_FESTIVAL_NAME_LENGTH) {
    throw new Error("Invalid festival data");
  }

  const [existingRow] = await db
    .select({ id: festivals.id, name: festivals.name, displayName: festivalDisplayName })
    .from(festivals)
    .where(eq(festivals.id, data.id))
    .limit(1);
  const name = resolveStoredName(data.name, existingRow);
  // The client sends back the flyer it was shown, which may be our own R2 copy: never store that as the
  // original (the copy would then be copied from itself, and deleted from under it when remade).
  const sourceImageUrl = data.imageUrl && !isOurImageUrl(data.imageUrl) ? data.imageUrl : null;

  const existingId = await findExistingFestivalByNameDate(name, data.date);
  if (existingId && existingId !== data.id) {
    // A festival with this exact name+date already exists under a different
    // id — most often a live search card for something already imported
    // under another source's id. Redirect to that row instead of throwing
    // (the caller was left with an already-applied optimistic "Going" update
    // and no way to undo it) or creating a duplicate for festival-merge to
    // clean up later.
    return { id: existingId };
  }

  // Any authenticated user can self-service-import a festival that doesn't
  // exist yet (marking an external search result as "Going" for the first
  // time), but once a row exists, only an admin may modify it — otherwise
  // any logged-in user could call this directly with a crafted id and
  // overwrite another festival's name/date/venue, or (via `lineup`) wipe its
  // whole lineup. The two legitimate non-admin call sites (FestivalCard,
  // FestivalDetailClient) always re-send data matching what's already
  // stored, so skipping the write here (rather than throwing) is invisible
  // to them — attendance still proceeds against the existing id.
  if (existingRow && !(await isUserAdmin(userId))) {
    return { id: data.id };
  }

  await db
    .insert(festivals)
    .values({
      id: data.id,
      name,
      date: data.date,
      endDate: data.endDate ?? null,
      venue: data.venue ?? null,
      location: data.location ?? null,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      imageUrl: sourceImageUrl,
      source: data.source ?? "custom",
      sourceId: data.sourceId ?? null,
      interestedCount: data.interestedCount ?? 0,
    })
    .onConflictDoUpdate({
      target: [festivals.id],
      set: {
        name,
        date: data.date,
        venue: data.venue ?? null,
        location: data.location ?? null,
        endDate: sql`COALESCE(${data.endDate ?? null}, ${festivals.endDate})`,
        latitude: sql`COALESCE(${data.latitude ?? null}, ${festivals.latitude})`,
        longitude: sql`COALESCE(${data.longitude ?? null}, ${festivals.longitude})`,
        imageUrl: sql`COALESCE(${sourceImageUrl}, ${festivals.imageUrl})`,
        sourceId: sql`COALESCE(${data.sourceId ?? null}, ${festivals.sourceId})`,
        interestedCount: sql`COALESCE(${data.interestedCount ?? null}, ${festivals.interestedCount})`,
      },
    });

  if (data.lineup !== undefined) {
    await db
      .delete(festivalArtists)
      .where(eq(festivalArtists.festivalId, data.id));

    if (data.lineup.length > 0) {
      const nameToId = await canonicalizeLineupIds(data.id, data.lineup, await ensureArtistsAndGetIds(data.lineup));

      await db
        .insert(festivalArtists)
        .values(
          data.lineup
            .filter((name) => nameToId[name])
            .map((name) => ({
              festivalId: data.id,
              artistId: nameToId[name],
            }))
        )
        .onConflictDoNothing();
    }
  }

  return { id: data.id };
}

