import { createHash } from "node:crypto";
import sharp from "sharp";
import { db } from "@/db";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { festivals } from "@/db/schema";
import { deletePhoto, isPhotoStorageConfigured, photoKeyFromUrl, photoPublicUrl, putPhoto } from "@/services/r2/client";
import { downloadImage } from "@/services/image-download";
import { sleep } from "@/lib/retry";
import { isOurImageUrl } from "@/lib/mirrored-image-loader";
import { FESTIVAL_FLYER_BIG_SUFFIX, FESTIVAL_FLYER_SMALL_SUFFIX, smallFestivalFlyerUrl } from "@/lib/festival-flyer-url";
import {
  ARTIST_PHOTO_CACHE_CONTROL,
  ARTIST_PHOTO_MIRROR_DELAY_MS,
  ARTIST_PHOTO_MIRROR_RETRY_DAYS,
  FESTIVAL_FLYER_MAX_ASPECT,
  FESTIVAL_FLYER_QUALITY,
  FESTIVAL_FLYER_SMALL_WIDTH,
  FESTIVAL_FLYER_WIDTH,
} from "@/lib/constants";

/**
 * Keeps our own copy of each festival flyer in the R2 bucket (migration 1793500000000), so flyers no
 * longer go through Vercel's image optimiser and its monthly quota: an 800 px and a 400 px wide WebP,
 * keeping the poster's shape, named after a hash of their content. `image_url` stays the original.
 * Same approach as artist photos (artist-photo-mirror-core.ts). Plain server module (not "use server").
 */

sharp.cache(false);
sharp.concurrency(1);

export type FlyerMirrorOutcome = { status: "mirrored"; url: string } | { status: "gone" } | { status: "error"; error: string };
export type MirrorFestival = { id: string; imageUrl: string; mirroredImageUrl: string | null };
export type FlyerMirrorSummary = { mirrored: number; gone: number; failed: number; skipped: number; errors: string[]; aborted?: boolean };

/** Fitted inside width x (width * max aspect), never enlarged: a tall lineup poster stays readable but bounded. */
function toFlyerWebp(bytes: Buffer, width: number): Promise<Buffer> {
  return sharp(bytes, { failOn: "none" })
    .rotate()
    .resize({ width, height: width * FESTIVAL_FLYER_MAX_ASPECT, fit: "inside", withoutEnlargement: true })
    .webp({ quality: FESTIVAL_FLYER_QUALITY })
    .toBuffer();
}

/** Removes a copy's two files. Never throws: a file left behind is a few dozen KB. */
export async function deleteFlyerFiles(bigUrl: string | null): Promise<void> {
  if (!bigUrl) return;
  const keys = [photoKeyFromUrl(bigUrl), photoKeyFromUrl(smallFestivalFlyerUrl(bigUrl))].filter((key): key is string => key !== null);
  await Promise.all(keys.map((key) => deletePhoto(key).catch((err) => console.error("[flyer mirror] could not delete", key, err))));
}

async function storeCopy(festivalId: string, bytes: Buffer): Promise<string> {
  const [big, small] = await Promise.all([toFlyerWebp(bytes, FESTIVAL_FLYER_WIDTH), toFlyerWebp(bytes, FESTIVAL_FLYER_SMALL_WIDTH)]);
  // Festival ids are text such as "pf-498964": keep the key to safe characters.
  const base = `festivals/${festivalId.replace(/[^a-zA-Z0-9_-]/g, "_")}/${createHash("sha1").update(big).digest("hex").slice(0, 12)}`;
  await putPhoto(`${base}${FESTIVAL_FLYER_BIG_SUFFIX}`, big, "image/webp", ARTIST_PHOTO_CACHE_CONTROL);
  await putPhoto(`${base}${FESTIVAL_FLYER_SMALL_SUFFIX}`, small, "image/webp", ARTIST_PHOTO_CACHE_CONTROL);
  return photoPublicUrl(`${base}${FESTIVAL_FLYER_BIG_SUFFIX}`);
}

function markFailed(festivalId: string) {
  return db.update(festivals).set({ imageMirrorFailedAt: new Date() }).where(eq(festivals.id, festivalId));
}

/** Makes (or remakes) one festival's copy from its current `image_url`. */
export async function mirrorFestivalFlyer(festival: MirrorFestival): Promise<FlyerMirrorOutcome> {
  let download: Buffer | "gone" | string;
  try {
    download = await downloadImage(festival.imageUrl);
  } catch (err) {
    return { status: "error", error: err instanceof Error ? err.message : String(err) };
  }
  if (download === "gone") {
    await markFailed(festival.id);
    return { status: "gone" };
  }
  if (typeof download === "string") return { status: "error", error: download };

  try {
    const url = await storeCopy(festival.id, download);
    await db
      .update(festivals)
      .set({ mirroredImageUrl: url, mirroredFrom: festival.imageUrl, imageMirroredAt: new Date(), imageMirrorFailedAt: null })
      .where(eq(festivals.id, festival.id));
    if (festival.mirroredImageUrl && festival.mirroredImageUrl !== url) await deleteFlyerFiles(festival.mirroredImageUrl);
    return { status: "mirrored", url };
  } catch (err) {
    // A file we cannot read (not a real image) will not get better by trying again tomorrow: wait the retry period.
    await markFailed(festival.id);
    return { status: "error", error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Festivals with a flyer that has no current copy, not recently found gone. Upcoming festivals first
 * (they are the ones people look at), then the rest at random. Our own addresses are never copied.
 */
async function nextFestivalsToMirror(limit: number): Promise<MirrorFestival[]> {
  const isDueAgain = sql`(${festivals.imageMirrorFailedAt} IS NULL OR ${festivals.imageMirrorFailedAt} < now() - make_interval(days => ${ARTIST_PHOTO_MIRROR_RETRY_DAYS}))`;
  const rows = await db
    .select({ id: festivals.id, imageUrl: festivals.imageUrl, mirroredImageUrl: festivals.mirroredImageUrl })
    .from(festivals)
    .where(and(isNotNull(festivals.imageUrl), sql`${festivals.mirroredFrom} IS DISTINCT FROM ${festivals.imageUrl}`, isDueAgain))
    .orderBy(sql`(${festivals.date} >= to_char(now(), 'YYYY-MM-DD')) DESC`, sql`random()`)
    .limit(limit);
  return rows.flatMap((row) => (row.imageUrl && !isOurImageUrl(row.imageUrl) ? [{ ...row, imageUrl: row.imageUrl }] : []));
}

/** Copies up to `limit` flyers within `deadlineMs`, with a pause between them. What does not fit goes on the next run. */
export async function runFestivalFlyerMirror({ limit, deadlineMs }: { limit: number; deadlineMs: number }): Promise<FlyerMirrorSummary> {
  const summary: FlyerMirrorSummary = { mirrored: 0, gone: 0, failed: 0, skipped: 0, errors: [] };
  if (!isPhotoStorageConfigured()) return { ...summary, errors: ["Photo storage (R2) is not configured"], aborted: true };

  const startedAt = Date.now();
  const batch = await nextFestivalsToMirror(limit);
  for (const [index, festival] of batch.entries()) {
    if (Date.now() - startedAt >= deadlineMs) {
      summary.skipped = batch.length - index;
      break;
    }
    const outcome = await mirrorFestivalFlyer(festival);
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
