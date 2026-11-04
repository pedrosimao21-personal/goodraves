import { db } from "@/db";
import { eq, and, inArray } from "drizzle-orm";
import {
  festivalArtists,
  festivalTimetableSlots,
  festivalGenres,
  festivalB2bSets,
  festivalB2bSetMembers,
  userB2bSetRatings,
  userFestivals,
  userFestivalArtistRatings,
} from "@/db/schema";

/**
 * Additive per-table copy helpers for merging one festival's children onto
 * another. Every function here is safe to re-run (idempotent) — repeating a
 * merge after a partial failure just re-does the same additive work.
 *
 * Deliberately no "use server": these take a bare (loserId, winnerId) pair
 * with no auth check, and are only ever called from festival-merge.ts's
 * requireAdmin-gated mergeFestivals. Without the directive they are plain
 * server-side functions, not independently callable Server Actions.
 */

export async function copyLineup(loserId: string, winnerId: string): Promise<number> {
  const rows = await db
    .select({ artistId: festivalArtists.artistId })
    .from(festivalArtists)
    .where(eq(festivalArtists.festivalId, loserId));
  if (rows.length === 0) return 0;

  await db
    .insert(festivalArtists)
    .values(rows.map((r) => ({ festivalId: winnerId, artistId: r.artistId })))
    .onConflictDoNothing();
  return rows.length;
}

export async function copyTimetableSlots(loserId: string, winnerId: string): Promise<number> {
  const rows = await db
    .select()
    .from(festivalTimetableSlots)
    .where(eq(festivalTimetableSlots.festivalId, loserId));
  if (rows.length === 0) return 0;

  await db
    .insert(festivalTimetableSlots)
    .values(
      rows.map((r) => ({
        festivalId: winnerId,
        artistId: r.artistId,
        stageName: r.stageName,
        startTime: r.startTime,
        endTime: r.endTime,
        stageOrder: r.stageOrder,
        slotOrder: r.slotOrder,
        slotDate: r.slotDate,
      }))
    )
    .onConflictDoNothing();
  return rows.length;
}

export async function copyGenres(loserId: string, winnerId: string): Promise<void> {
  const rows = await db
    .select({ genreId: festivalGenres.genreId })
    .from(festivalGenres)
    .where(eq(festivalGenres.festivalId, loserId));
  if (rows.length === 0) return;

  await db
    .insert(festivalGenres)
    .values(rows.map((r) => ({ festivalId: winnerId, genreId: r.genreId })))
    .onConflictDoNothing();
}

/** Order-independent identity of a B2B set: its sorted member artist ids. */
function toMemberKey(artistIds: string[]): string {
  return [...artistIds].sort().join(",");
}

/**
 * Carries users' ratings of loser B2B sets over to their winner counterparts:
 * the new copy, or the winner set with the same members when the loser set was
 * a duplicate. A rating the user already has on the winner set is kept.
 */
async function copyB2bSetRatings(copies: { fromId: string; toId: string }[]): Promise<void> {
  if (copies.length === 0) return;
  const rows = await db
    .select()
    .from(userB2bSetRatings)
    .where(inArray(userB2bSetRatings.b2bSetId, copies.map((c) => c.fromId)));
  const toIdByFromId = new Map(copies.map((c) => [c.fromId, c.toId]));
  const inserts = rows.flatMap((row) => {
    const b2bSetId = toIdByFromId.get(row.b2bSetId);
    return b2bSetId ? [{ userId: row.userId, b2bSetId, rating: row.rating }] : [];
  });
  if (inserts.length > 0) await db.insert(userB2bSetRatings).values(inserts).onConflictDoNothing();
}

/**
 * Copy B2B sets (+ members and ratings), deduped on the set's members rather
 * than its name. Sources label the same act differently ("A & B" from
 * Partyflock, "A x B" or "A b2b B" from FestivalFans), so a name check lets the
 * same set through twice. The table has no unique constraint to catch it either.
 */
