import { createHash } from "node:crypto";
import sharp from "sharp";
import { db } from "@/db";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { artists } from "@/db/schema";
import { deletePhoto, isPhotoStorageConfigured, photoKeyFromUrl, photoPublicUrl, putPhoto } from "@/services/r2/client";
import { photoSourceCandidates, type PhotoSource } from "@/services/ra/photo-sources";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { sleep } from "@/lib/retry";
import { ARTIST_PHOTO_BIG_SUFFIX, ARTIST_PHOTO_SMALL_SUFFIX, smallArtistPhotoUrl } from "@/lib/artist-photo-url";
import {
  ARTIST_PHOTO_CACHE_CONTROL,
  ARTIST_PHOTO_FETCH_TIMEOUT_MS,
  ARTIST_PHOTO_MAX_SOURCE_BYTES,
  ARTIST_PHOTO_MIRROR_DELAY_MS,
  ARTIST_PHOTO_MIRROR_RETRY_DAYS,
  ARTIST_PHOTO_QUALITY,
  ARTIST_PHOTO_SIZE,
  ARTIST_PHOTO_SMALL_SIZE,
} from "@/lib/constants";

/**
 * Keeps our own copy of each artist photo in the R2 bucket (see migration 1793400000000): a 512 px
 * and a 128 px WebP, named after a hash of their content so a changed photo is a new file and no
 * stale copy is ever served from a cache. `image_url` stays the original. Plain server module (not
 * `"use server"`): the daily cron, the one-off script and the admin photo actions call it.
 */

sharp.cache(false);
sharp.concurrency(1);

export type MirrorOutcome =
  | { status: "mirrored"; url: string }
  /** Every version of the photo is gone from its source: flagged, and RA is asked for a new one. */
  | { status: "gone" }
  /** The source or the bucket failed for now (network, rate limit): nothing recorded, tried again later. */
  | { status: "error"; error: string };

export type MirrorArtist = { id: string; imageUrl: string; mirroredImageUrl: string | null; imageSource: string | null; imageLocked: boolean };

type Download = { kind: "found"; bytes: Buffer; source: PhotoSource } | { kind: "gone" } | { kind: "error"; error: string };

async function fetchSource(source: PhotoSource): Promise<Buffer | "gone" | string> {
  const res = await fetchWithTimeout(source.url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; Goodraves photo mirror)" } }, ARTIST_PHOTO_FETCH_TIMEOUT_MS);
  if (res.status === 404 || res.status === 410) return "gone";
  if (!res.ok) return `${source.url} answered ${res.status}`;
  if (!(res.headers.get("content-type") ?? "").startsWith("image/")) return "gone";
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.length > ARTIST_PHOTO_MAX_SOURCE_BYTES ? "gone" : bytes;
}

/** The best version that still exists. "gone" only when every one of them is; any other failure is "error". */
async function downloadBest(imageUrl: string): Promise<Download> {
  let failure: string | null = null;
  for (const source of photoSourceCandidates(imageUrl)) {
    try {
      const result = await fetchSource(source);
      if (typeof result !== "string") return { kind: "found", bytes: result, source };
      if (result !== "gone") failure = result;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
  }
  return failure ? { kind: "error", error: failure } : { kind: "gone" };
}

/** A centred square, never larger than the photo itself (a small source is not blown up and blurred). */
async function toSquareWebp(bytes: Buffer, source: PhotoSource, maxSide: number): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(bytes, { failOn: "none" }).metadata();
  const side = Math.min(maxSide, width, height);
  return sharp(bytes, { failOn: "none" })
    .rotate()
    .resize(side, side, { fit: "cover", position: source.isSquare ? "centre" : "attention" })
    .webp({ quality: ARTIST_PHOTO_QUALITY })
    .toBuffer();
}

function keysOf(bigUrl: string | null): string[] {
  const bigKey = bigUrl ? photoKeyFromUrl(bigUrl) : null;
  const smallKey = bigUrl ? photoKeyFromUrl(smallArtistPhotoUrl(bigUrl)) : null;
  return [bigKey, smallKey].filter((key): key is string => key !== null);
}

/** Removes a copy's two files. Never throws: a file left behind is a few KB. */
export async function deleteMirroredFiles(bigUrl: string | null): Promise<void> {
  await Promise.all(keysOf(bigUrl).map((key) => deletePhoto(key).catch((err) => console.error("[mirror] could not delete", key, err))));
}

async function storeCopy(artistId: string, bytes: Buffer, source: PhotoSource): Promise<string> {
  const [big, small] = await Promise.all([toSquareWebp(bytes, source, ARTIST_PHOTO_SIZE), toSquareWebp(bytes, source, ARTIST_PHOTO_SMALL_SIZE)]);
  const base = `artists/${artistId}/${createHash("sha1").update(big).digest("hex").slice(0, 12)}`;
  await putPhoto(`${base}${ARTIST_PHOTO_BIG_SUFFIX}`, big, "image/webp", ARTIST_PHOTO_CACHE_CONTROL);
  await putPhoto(`${base}${ARTIST_PHOTO_SMALL_SUFFIX}`, small, "image/webp", ARTIST_PHOTO_CACHE_CONTROL);
  return photoPublicUrl(`${base}${ARTIST_PHOTO_BIG_SUFFIX}`);
}

