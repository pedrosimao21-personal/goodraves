/**
 * Parse partyflock.nl HTML pages to extract structured event data.
 */

import { type LineupEntry, type TimetableSlot } from "@/services/lineup-types";
import { normalizeCountryName } from "@/utils/location-normalizer";
import { decodeHtmlEntities } from "@/utils/text-normalizer";
import { cleanPFSubtitle, joinPFTitle } from "./title";

const DUTCH_MONTHS: Record<string, string> = {
  januari: "01", februari: "02", maart: "03", april: "04",
  mei: "05", juni: "06", juli: "07", augustus: "08",
  september: "09", oktober: "10", november: "11", december: "12",
};

const DUTCH_MONTH_NAMES = Object.keys(DUTCH_MONTHS).join("|");

/** Parse a Dutch date string like "zaterdag 4 februari 2023 om 22:00" to YYYY-MM-DD. */
function parseDutchDate(dateStr: string): string | null {
  const match = dateStr.match(
    new RegExp(`(\\d{1,2})\\s+(${DUTCH_MONTH_NAMES})\\s+(\\d{4})`, "i")
  );
  if (!match) return null;

  const day = match[1].padStart(2, "0");
  const month = DUTCH_MONTHS[match[2].toLowerCase()];
  const year = match[3];
  if (!month) return null;

  return `${year}-${month}-${day}`;
}

export interface PFSearchResult {
  pfId: string;
  /** Title plus subtitle, as stored for an imported festival (see title.ts). */
  name: string;
  /** The title alone, without the subtitle. */
  title: string;
  date: string | null;
  venue: string | null;
  location: string | null;
  imageUrl: string | null;
}

/** Parse the Partyflock search results page HTML. Filters for event ("feest") results only. */
export function parsePFSearchResults(html: string): PFSearchResult[] {
  const results: PFSearchResult[] = [];
  const resultBlockRegex = /<div class="hlbox res[^"]*">([\s\S]*?)<\/div>\s*<\/div>/g;
  let blockMatch;

  while ((blockMatch = resultBlockRegex.exec(html)) !== null) {
    const block = blockMatch[1];

    const typeMatch = block.match(/<div class="type">([^<]+)<\/div>/);
    if (!typeMatch || typeMatch[1].trim() !== "feest") continue;

    // Partyflock uses /party/DIGITS:slug for individual editions and
    // /event/slug for permanent series pages (e.g. recurring festivals).
    const partyLinkMatch = block.match(/<a href="\/party\/(\d+):[^"]*">([^<]+)<\/a>/);
    const eventLinkMatch = block.match(/<a href="\/event\/([^"]+)">([^<]+)<\/a>/);

    const primaryMatch = partyLinkMatch ?? eventLinkMatch;
    if (!primaryMatch) continue;

    const pfId = partyLinkMatch ? partyLinkMatch[1] : `event-${eventLinkMatch![1]}`;
    const title = decodeHtmlEntities(primaryMatch[2].trim());
    // `<span class="bold"><a …>Title</a></span><small> &middot; Subtitle</small>`
    const subtitleMatch = block.match(/<\/a><\/span><small>([^<]+)<\/small>/);
    const name = joinPFTitle(title, cleanPFSubtitle(subtitleMatch?.[1]));

    const dateMatch = block.match(/<div class="small"><div>([^<]+)<\/div>/);
    const date = dateMatch ? parseDutchDate(dateMatch[1]) : null;

    const venueMatch = block.match(/<a href="\/location\/[^"]*">([^<]+)<\/a>/);
    const venue = venueMatch ? decodeHtmlEntities(venueMatch[1].trim()) : null;

    const cityMatch = block.match(/<a href="\/city\/[^"]*">([^<]+)<\/a>/);
    const location = cityMatch ? decodeHtmlEntities(cityMatch[1].trim()) : null;

    const imageMatch = block.match(/data-lazy-style="background-image:\s*url\('([^']+)'\)"/);
    const imageUrl = imageMatch ? `https://partyflock.nl${imageMatch[1]}` : null;

    results.push({ pfId, name, title, date, venue, location, imageUrl });
  }

  return results;
}

