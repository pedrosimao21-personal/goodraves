import { db } from "@/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { artists } from "@/db/schema";
import { toIsoDate } from "@/lib/dates";
import { sleep } from "@/lib/retry";
import { isRaImageThere } from "@/services/ra/artist-image";
import type { RAArtistProfile } from "@/services/ra/artist-profile";
import { raProfileFieldsFromLookup } from "./artist-ra-profile-core";
import { findRaArtist, type FoundBy, type LineupCache } from "./ra-artist-finder-core";
import {
  RA_PHOTO_RECHECK_DAYS,
  RA_PHOTO_REQUEST_DELAY_MS,
  RA_PHOTO_ON_DEMAND_CONCURRENCY,
  RA_PHOTO_MAX_CONSECUTIVE_ERRORS,
} from "@/lib/constants";

/**
 * Artist photos, Resident Advisor first. RA's curated DJ profile photo beats a
 * Spotify name search: Spotify is a music catalogue (many underground DJs are
 * missing or share a name with a famous musician), while RA's artist ids come
 * straight from real event lineups. Order of preference: an admin's manual
 * photo (locked, never replaced) > RA > Spotify > nothing. How the RA artist is
 * found, and when one is trusted: ra-artist-finder-core.ts.
 */

export type PhotoArtist = {
  id: string;
  name: string;
  raArtistId: string | null;
  imageUrl: string | null;
  imageSource: string | null;
  imageLocked: boolean;
};

export type PhotoOutcome =
  /** RA photo applied; `replaced` = it took the place of an existing (Spotify) photo. */
  | { status: "photo"; imageUrl: string; replaced: boolean; profile: RAArtistProfile; foundBy: FoundBy }
  /** On RA, name matches, but RA has no photo for them. */
  | { status: "ra-no-photo"; profile: RAArtistProfile; foundBy: FoundBy }
  | { status: "not-on-ra" }
  /** RA only has artists we can't be sure are this one: not used. */
  | { status: "name-mismatch"; raName: string | null }
  | { status: "locked" }
  /** The RA request failed: nothing is recorded, so it is retried later. */
  | { status: "error"; error: unknown };

/** What RA says about this artist, without touching the database. */
export async function previewRaPhoto(artist: PhotoArtist, lineups?: LineupCache): Promise<PhotoOutcome> {
  if (artist.imageLocked) return { status: "locked" };
  const found = await findRaArtist(artist, lineups);
  if (found.status === "error") return { status: "error", error: found.error };
  if (found.status === "missing") return { status: "not-on-ra" };
  if (found.status === "unsure") return { status: "name-mismatch", raName: found.raName };

  const { profile, foundBy } = found;
  const hasPhoto = profile.imageUrl !== null && (profile.imageUrl === artist.imageUrl || (await isRaImageThere(profile.imageUrl)));
  if (!profile.imageUrl || !hasPhoto) return { status: "ra-no-photo", profile, foundBy };
  const replaced = artist.imageUrl !== null && artist.imageUrl !== profile.imageUrl;
  return { status: "photo", imageUrl: profile.imageUrl, replaced, profile, foundBy };
}

/**
 * The RA columns when the artist found isn't the one we had stored: everything the old id
 * brought in (somebody else's events and country) makes way, and the page refresh fetches
 * the right events on its next visit.
 */
function fieldsForNewRaId(artist: PhotoArtist, profile: RAArtistProfile): Partial<typeof artists.$inferInsert> {
  if (profile.raArtistId === artist.raArtistId) return {};
  return {
    raArtistId: profile.raArtistId,
    countryCode: profile.countryCode,
    countryName: profile.countryName,
    raUpcomingEvents: null,
    raEventsFetchedAt: null,
    ...raProfileFieldsFromLookup(artist, { raArtistId: profile.raArtistId, name: profile.name, ...profile.details }),
  };
}