/** Marks a photo whose source is gone; an RA one that is not locked is queued for a fresh lookup. */
async function flagGone(artist: MirrorArtist): Promise<void> {
  const asksRaAgain = artist.imageSource === "ra" && !artist.imageLocked;
  await db
    .update(artists)
    .set({ imageMirrorFailedAt: new Date(), ...(asksRaAgain ? { raPhotoCheckedAt: null } : {}) })
    .where(eq(artists.id, artist.id));
}

/** Makes (or remakes) one artist's copy from their current `image_url`. */
export async function mirrorArtistPhoto(artist: MirrorArtist): Promise<MirrorOutcome> {
  const download = await downloadBest(artist.imageUrl);
  if (download.kind === "error") return { status: "error", error: download.error };
  if (download.kind === "gone") {
    await flagGone(artist);
    return { status: "gone" };
  }

  try {
    const url = await storeCopy(artist.id, download.bytes, download.source);
    await db
      .update(artists)
      .set({ mirroredImageUrl: url, mirroredFrom: artist.imageUrl, imageMirroredAt: new Date(), imageMirrorFailedAt: null })
      .where(eq(artists.id, artist.id));
    if (artist.mirroredImageUrl && artist.mirroredImageUrl !== url) await deleteMirroredFiles(artist.mirroredImageUrl);
    return { status: "mirrored", url };
  } catch (err) {
    // A file we cannot read (not a real image) will not get better by trying again tomorrow: wait the retry period.
    await db.update(artists).set({ imageMirrorFailedAt: new Date() }).where(eq(artists.id, artist.id));
    return { status: "error", error: err instanceof Error ? err.message : String(err) };
  }
}

/** The photo was removed or replaced by an admin: drop the old copy and its files. */
export async function clearMirroredPhoto(artistId: string): Promise<void> {
  const [row] = await db.select({ url: artists.mirroredImageUrl }).from(artists).where(eq(artists.id, artistId)).limit(1);
  await db
    .update(artists)
    .set({ mirroredImageUrl: null, mirroredFrom: null, imageMirroredAt: null, imageMirrorFailedAt: null })
    .where(eq(artists.id, artistId));
  await deleteMirroredFiles(row?.url ?? null);
}

export type MirrorBatchSummary = { mirrored: number; gone: number; failed: number; skipped: number; errors: string[]; aborted?: boolean };

/** Artists with a photo that has no current copy, not recently found gone, in random order so one bad host cannot starve the rest. */
async function nextArtistsToMirror(limit: number, nameFilter: string | null): Promise<MirrorArtist[]> {
  const isDueAgain = sql`(${artists.imageMirrorFailedAt} IS NULL OR ${artists.imageMirrorFailedAt} < now() - make_interval(days => ${ARTIST_PHOTO_MIRROR_RETRY_DAYS}))`;
  const rows = await db
    .select({ id: artists.id, imageUrl: artists.imageUrl, mirroredImageUrl: artists.mirroredImageUrl, imageSource: artists.imageSource, imageLocked: artists.imageLocked })
    .from(artists)
    .where(
      and(
        isNotNull(artists.imageUrl),
        sql`${artists.mirroredFrom} IS DISTINCT FROM ${artists.imageUrl}`,
        isDueAgain,
        nameFilter ? sql`${artists.name} ILIKE ${`%${nameFilter}%`}` : undefined
      )
    )
    .orderBy(sql`random()`)
    .limit(limit);
  return rows.flatMap((row) => (row.imageUrl ? [{ ...row, imageUrl: row.imageUrl }] : []));
}

/**
 * Copies up to `limit` photos within `deadlineMs`, gently (a pause between photos). What does not fit goes
 * on the next run. `nameFilter` limits it to artists whose name contains that text (for trying it out).
 */
export async function runArtistPhotoMirror({ limit, deadlineMs, nameFilter = null }: { limit: number; deadlineMs: number; nameFilter?: string | null }): Promise<MirrorBatchSummary> {
  const summary: MirrorBatchSummary = { mirrored: 0, gone: 0, failed: 0, skipped: 0, errors: [] };
  if (!isPhotoStorageConfigured()) return { ...summary, errors: ["Photo storage (R2) is not configured"], aborted: true };

  const startedAt = Date.now();
  const batch = await nextArtistsToMirror(limit, nameFilter);
  for (const [index, artist] of batch.entries()) {
    if (Date.now() - startedAt >= deadlineMs) {
      summary.skipped = batch.length - index;
      break;
    }
    const outcome = await mirrorArtistPhoto(artist);
    if (outcome.status === "mirrored") summary.mirrored += 1;
    else if (outcome.status === "gone") summary.gone += 1;
    else {
      summary.failed += 1;
      if (summary.errors.length < 3) summary.errors.push(outcome.error);
    }
    await sleep(ARTIST_PHOTO_MIRROR_DELAY_MS);
  }
  return summary;
}
