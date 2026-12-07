import { sql, type SQL } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import { artists, festivalArtists, festivals } from "@/db/schema";

/** Artists a venue night's display name spells out; the rest are counted ("+6"). */
const BILLED_ARTIST_COUNT = 2;
/** A longer lineup belongs to a festival on the venue's grounds, not to one club night. */
const MAX_VENUE_NIGHT_LINEUP = 20;

// Aliased so the subquery never shadows, or is shadowed by, a festival_artists or
// artists join in the query it is embedded in. In sql`` an alias renders as just its
// name, so the FROM clause below spells out `<table> AS <alias>`.
const billedLink = alias(festivalArtists, "billed_link");
const billedArtist = alias(artists, "billed_artist");

/** Lowercased with everything but letters and digits dropped: "Hafen 49" → "hafen49". */
function squashed(column: AnyPgColumn): SQL {
  return sql`lower(regexp_replace(${column}, '[^[:alnum:]]', '', 'g'))`;
}

/**
 * A single-day listing named after its venue ("Thuishaven" at "Thuishaven terrein"):
 * the club lists every night under its own name, so the name alone doesn't say which
 * night it is. A name with "festival" in it, or a multi-day run, is a festival brand
 * that happens to share its grounds' name (Sziget, Summer Breeze Festivalterrein).
 */
const isVenueNight = sql`(
  ${festivals.venue} IS NOT NULL
  AND (${festivals.endDate} IS NULL OR ${festivals.endDate} = ${festivals.date})
  AND ${festivals.name} !~* '\\mfestival\\M'
  AND ${squashed(festivals.name)} <> ''
  AND strpos(${squashed(festivals.venue)}, ${squashed(festivals.name)}) > 0
)`;

/** Last.fm listeners or Spotify followers, whichever is known: the best guess at who headlines. */
const artistPopularity = sql`GREATEST(COALESCE(${billedArtist.lastfmListeners}, 0), COALESCE(${billedArtist.spotifyFollowers}, 0))`;

const billedCount = sql.raw(String(BILLED_ARTIST_COUNT));

/**
 * "Mall Grab, Milion +6": the best-known artists of the festival's lineup, then how many
 * more play. NULL for an empty lineup or one too long for a club night.
 */
const lineupBilling = sql`(
  SELECT string_agg(ranked.artist_name, ', ' ORDER BY ranked.billing_rank)
           FILTER (WHERE ranked.billing_rank <= ${billedCount})
         || CASE WHEN count(*) > ${billedCount} THEN ' +' || (count(*) - ${billedCount}) ELSE '' END
  FROM (
    SELECT ${billedArtist.name} AS artist_name,
           row_number() OVER (ORDER BY ${artistPopularity} DESC, lower(${billedArtist.name})) AS billing_rank
    FROM ${festivalArtists} AS ${billedLink}
    JOIN ${artists} AS ${billedArtist} ON ${billedArtist.id} = ${billedLink.artistId}
    WHERE ${billedLink.festivalId} = ${festivals.id}
  ) ranked
  HAVING count(*) BETWEEN 1 AND ${sql.raw(String(MAX_VENUE_NIGHT_LINEUP))}
)`;

/**
 * The name to show for a festival: the source's own name, except for a night named after
 * its venue, which gets its lineup added ("Thuishaven: Mall Grab, Milion +6"). Use this in
 * place of `festivals.name` in every query that feeds a page. Matching, dedupe and imports
 * keep reading `festivals.name`, and upsertFestival maps a display name sent back by a
 * client to the stored one (see festival-import.ts).
 */
export const festivalDisplayName = sql<string>`CASE WHEN ${isVenueNight} THEN COALESCE(${festivals.name} || ': ' || ${lineupBilling}, ${festivals.name}) ELSE ${festivals.name} END`;