/** Records the outcome. `image_locked = false` in each WHERE, so an admin's fix made meanwhile always wins. */
async function persistOutcome(artist: PhotoArtist, outcome: PhotoOutcome, now: Date): Promise<void> {
  if (outcome.status === "error" || outcome.status === "locked") return;
  const photo = outcome.status === "photo" ? { imageUrl: outcome.imageUrl, imageSource: "ra" } : {};
  const identity = "profile" in outcome ? fieldsForNewRaId(artist, outcome.profile) : {};
  await db
    .update(artists)
    .set({ ...identity, ...photo, raPhotoCheckedAt: now })
    .where(and(eq(artists.id, artist.id), eq(artists.imageLocked, false)));
}

/** Looks the artist up on RA and, unless `isDryRun`, stores what it found. */
export async function applyRaPhoto(artist: PhotoArtist, opts: { isDryRun?: boolean; lineups?: LineupCache } = {}): Promise<PhotoOutcome> {
  const outcome = await previewRaPhoto(artist, opts.lineups);
  if (!opts.isDryRun) await persistOutcome(artist, outcome, new Date());
  return outcome;
}

const PHOTO_COLUMNS = sql`a.id, a.name, a.ra_artist_id AS "raArtistId", a.image_url AS "imageUrl", a.image_source AS "imageSource", a.image_locked AS "imageLocked"`;

/** An artist whose RA photo hasn't been tried within the recheck window. */
const IS_DUE = sql`NOT a.image_locked
  AND a.image_source IS DISTINCT FROM 'ra'
  AND (a.ra_photo_checked_at IS NULL OR a.ra_photo_checked_at < now() - make_interval(days => ${RA_PHOTO_RECHECK_DAYS}))`;

/**
 * The next artists to look up: those in lineups still to come first (they are
 * the ones people see), then ones whose RA id we already know (a sure hit).
 */
export async function selectPhotoCandidates(limit: number): Promise<PhotoArtist[]> {
  const today = toIsoDate(new Date());
  const result = await db.execute(sql`
    SELECT ${PHOTO_COLUMNS} FROM artists a
    WHERE ${IS_DUE} AND EXISTS (SELECT 1 FROM festival_artists fa WHERE fa.artist_id = a.id)
    ORDER BY
      EXISTS (SELECT 1 FROM festival_artists fa JOIN festivals f ON f.id = fa.festival_id
              WHERE fa.artist_id = a.id AND coalesce(f.end_date, f.date) >= ${today}) DESC,
      (a.ra_artist_id IS NOT NULL) DESC,
      a.id
    LIMIT ${limit}`);
  return result.rows as PhotoArtist[];
}

/** Artists on lineups still to come that have no photo, whether or not RA was tried before. */
export async function selectUpcomingWithoutPhoto(limit: number): Promise<PhotoArtist[]> {
  const today = toIsoDate(new Date());
  const result = await db.execute(sql`
    SELECT ${PHOTO_COLUMNS} FROM artists a
    JOIN festival_artists fa ON fa.artist_id = a.id
    JOIN festivals f ON f.id = fa.festival_id
    WHERE NOT a.image_locked AND a.image_url IS NULL AND coalesce(f.end_date, f.date) >= ${today}
    GROUP BY a.id
    ORDER BY count(*) DESC, a.id
    LIMIT ${limit}`);
  return result.rows as PhotoArtist[];
}

export type PhotoBackfillSummary = {
  checked: number;
  /** An RA photo was found where there was none. */
  newPhotos: number;
  /** An RA photo took the place of a Spotify one. */
  replacedPhotos: number;
  raNoPhoto: number;
  notOnRa: number;
  nameMismatches: number;
  errors: number;
  aborted: boolean;
};

function emptySummary(): PhotoBackfillSummary {
  return { checked: 0, newPhotos: 0, replacedPhotos: 0, raNoPhoto: 0, notOnRa: 0, nameMismatches: 0, errors: 0, aborted: false };
}

function tally(summary: PhotoBackfillSummary, outcome: PhotoOutcome): void {
  if (outcome.status === "photo") summary[outcome.replaced ? "replacedPhotos" : "newPhotos"] += 1;
  else if (outcome.status === "ra-no-photo") summary.raNoPhoto += 1;
  else if (outcome.status === "not-on-ra") summary.notOnRa += 1;
  else if (outcome.status === "name-mismatch") summary.nameMismatches += 1;
  else if (outcome.status === "error") summary.errors += 1;
}