export interface ParsedPFEvent {
  name: string | null;
  date: string | null;
  endDate: string | null;
  venue: string | null;
  location: string | null;
  /** Already normalized to English (Partyflock is the Dutch source). */
  country: string | null;
  imageUrl: string | null;
  lineup: LineupEntry[];
  timetable: TimetableSlot[];
  latitude: number | null;
  longitude: number | null;
  interestedCount: number | null;
  visitorsCount: number | null;
  genres: string[];
}

/**
 * Parse the Partyflock lineup table into groups of artist names per timeslot.
 *
 * Each timeslot starts with a `<div>` containing `class="light times"`.
 * B2B partners appear in subsequent `<div>` elements that either have
 * `class="invisible times"` or contain no time span at all — just the performer.
 *
 * Stage headers (`<th>`) break the grouping so artists from different stages
 * (including stages without timetables) are not merged into b2b sets.
 */
function parsePFTimeslotGroups(tableHtml: string): string[][] {
  const groups: string[][] = [];
  // Match both <th> (stage headers) and <div> (artist slots) sequentially
  const tokenRegex = /<th>[\s\S]*?<\/th>|<div>([\s\S]*?)<\/div>/g;
  let tokenMatch;
  let currentGroup: string[] = [];
  let isNoTimetableStage = false;

  while ((tokenMatch = tokenRegex.exec(tableHtml)) !== null) {
    const fullMatch = tokenMatch[0];

    // Stage header resets the current group
    if (fullMatch.startsWith("<th>")) {
      if (currentGroup.length > 0) {
        groups.push(currentGroup);
        currentGroup = [];
      }
      isNoTimetableStage = false;
      continue;
    }

    const divContent = tokenMatch[1];
    if (!divContent) continue;

    const nameMatch = divContent.match(/<span itemprop="name">([^<]+)<\/span>/);
    if (!nameMatch) continue;

    const artistName = decodeHtmlEntities(nameMatch[1].trim());
    const hasTimeslot = divContent.includes('class="light times"');

    // First artist in a stage without a timeslot means the entire stage
    // has no timetable — every artist is a separate solo act.
    if (currentGroup.length === 0 && !hasTimeslot) {
      isNoTimetableStage = true;
    }

    const startsNewGroup = hasTimeslot || isNoTimetableStage;

    if (startsNewGroup) {
      if (currentGroup.length > 0) {
        groups.push(currentGroup);
      }
      currentGroup = [artistName];
    } else {
      // No time span in a timetabled stage — b2b continuation
      currentGroup.push(artistName);
    }
  }

  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  return groups;
}

/**
 * Parse stage name from a `<th>` element in the PF lineup table.
 * Stage headers look like: <th><span class="r">1</span><span class="name">Mainstage</span></th>
 */
function parseStageName(thContent: string): { name: string; order: number } {
  const orderMatch = thContent.match(/<span class="r">(\d+)<\/span>/);
  const nameMatch = thContent.match(/<span class="name">([^<]+)<\/span>/);
  const order = orderMatch ? parseInt(orderMatch[1], 10) : 0;
  const name = nameMatch ? decodeHtmlEntities(nameMatch[1].trim()) : "Stage";
  return { name, order };
}

/**
 * Parse a PF timeslot time range string like "za 13:00 - 15:00:" into start/end times.
 * The day prefix ("za ", "zo ", etc.) is stripped.
 */
function parseTimeRange(timesContent: string): { startTime: string; endTime: string } | null {
  const match = timesContent.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
  if (!match) return null;
  return { startTime: match[1], endTime: match[2] };
}

/**
 * Parse the full PF lineup table into a flat list of timetable slots.
 *
 * Each row in the table is either:
 *  - A stage header `<th>` with the stage name and order
 *  - An artist `<div>` with a time range (starts a new slot) or without one (B2B partner)
 *
 * B2B partners share the same stage/startTime/endTime as the preceding artist.
 * Each artist (including B2B partners) gets its own TimetableSlot row at the same slotOrder.
 * Stages or artists without time data are skipped.
 */
