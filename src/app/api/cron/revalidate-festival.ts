import { revalidatePath, revalidateTag } from "next/cache";
import { timetableCacheTag } from "@/db/actions/festival-helpers";

/**
 * Festival pages are served from Vercel's cache for a day. A cron step that changes a festival
 * calls this so its page (and its cached timetable) is rebuilt on the next visit, not a day later.
 */
export function revalidateFestival(festivalId: string): void {
  revalidateTag(timetableCacheTag(festivalId));
  revalidatePath(`/festival/${festivalId}`);
}
