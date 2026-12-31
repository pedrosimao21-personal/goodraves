import { toIsoDate } from "@/lib/dates";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { withRetry } from "@/lib/retry";
import { EMPTY_RA_ARTIST_DETAILS, RA_ARTIST_DETAIL_FIELDS, parseRAArtistDetails, type RAArtistDetails } from "./artist-details";
import { realRaImage } from "./artist-image";
import { raSlugFor } from "./artist-name";
import { MAX_UPCOMING_EVENTS, RA_ARTIST_BASE_URL, RA_GRAPHQL_URL, RA_USER_AGENT, type RAUpcomingEvent } from "./client";

/**
 * Everything the artist page shows from RA, in a single call: RA artist ID, country, photo,
 * upcoming events, bio, followers and related artists.
 */

const RETRY_OPTIONS = { retries: 2, baseDelayMs: 300 };

const ARTIST_FIELDS = `
  id
  name
  image
  ${RA_ARTIST_DETAIL_FIELDS}
  country { name urlCode }
  events(type: LATEST, limit: 10) {
    id
    title
    date
    startTime
    venue { name area { name } }
  }
`;
const GET_ARTIST_BY_SLUG_QUERY = `query GET_ARTIST_BY_SLUG($slug: String!) { artist(slug: $slug) { ${ARTIST_FIELDS} } }`;
const GET_ARTIST_BY_ID_QUERY = `query GET_ARTIST_BY_ID($id: ID!) { artist(id: $id) { ${ARTIST_FIELDS} } }`;

/** Bio, follower count and related artists come along too: see artist-details.ts. */
export type RArtistData = RAArtistDetails & {
  raArtistId: string | null;
  /** The artist's name as RA spells it, to verify the lookup found the same artist. */
  name: string | null;
  /** RA's curated square profile photo, when the artist has one. */
  imageUrl: string | null;
  countryCode: string | null;
  countryName: string | null;
  events: RAUpcomingEvent[];
};

/** What a lookup gives for an artist RA doesn't have: normal for lesser-known artists. */
export const NOT_ON_RA: RArtistData = {
  ...EMPTY_RA_ARTIST_DETAILS,
  raArtistId: null,
  name: null,
  imageUrl: null,
  countryCode: null,
  countryName: null,
  events: [],
};

/**
 * An artist RA doesn't have gives NOT_ON_RA; a failed request THROWS, so a caller never
 * mistakes an outage for "not on RA" and overwrites stored data with nothing.
 */
async function fetchArtist(query: string, variables: Record<string, string>, reference: string): Promise<RArtistData> {
  const json = await withRetry(async () => {
    const res = await fetchWithTimeout(RA_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": RA_USER_AGENT,
        "Referer": `${RA_ARTIST_BASE_URL}/${encodeURIComponent(reference)}`,
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error(`RA API returned ${res.status} for artist ${reference}`);
    return res.json();
  }, RETRY_OPTIONS);

  const artist = json?.data?.artist;
  if (!artist && json?.errors?.length) {
    throw new Error(`RA API error for artist ${reference}: ${json.errors[0]?.message ?? "unknown"}`);
  }
  if (!artist?.name) return NOT_ON_RA;

  return {
    raArtistId: String(artist.id),
    name: artist.name,
    imageUrl: realRaImage(artist.image),
    countryCode: artist.country?.urlCode ?? null,
    countryName: artist.country?.name ?? null,
    events: toUpcomingEvents(artist.events),
    ...parseRAArtistDetails(artist),
  };
}

/** By name, converted to RA's slug. The slug can land on somebody else: check the returned name. */
export async function fetchRArtistByName(artistName: string): Promise<RArtistData> {
  const slug = raSlugFor(artistName);
  return slug ? fetchArtist(GET_ARTIST_BY_SLUG_QUERY, { slug }, slug) : NOT_ON_RA;
}

export async function fetchRArtistById(raArtistId: string): Promise<RArtistData> {
  return fetchArtist(GET_ARTIST_BY_ID_QUERY, { id: raArtistId }, raArtistId);
}

/** RA's events from today on, capped at MAX_UPCOMING_EVENTS. */
function toUpcomingEvents(events: any[] | null | undefined): RAUpcomingEvent[] {
  const todayStr = toIsoDate(new Date());
  return (events ?? [])
    .filter((e: any) => e?.id && e.date && e.date.slice(0, 10) >= todayStr)
    .slice(0, MAX_UPCOMING_EVENTS)
    .map((e: any): RAUpcomingEvent => ({
      id: String(e.id),
      title: e.title ?? "Untitled Event",
      date: e.date.slice(0, 10),
      startTime: e.startTime ?? null,
      venue: e.venue?.name ?? null,
      city: e.venue?.area?.name ?? null,
      raUrl: `https://ra.co/events/${e.id}`,
    }));
}