function parsePFTimetable(tableHtml: string): TimetableSlot[] {
  const slots: TimetableSlot[] = [];
  const tokenRegex = /<th>([\s\S]*?)<\/th>|<div>([\s\S]*?)<\/div>/g;
  let tokenMatch;

  let currentStage = { name: "Stage", order: 0 };
  let currentTimeRange: { startTime: string; endTime: string } | null = null;
  let currentSlotOrder = 0;

  while ((tokenMatch = tokenRegex.exec(tableHtml)) !== null) {
    const thContent = tokenMatch[1];
    const divContent = tokenMatch[2];

    if (thContent !== undefined) {
      currentStage = parseStageName(thContent);
      currentTimeRange = null;
      currentSlotOrder = 0;
      continue;
    }

    if (!divContent) continue;

    const nameMatch = divContent.match(/<span itemprop="name">([^<]+)<\/span>/);
    if (!nameMatch) continue;

    const artistName = decodeHtmlEntities(nameMatch[1].trim());
    const hasVisibleTime = divContent.includes('class="light times"');
    const hasInvisibleTime = divContent.includes('class="invisible times"');

    if (hasVisibleTime) {
      const timeRange = parseTimeRange(divContent);
      if (!timeRange) continue;

      currentTimeRange = timeRange;
      currentSlotOrder += 1;
    } else if (!hasInvisibleTime && currentTimeRange === null) {
      // Stage with no timetable at all — skip
      continue;
    }

    if (!currentTimeRange) continue;

    slots.push({
      artistName,
      stageName: currentStage.name,
      startTime: currentTimeRange.startTime,
      endTime: currentTimeRange.endTime,
      stageOrder: currentStage.order,
      slotOrder: currentSlotOrder,
    });
  }

  return slots;
}

/** Parse a partyflock.nl event detail page to extract structured data. */
/**
 * Extract an attendance count from the party page. The count number sits in an
 * `<a>` whose href fragment is `#visitors` (bezoekers) or `#maybevisitors`
 * (geïnteresseerd); the same fragment also links a Dutch label, so we match the
 * numeric variant only. Thousands separators (dots/commas/spaces) are stripped
 * before parsing. Returns null when the count is absent so callers can preserve a
 * previously stored value instead of overwriting it with 0.
 */
function parsePFCount(html: string, fragment: string): number | null {
  const match = html.match(
    new RegExp(`href="/party/\\d+/visitors#${fragment}">([\\d.,\\s\\u00a0]+)</a>`)
  );
  if (!match) return null;
  const digits = match[1].replace(/[^\d]/g, "");
  if (!digits) return null;
  const value = parseInt(digits, 10);
  return isNaN(value) ? null : value;
}

/**
 * Extract the concise genre summary Partyflock shows on a party page. It appears
 * in one `<div class="block">` in one of two forms, both linking each genre to
 * `/agenda/genre/<name>`:
 *   - `schatting: <a>techno</a>, <a>house</a>` — an estimate (no announced lineup)
 *   - `<a>techno</a> ×6, <a>house</a> ×3`       — aggregated from the lineup
 * We scope to the first block that carries such links so we capture the summary
 * without pulling in unrelated genre links. Names are lowercased/trimmed and
 * de-duplicated. Returns [] when absent.
 */
function parsePFGenres(html: string): string[] {
  const blockRegex = /<div class="block">([\s\S]*?)<\/div>\s*<\/div>/g;
  let region: string | null = null;
  let block;
  while ((block = blockRegex.exec(html)) !== null) {
    if (block[1].includes("/agenda/genre/")) {
      region = block[1];
      break;
    }
  }
  if (!region) return [];

  const anchorRegex = /href="\/agenda\/genre\/[^"]*">([^<]+)<\/a>/g;
  const genres: string[] = [];
  const seen = new Set<string>();
  let match;
  while ((match = anchorRegex.exec(region)) !== null) {
    const name = decodeHtmlEntities(match[1].trim()).toLowerCase();
    if (name && !seen.has(name)) {
      seen.add(name);
      genres.push(name);
    }
  }
  return genres;
}

