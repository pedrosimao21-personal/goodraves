import { parseLocalDate } from '@/lib/dates'
import { hasAnnouncedTimes } from '@/lib/event-schedule'

const MS_PER_DAY = 86_400_000
const MONOGRAM_WORDS = 2
const SOURCE_PREFIX_LENGTH = 3 // 'ra-', 'ff-', 'pf-'

/** The festival as this page renders it. */
export type FestivalEvent = Record<string, any>

/** Transform a DB festival row into the page's event shape. */
export function transformDbFestival(dbFestival: any): FestivalEvent {
  return {
    id: dbFestival.id,
    // What the page shows; a venue night gets its lineup added (festival-display-name-sql.ts).
    name: dbFestival.displayName ?? dbFestival.name,
    // The source's own name: the Spotify playlist lookup searches with it.
    sourceName: dbFestival.name,
    date: dbFestival.date,
    endDate: dbFestival.endDate,
    startTime: dbFestival.startTime,
    endTime: dbFestival.endTime,
    venue: dbFestival.venue ? { name: dbFestival.venue, city: dbFestival.location ?? '' } : undefined,
    location: dbFestival.location,
    imageUrl: dbFestival.imageUrl,
    interestedCount: dbFestival.interestedCount ?? 0,
    visitorsCount: dbFestival.visitorsCount ?? 0,
    genres: dbFestival.genres ?? [],
    // Photos come with the lineup; isImageLookupDue marks the ones worth a lookup from the page.
    attractions: dbFestival.lineup
      ? dbFestival.lineup.map((a: any) => ({ id: a.id, name: a.name, image: a.image ?? null, isImageLookupDue: a.isImageLookupDue }))
      : [],
  }
}

export type SourceLink = { url: string; name: string }

/** The page on the site this festival was imported from, if any. */
export function getSourceLink(id: string): SourceLink | null {
  if (id.startsWith('ra-')) return { url: `https://ra.co/events/${id.slice(SOURCE_PREFIX_LENGTH)}`, name: 'Resident Advisor' }
  if (id.startsWith('ff-')) return { url: `https://festivalfans.nl/event/${id.slice(SOURCE_PREFIX_LENGTH)}/`, name: 'FestivalFans' }
  if (id.startsWith('pf-')) return { url: `https://partyflock.nl/party/${id.slice(SOURCE_PREFIX_LENGTH)}`, name: 'Partyflock' }
  return null
}

/** Number of calendar days the festival spans (1 for a single-day event). */
export function countFestivalDays(date?: string | null, endDate?: string | null): number {
  if (!date || !endDate || endDate <= date) return 1
  return Math.round((parseLocalDate(endDate).getTime() - parseLocalDate(date).getTime()) / MS_PER_DAY) + 1
}

/**
 * The announced hours for the Time row: "16:00 – 04:00 (next day)" for a night
 * that runs past midnight, "12:00 first day – 23:00 last day" across several
 * days (or "… – 10:00 morning after" when it runs into the next morning). Null
 * when the source gave no times.
 */
export function formatEventTimes(startTime?: string | null, endTime?: string | null, dayCount = 1): string | null {
  if (!startTime || !hasAnnouncedTimes(startTime, endTime)) return null
  if (!endTime) return `From ${startTime}`
  if (dayCount > 1) return endTime <= '12:00' ? `${startTime} first day – ${endTime} morning after` : `${startTime} first day – ${endTime} last day`
  return endTime < startTime ? `${startTime} – ${endTime} (next day)` : `${startTime} – ${endTime}`
}

/** First letters of the first two words, e.g. "Kade Weekender" → "KW". */
export function toMonogram(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, MONOGRAM_WORDS).map((word) => word[0]).join('')
}