function describeOutcome(artist: PhotoArtist, outcome: PhotoOutcome): string {
  switch (outcome.status) {
    case "photo": return `${outcome.replaced ? "REPLACE" : "NEW    "} "${artist.name}" = RA "${outcome.profile.name}" #${outcome.profile.raArtistId} (${outcome.foundBy}${artist.raArtistId && artist.raArtistId !== outcome.profile.raArtistId ? `, was #${artist.raArtistId}` : ""}) -> ${outcome.imageUrl}`;
    case "name-mismatch": return `UNSURE "${artist.name}" vs RA "${outcome.raName}" (not used)`;
    case "ra-no-photo": return `NO PHOTO ON RA "${artist.name}"`;
    case "not-on-ra": return `NOT ON RA "${artist.name}"`;
    case "error": return `ERROR "${artist.name}": ${String(outcome.error)}`;
    default: return `LOCKED "${artist.name}"`;
  }
}

/**
 * Works through the next `limit` due artists, one RA request at a time. Stops
 * early at `deadlineMs` (the daily job's time budget) or after a streak of
 * failed requests (RA down, not a per-artist problem). Idempotent: every
 * artist it settles is stamped, so the next run continues where this stopped.
 */
export async function runArtistPhotoBackfill(opts: {
  limit: number;
  isDryRun?: boolean;
  /** Only artists on upcoming lineups without a photo, ignoring the recheck window. */
  isMissingOnly?: boolean;
  deadlineMs?: number;
  log?: (line: string) => void;
}): Promise<PhotoBackfillSummary> {
  const log = opts.log ?? (() => undefined);
  const startedAt = Date.now();
  const summary = emptySummary();
  const lineups: LineupCache = new Map();
  const candidates = opts.isMissingOnly ? await selectUpcomingWithoutPhoto(opts.limit) : await selectPhotoCandidates(opts.limit);
  let consecutiveErrors = 0;

  for (const artist of candidates) {
    if (opts.deadlineMs !== undefined && Date.now() - startedAt > opts.deadlineMs) break;
    const outcome = await applyRaPhoto(artist, { isDryRun: opts.isDryRun, lineups });
    summary.checked += 1;
    tally(summary, outcome);
    log(describeOutcome(artist, outcome));

    consecutiveErrors = outcome.status === "error" ? consecutiveErrors + 1 : 0;
    if (consecutiveErrors >= RA_PHOTO_MAX_CONSECUTIVE_ERRORS) {
      summary.aborted = true;
      break;
    }
    await sleep(RA_PHOTO_REQUEST_DELAY_MS);
  }
  return summary;
}

/**
 * On-demand pass for a lineup being viewed: tries RA for the named artists that
 * are due, a few at a time, and returns lower-cased name -> new RA photo URL.
 * Each artist is looked up at most once per recheck window, so a lineup costs
 * RA requests on its first views only.
 */
export async function ensureRaPhotos(names: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (names.length === 0) return found;

  const due = (await db.execute(sql`
    SELECT ${PHOTO_COLUMNS} FROM artists a
    WHERE ${IS_DUE} AND lower(a.name) IN (${sql.join(names.map((name) => sql`${name.toLowerCase()}`), sql`, `)})`)).rows as PhotoArtist[];

  const lineups: LineupCache = new Map();
  for (let i = 0; i < due.length; i += RA_PHOTO_ON_DEMAND_CONCURRENCY) {
    const chunk = due.slice(i, i + RA_PHOTO_ON_DEMAND_CONCURRENCY);
    const outcomes = await Promise.all(chunk.map((artist) => applyRaPhoto(artist, { lineups })));
    outcomes.forEach((outcome, index) => {
      if (outcome.status === "photo") found.set(chunk[index].name.toLowerCase(), outcome.imageUrl);
    });
  }
  return found;
}