export function parsePFEventPage(html: string): ParsedPFEvent {
  const h1Match = html.match(/<h1[^>]*itemprop="name"[^>]*>(?:<a[^>]*>)?([^<]+)/);
  // The subtitle follows the <h1>: `</h1> &middot; <span class="subtitle">…</span>`.
  const subtitleMatch = html.match(/<\/h1>[^<]*<span class="subtitle">([^<]+)<\/span>/);
  const name = h1Match
    ? joinPFTitle(decodeHtmlEntities(h1Match[1].trim()), cleanPFSubtitle(subtitleMatch?.[1]))
    : null;

  const startDateMatch = html.match(/<time[^>]*itemprop="startDate"[^>]*datetime="([^"]+)"/);
  let date: string | null = null;
  if (startDateMatch) {
    const parsed = new Date(startDateMatch[1]);
    if (!isNaN(parsed.getTime())) {
      date = parsed.toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
    }
  }

  const endDate: string | null = null;

  const venueMatch = html.match(
    /<span[^>]*itemprop="location"[^>]*>[\s\S]*?<span itemprop="name">([^<]+)<\/span>/
  );
  const venue = venueMatch ? decodeHtmlEntities(venueMatch[1].trim()) : null;

  const cityMatch = html.match(/<span itemprop="addressLocality">[\s\S]*?<a[^>]*>([^<]+)<\/a>/);
  const countryMatch = html.match(/<span itemprop="addressCountry">[\s\S]*?<a[^>]*>([^<]+)<\/a>/);
  const city = cityMatch ? decodeHtmlEntities(cityMatch[1].trim()) : null;
  const rawCountry = countryMatch ? decodeHtmlEntities(countryMatch[1].trim()) : null;
  const country = rawCountry ? normalizeCountryName(rawCountry) : null;

  let location: string | null = null;
  if (city && country) {
    location = `${city}, ${country}`;
  } else if (city) {
    location = city;
  }

  const ogImageMatch = html.match(
    /<meta\s+(?:property="og:image"\s+content="([^"]+)"|content="([^"]+)"\s+property="og:image")/
  );
  const imageUrl = ogImageMatch ? (ogImageMatch[1] ?? ogImageMatch[2]) : null;

  const latMatch = html.match(/<meta itemprop="latitude"\s+content="([^"]+)"/);
  const lngMatch = html.match(/<meta itemprop="longitude"\s+content="([^"]+)"/);
  const latitude = latMatch ? parseFloat(latMatch[1]) || null : null;
  const longitude = lngMatch ? parseFloat(lngMatch[1]) || null : null;

  const visitorsCount = parsePFCount(html, "visitors");
  const interestedCount = parsePFCount(html, "maybevisitors");

  const genres = parsePFGenres(html);

  const lineup: LineupEntry[] = [];
  const seenEntries = new Set<string>();
  let timetable: TimetableSlot[] = [];
  const lineupSection = html.match(/<table class="lineup[^"]*">([\s\S]*?)<\/table>/);

  if (lineupSection) {
    const timeslotGroups = parsePFTimeslotGroups(lineupSection[1]);
    for (const group of timeslotGroups) {
      if (group.length === 0) continue;

      const dedupeKey = group.join(" | ");
      if (seenEntries.has(dedupeKey)) continue;
      seenEntries.add(dedupeKey);

      // A timeslot can list the same artist twice; that is one solo act, not a B2B.
      const members = [...new Set(group)];
      if (members.length === 1) {
        lineup.push({ type: "solo", name: members[0] });
      } else {
        const originalName = members.join(" & ");
        lineup.push({ type: "b2b", originalName, members });
      }
    }

    timetable = parsePFTimetable(lineupSection[1]);
  }

  return {
    name,
    date,
    endDate,
    venue,
    location,
    country,
    imageUrl,
    lineup,
    timetable,
    latitude,
    longitude,
    interestedCount,
    visitorsCount,
    genres,
  };
}
