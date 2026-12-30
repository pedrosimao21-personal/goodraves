import { db } from "@/db";
import { desc, gte, sql } from "drizzle-orm";
import { stickerScans } from "@/db/schema";
import { ADMIN_RECENT_DAYS, ADMIN_STICKER_SCAN_DAYS } from "@/lib/constants";
import { addDays, toIsoDate } from "@/lib/dates";
import { STICKERS, type StickerId } from "@/lib/stickers";

/**
 * Deliberately no "use server": counting is only reachable through the sticker links
 * (/rate, /rave), and the totals only through the admin-checked /admin page.
 */

export type StickerScanTotal = { id: StickerId; label: string; path: string; total: number; recent: number };

/** One day's scans, `counts` in the order of STICKERS. */
export type StickerScanDay = { date: string; counts: number[] };

export type StickerScanSummary = { totals: StickerScanTotal[]; days: StickerScanDay[] };

/** Adds one to today's (UTC) count. Stores nothing about who scanned. */
export async function recordStickerScan(stickerId: StickerId): Promise<void> {
  await db
    .insert(stickerScans)
    .values({ sticker: stickerId, scanDate: toIsoDate(new Date()), count: 1 })
    .onConflictDoUpdate({
      target: [stickerScans.sticker, stickerScans.scanDate],
      set: { count: sql`${stickerScans.count} + 1` },
    });
}

async function loadTotals(today: string): Promise<StickerScanTotal[]> {
  const recentSince = addDays(today, 1 - ADMIN_RECENT_DAYS);
  const rows = await db
    .select({
      sticker: stickerScans.sticker,
      total: sql<number>`sum(${stickerScans.count})`.mapWith(Number),
      recent: sql<number>`coalesce(sum(${stickerScans.count}) filter (where ${stickerScans.scanDate} >= ${recentSince}::date), 0)`.mapWith(Number),
    })
    .from(stickerScans)
    .groupBy(stickerScans.sticker);

  return STICKERS.map((sticker) => {
    const row = rows.find((candidate) => candidate.sticker === sticker.id);
    return { ...sticker, total: row?.total ?? 0, recent: row?.recent ?? 0 };
  });
}

/** The last ADMIN_STICKER_SCAN_DAYS days that had scans, newest first. */
async function loadDays(today: string): Promise<StickerScanDay[]> {
  const rows = await db
    .select()
    .from(stickerScans)
    .where(gte(stickerScans.scanDate, addDays(today, 1 - ADMIN_STICKER_SCAN_DAYS)))
    .orderBy(desc(stickerScans.scanDate));

  const dates = [...new Set(rows.map((row) => row.scanDate))];
  return dates.map((date) => ({
    date,
    counts: STICKERS.map(({ id }) => rows.find((row) => row.scanDate === date && row.sticker === id)?.count ?? 0),
  }));
}

export async function getStickerScanSummary(now: Date): Promise<StickerScanSummary> {
  const today = toIsoDate(now);
  const [totals, days] = await Promise.all([loadTotals(today), loadDays(today)]);
  return { totals, days };
}