export async function copyB2bSets(loserId: string, winnerId: string): Promise<void> {
  const [loserSets, winnerSets] = await Promise.all([
    db.select().from(festivalB2bSets).where(eq(festivalB2bSets.festivalId, loserId)),
    db.select().from(festivalB2bSets).where(eq(festivalB2bSets.festivalId, winnerId)),
  ]);
  if (loserSets.length === 0) return;

  const allSetIds = [...loserSets, ...winnerSets].map((s) => s.id);
  const memberRows = await db
    .select()
    .from(festivalB2bSetMembers)
    .where(inArray(festivalB2bSetMembers.b2bSetId, allSetIds));
  const membersBySetId = new Map<string, { artistId: string; position: number }[]>();
  for (const m of memberRows) {
    const list = membersBySetId.get(m.b2bSetId) ?? [];
    list.push({ artistId: m.artistId, position: m.position });
    membersBySetId.set(m.b2bSetId, list);
  }
  const keyOf = (setId: string) =>
    toMemberKey((membersBySetId.get(setId) ?? []).map((m) => m.artistId));

  // Seeded with the winner's sets; each copied set is added so two loser sets
  // with the same members are copied only once.
  const seenKeys = new Set(winnerSets.map((s) => keyOf(s.id)));
  const setsToCopy = loserSets.filter((s) => {
    const key = keyOf(s.id);
    if (key === "" || seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const winnerIdByKey = new Map(winnerSets.map((s) => [keyOf(s.id), s.id]));
  if (setsToCopy.length > 0) {
    const newIds = await insertSetCopies(setsToCopy, winnerId, membersBySetId);
    setsToCopy.forEach((s, i) => winnerIdByKey.set(keyOf(s.id), newIds[i]));
  }

  await copyB2bSetRatings(
    loserSets.flatMap((s) => {
      const toId = winnerIdByKey.get(keyOf(s.id));
      return keyOf(s.id) !== "" && toId ? [{ fromId: s.id, toId }] : [];
    })
  );
}

/** Inserts copies of the given sets (+ members) on the winner; returns the new ids in input order. */
async function insertSetCopies(
  sets: { id: string; originalArtistName: string }[],
  winnerId: string,
  membersBySetId: Map<string, { artistId: string; position: number }[]>
): Promise<string[]> {
  // New rows get fresh UUIDs (defaultRandom), so a plain multi-row INSERT with
  // RETURNING preserves order for zipping ids back to their source set.
  const newSetRows = await db
    .insert(festivalB2bSets)
    .values(sets.map((s) => ({ festivalId: winnerId, originalArtistName: s.originalArtistName })))
    .returning({ id: festivalB2bSets.id });

  const memberInserts = sets.flatMap((s, i) =>
    (membersBySetId.get(s.id) ?? []).map((m) => ({
      b2bSetId: newSetRows[i].id,
      artistId: m.artistId,
      position: m.position,
    }))
  );
  if (memberInserts.length > 0) await db.insert(festivalB2bSetMembers).values(memberInserts);
  return newSetRows.map((r) => r.id);
}

/**
 * Upsert the loser's attendance rows onto the winner. On a collision (the
 * same user marked both the loser and winner as attended), keeps the higher
 * rating, concatenates non-empty notes, and keeps the earliest `createdAt`.
 */
export async function copyUserFestivals(loserId: string, winnerId: string): Promise<void> {
  const [loserRows, winnerRows] = await Promise.all([
    db.select().from(userFestivals).where(eq(userFestivals.festivalId, loserId)),
    db.select().from(userFestivals).where(eq(userFestivals.festivalId, winnerId)),
  ]);
  if (loserRows.length === 0) return;

  const winnerByUser = new Map(winnerRows.map((r) => [r.userId, r]));

  for (const loser of loserRows) {
    const existing = winnerByUser.get(loser.userId);
    if (!existing) {
      await db
        .insert(userFestivals)
        .values({ userId: loser.userId, festivalId: winnerId, rating: loser.rating, notes: loser.notes, createdAt: loser.createdAt })
        .onConflictDoNothing();
      continue;
    }

    const rating = maxOrEither(existing.rating, loser.rating);
    const notes = concatNotes(existing.notes, loser.notes);
    const createdAt = existing.createdAt < loser.createdAt ? existing.createdAt : loser.createdAt;
    await db
      .update(userFestivals)
      .set({ rating, notes, createdAt })
      .where(and(eq(userFestivals.userId, loser.userId), eq(userFestivals.festivalId, winnerId)));
  }
}

/**
 * Upsert the loser's per-artist ratings onto the winner. On a collision (the
 * user rated the same artist on both the loser and winner rows — the common
 * case for a merged multi-day festival), the winner's existing rating/notes
 * win when present; this table has no timestamp to break ties by recency.
 */
export async function copyUserFestivalArtistRatings(loserId: string, winnerId: string): Promise<void> {
  const [loserRows, winnerRows] = await Promise.all([
    db.select().from(userFestivalArtistRatings).where(eq(userFestivalArtistRatings.festivalId, loserId)),
    db.select().from(userFestivalArtistRatings).where(eq(userFestivalArtistRatings.festivalId, winnerId)),
  ]);
  if (loserRows.length === 0) return;

  const winnerByKey = new Map(winnerRows.map((r) => [`${r.userId}::${r.artistId}`, r]));

  for (const loser of loserRows) {
    const key = `${loser.userId}::${loser.artistId}`;
    const existing = winnerByKey.get(key);
    if (!existing) {
      await db
        .insert(userFestivalArtistRatings)
        .values({ userId: loser.userId, festivalId: winnerId, artistId: loser.artistId, rating: loser.rating, notes: loser.notes })
        .onConflictDoNothing();
      continue;
    }

    const rating = existing.rating ?? loser.rating;
    const notes = concatNotes(existing.notes, loser.notes);
    await db
      .update(userFestivalArtistRatings)
      .set({ rating, notes })
      .where(
        and(
          eq(userFestivalArtistRatings.userId, loser.userId),
          eq(userFestivalArtistRatings.festivalId, winnerId),
          eq(userFestivalArtistRatings.artistId, loser.artistId)
        )
      );
  }
}

function maxOrEither(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

function concatNotes(a: string | null, b: string | null): string | null {
  const parts = [a, b].map((n) => n?.trim()).filter((n): n is string => !!n);
  if (parts.length === 0) return null;
  if (parts[0] === parts[1]) return parts[0];
  return parts.join("\n\n---\n\n");
}
