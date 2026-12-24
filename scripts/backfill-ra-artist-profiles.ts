/**
 * Fills in the RA bio, follower count and related artists (ra_bio, ra_followers,
 * ra_related_artists) of every artist whose RA id we already know.
 *
 * The artist page fills these in on its daily refresh, but only for artists someone
 * visits; this does the rest in one go. Each artist is looked up by its stored RA id
 * (exact, unlike a name search), and the details are only saved when RA's name for
 * that id matches ours, the same check the page refresh makes. Nothing else is
 * touched: events, photo and the refresh stamps stay as they are. An artist whose
 * lookup failed keeps ra_related_artists NULL, so a repeat run picks it up again.
 *
 * Always run with --dry-run first: it prints what would change and writes nothing.
 *
 * Usage (needs DATABASE_URL):
 *   npx tsx --env-file=.env.local scripts/backfill-ra-artist-profiles.ts --dry-run [--limit N]
 *   npx tsx --env-file=.env.local scripts/backfill-ra-artist-profiles.ts [--limit N]
 */

export {};

const IS_DRY_RUN = process.argv.includes("--dry-run");
const DEFAULT_LIMIT = 10_000;
/** RA requests in flight at once, and the pause between batches: polite to RA. */
const CONCURRENCY = 4;
const PAUSE_BETWEEN_BATCHES_MS = 300;
const PROGRESS_EVERY = 200;
/** RA blocking us shows up as failure after failure: stop rather than hammer it. */
const MAX_FAILED_BATCHES_IN_A_ROW = 5;

type Outcome = "withBio" | "withoutBio" | "notOnRa" | "nameMismatch" | "error";
type ArtistToFill = { id: string; name: string; raArtistId: string };

function readNumberArg(flag: string): number | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? Number(process.argv[idx + 1]) : undefined;
}

async function loadModules() {
  const [{ db }, { artists }, orm, profile, core, retry] = await Promise.all([
    import("../src/db/index.js"),
    import("../src/db/schema.js"),
    import("drizzle-orm"),
    import("../src/services/ra/artist-profile.js"),
    import("../src/db/actions/artist-ra-profile-core.js"),
    import("../src/lib/retry.js"),
  ]);
  return { db, artists, orm, profile, core, sleep: retry.sleep };
}

type Modules = Awaited<ReturnType<typeof loadModules>>;

async function fillArtist(m: Modules, artist: ArtistToFill): Promise<Outcome> {
  const lookup = await m.profile.lookupRAArtistById(artist.raArtistId);
  if (lookup.status === "error") return "error";
  if (lookup.status === "missing") return "notOnRa";
  const { profile } = lookup;
  const fields = m.core.raProfileFieldsFromLookup(artist, { raArtistId: profile.raArtistId, name: profile.name, ...profile.details });
  if (!("raBio" in fields)) return "nameMismatch";
  if (!IS_DRY_RUN) await m.db.update(m.artists).set(fields).where(m.orm.eq(m.artists.id, artist.id));
  return fields.raBio ? "withBio" : "withoutBio";
}

async function main() {
  const m = await loadModules();
  const prefix = IS_DRY_RUN ? "[DRY RUN] " : "";
  const { and, asc, isNotNull, isNull } = m.orm;

  const rows = await m.db
    .select({ id: m.artists.id, name: m.artists.name, raArtistId: m.artists.raArtistId })
    .from(m.artists)
    .where(and(isNotNull(m.artists.raArtistId), isNull(m.artists.raRelatedArtists)))
    .orderBy(asc(m.artists.name))
    .limit(readNumberArg("--limit") ?? DEFAULT_LIMIT);
  const todo = rows as ArtistToFill[];
  console.log(`${prefix}${todo.length} artists to fill in`);

  const tally: Record<Outcome, number> = { withBio: 0, withoutBio: 0, notOnRa: 0, nameMismatch: 0, error: 0 };
  let failedBatchesInARow = 0;
  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    const outcomes = await Promise.all(todo.slice(i, i + CONCURRENCY).map((a) => fillArtist(m, a).catch((): Outcome => "error")));
    outcomes.forEach((o) => tally[o]++);
    failedBatchesInARow = outcomes.every((o) => o === "error") ? failedBatchesInARow + 1 : 0;
    if (failedBatchesInARow >= MAX_FAILED_BATCHES_IN_A_ROW) {
      console.log(`${prefix}ABORTED: ${MAX_FAILED_BATCHES_IN_A_ROW} batches in a row failed (RA may be blocking us). Run again later to continue.`);
      break;
    }
    const done = Math.min(i + CONCURRENCY, todo.length);
    if (done % PROGRESS_EVERY < CONCURRENCY) console.log(`${prefix}${done}/${todo.length}`, JSON.stringify(tally));
    await m.sleep(PAUSE_BETWEEN_BATCHES_MS);
  }

  console.log(`\n${prefix}Done.`, JSON.stringify(tally));
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
