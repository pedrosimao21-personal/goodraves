import type { Metadata } from 'next'
import { deriveEventSpan, hasAnnouncedTimes } from '@/lib/event-schedule'
import { formatDateRange } from '@/lib/format-date'
import { artistPath, festivalPath } from '@/lib/public-paths'
import { SITE_URL } from '@/lib/site'
import { extractCountryFromLocation, getCountryIsoCode } from '@/utils/location-normalizer'

/** Acts named in the search description; the rest are counted. */
const DESCRIBED_ACTS = 5
/** Acts listed in the structured data. */
const MAX_PERFORMERS = 50

export type SeoFestival = {
  id: string
  name: string
  displayName: string
  date: string
  endDate: string | null
  startTime: string | null
  endTime: string | null
  venue: string | null
  location: string | null
  countryCode: string | null
  imageUrl: string | null
  lineup: { id: string; name: string }[]
}

/** A page Google should leave out of its results: private, or without a festival on it. */
export const UNLISTED_FESTIVAL_METADATA: Metadata = {
  title: 'Festival · Goodraves',
  description: 'View festival details, lineup, and track your attendance on Goodraves.',
  robots: { index: false },
}

function describeLineup(lineup: SeoFestival['lineup']): string {
  if (lineup.length === 0) return 'Lineup to be announced.'
  const named = lineup.slice(0, DESCRIBED_ACTS).map((act) => act.name).join(', ')
  const rest = lineup.length - DESCRIBED_ACTS
  return `Lineup: ${named}${rest > 0 ? ` and ${rest} more` : ''}.`
}

/** Title, description, address and share card of a festival page. */
export function buildFestivalMetadata(festival: SeoFestival): Metadata {
  const name = festival.displayName.trim()
  const dates = formatDateRange(festival.date, festival.endDate)
  const place = [festival.venue, festival.location].filter(Boolean).join(', ')
  const description = `${dates}${place ? ` at ${place}` : ''}. ${describeLineup(festival.lineup)} Rate the sets you saw and keep track of your festivals.`
  const images = festival.imageUrl ? { images: [festival.imageUrl] } : {}

  return {
    title: `${name}${festival.lineup.length > 0 ? ' lineup' : ''} · ${dates} · Goodraves`,
    description,
    alternates: { canonical: festivalPath(festival.id) },
    openGraph: { title: name, description, url: festivalPath(festival.id), siteName: 'Goodraves', ...images },
    twitter: { card: festival.imageUrl ? 'summary_large_image' : 'summary', title: name, description, ...images },
  }
}

/** Local start and end, as precise as the source announced them. */
function eventDates(festival: SeoFestival): { startDate: string; endDate: string } {
  const span = deriveEventSpan(festival.date, festival.endDate, festival.startTime, festival.endTime)
  if (span) return { startDate: `${span.startDay}T${span.startTime}`, endDate: `${span.endDay}T${span.endTime}` }
  const hasStart = hasAnnouncedTimes(festival.startTime, festival.endTime)
  return {
    startDate: hasStart ? `${festival.date}T${festival.startTime}` : festival.date,
    endDate: festival.endDate ?? festival.date,
  }
}

/** City and country of a "City, Country" location; some sources give only the country. */
function postalAddress(location: string, countryCode: string | null): object {
  const countryName = extractCountryFromLocation(location)
  // The name itself where we have no code for it; schema.org takes either.
  const country = countryCode ?? getCountryIsoCode(countryName ?? location) ?? countryName
  const city = getCountryIsoCode(location) ? null : location.split(',')[0].trim()
  return {
    '@type': 'PostalAddress',
    ...(city ? { addressLocality: city } : {}),
    ...(country ? { addressCountry: country } : {}),
  }
}

/** schema.org event for Google's event results. Null without a place, which Google requires. */
export function buildFestivalJsonLd(festival: SeoFestival): object | null {
  if (!festival.location) return null
  const url = `${SITE_URL}${festivalPath(festival.id)}`
  return {
    '@context': 'https://schema.org',
    '@type': 'MusicEvent',
    name: festival.displayName.trim(),
    url,
    ...eventDates(festival),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: festival.venue ?? festival.location,
      address: postalAddress(festival.location, festival.countryCode),
    },
    ...(festival.imageUrl ? { image: [festival.imageUrl] } : {}),
    ...(festival.lineup.length > 0
      ? { performer: festival.lineup.slice(0, MAX_PERFORMERS).map((act) => ({ '@type': 'MusicGroup', name: act.name, url: `${SITE_URL}${artistPath(act.id, act.name)}` })) }
      : {}),
  }
}
