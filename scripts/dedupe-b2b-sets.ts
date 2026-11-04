/**
 * Removes duplicate B2B sets: sets on the same festival with the same member
 * artists, typically one per source that labelled the act differently
 * ("A & B" vs "A x B"). Two passes:
 *
 *  1. Per festival, group sets by their member artist ids and keep one per
 *     group, preferring a name without HTML entities. Users' ratings of the
 *     dropped sets move to the kept set (a rating already on the kept set
 *     wins); deleting a set then cascades to its members and ratings.
 *  2. Decode HTML entities in the kept names ("A &amp; B" -> "A & B").
 *
 * Usage (needs DATABASE_URL):
 *   npx tsx --env-file=.env scripts/dedupe-b2b-sets.ts [--dry-run]
 */

export {};

const DRY_RUN = process.argv.includes("--dry-run");
const HTML_ENTITY_PATTERN = /&(?:#\d+|#x[0-9a-fA-F]+|\w+);/;

type SetRow = { id: string; festivalId: string; originalArtistName: string };

function hasEntity(name: string): boolean {
  return HTML_ENTITY_PATTERN.test(name);
}

/** Pick the set to keep: entity-free names first, then alphabetical for a stable result. */
function pickKeeper(sets: SetRow[]): SetRow {
  return [...sets].sort((a, b) => {
    const entityOrder = Number(hasEntity(a.originalArtistName)) - Number(hasEntity(b.originalArtistName));
    return entityOrder || a.originalArtistName.localeCompare(b.originalArtistName);
  })[0];
}

async function main() {
  const { db } = await import("../src/db/index.js");
  const { festivalB2bSets, festivalB2bSetMembers, userB2bSetRatings } = await import("../src/db/schema.js");
  const { eq, inArray } = await import("drizzle-orm");
  const { decodeHtmlEntities } = await import("../src/utils/text-normalizer.js");

  const prefix = DRY_RUN ? "[DRY RUN] " : "";

  const sets: SetRow[] = await db
    .select({
      id: festivalB2bSets.id,
      festivalId: festivalB2bSets.festivalId,
      originalArtistName: festivalB2bSets.originalArtistName,
    })
    .from(festivalB2bSets);
  const members = await db
    .select({ b2bSetId: festivalB2bSetMembers.b2bSetId, artistId: festivalB2bSetMembers.artistId })
    .from(festivalB2bSetMembers);

  const artistIdsBySet = new Map<string, string[]>();
  for (const m of members) {
    const list = artistIdsBySet.get(m.b2bSetId) ?? [];
    list.push(m.artistId);
    artistIdsBySet.set(m.b2bSetId, list);
  }

  const groups = new Map<string, SetRow[]>();
  for (const set of sets) {
    const memberKey = [...(artistIdsBySet.get(set.id) ?? [])].sort().join(",");
    // A set with no members has no identity to compare on; leave it alone.
    if (memberKey === "") continue;
    const groupKey = `${set.festivalId}|${memberKey}`;
    const list = groups.get(groupKey) ?? [];
    list.push(set);
    groups.set(groupKey, list);
  }

  const idsToDelete: string[] = [];
  const keeperIdByDroppedId = new Map<string, string>();
  const keepers: SetRow[] = [];
  for (const group of groups.values()) {
    const keeper = pickKeeper(group);
    keepers.push(keeper);
    if (group.length < 2) continue;
    const dropped = group.filter((s) => s.id !== keeper.id);
    idsToDelete.push(...dropped.map((s) => s.id));
    for (const s of dropped) keeperIdByDroppedId.set(s.id, keeper.id);
    console.log(
      `${prefix}${keeper.festivalId}: keep "${keeper.originalArtistName}", drop ${dropped
        .map((s) => `"${s.originalArtistName}"`)
        .join(", ")}`
    );
  }

  const renames = keepers
    .filter((s) => hasEntity(s.originalArtistName))
    .map((s) => ({ id: s.id, from: s.originalArtistName, to: decodeHtmlEntities(s.originalArtistName) }))
    .filter((r) => r.to !== r.from);
  for (const r of renames) console.log(`${prefix}rename "${r.from}" -> "${r.to}"`);

  const droppedRatings =
    idsToDelete.length > 0
      ? await db.select().from(userB2bSetRatings).where(inArray(userB2bSetRatings.b2bSetId, idsToDelete))
      : [];
  const movedRatings = droppedRatings.map((r) => ({
    userId: r.userId,
    b2bSetId: keeperIdByDroppedId.get(r.b2bSetId) as string,
    rating: r.rating,
  }));
  console.log(`${prefix}Moving ${movedRatings.length} ratings from dropped sets to kept sets.`);

  if (!DRY_RUN) {
    if (movedRatings.length > 0) {
      await db.insert(userB2bSetRatings).values(movedRatings).onConflictDoNothing();
    }
    if (idsToDelete.length > 0) {
      await db.delete(festivalB2bSets).where(inArray(festivalB2bSets.id, idsToDelete));
    }
    for (const r of renames) {
      await db.update(festivalB2bSets).set({ originalArtistName: r.to }).where(eq(festivalB2bSets.id, r.id));
    }
  }

  console.log(`${prefix}Deleted ${idsToDelete.length} duplicate sets, renamed ${renames.length}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
