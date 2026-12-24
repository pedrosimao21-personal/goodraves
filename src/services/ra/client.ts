/**
 * Resident Advisor GraphQL API client.
 * Handles all HTTP communication with ra.co/graphql.
 *
 * NOTE: plain server-only transport module — deliberately NOT `"use server"`
 * (that would expose every function as a public Server Action). Call only from
 * `src/db/actions/*`.
 */

import { toIsoDate } from "@/lib/dates";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { withRetry } from "@/lib/retry";
import { EMPTY_RA_ARTIST_DETAILS, RA_ARTIST_DETAIL_FIELDS, parseRAArtistDetails, type RAArtistDetails } from "./artist-details";

const RETRY_OPTIONS = { retries: 2, baseDelayMs: 300 };
export const RA_GRAPHQL_URL = "https://ra.co/graphql";
export const RA_USER_AGENT = "Mozilla/5.0";
const RA_EVENTS_BASE_URL = "https://ra.co/events";
export const RA_ARTIST_BASE_URL = "https://ra.co/dj";
const MAX_UPCOMING_EVENTS = 10;

const SEARCH_EVENTS_QUERY = `
  query SEARCH_EVENTS($title: MatchFilterInputDtoInput) {
    facetedSearch(types: [EVENT], filters: { title: $title }) {
      totalResults
      results {
        data {
          ... on Event {
            id
            title
            startTime
            endTime
            interestedCount
            attending
            venue {
              name
              area {
                name
                country {
                  name
                }
              }
            }
            images {
              filename
            }
            artists {
              name
            }
            lineup
          }
        }
      }
    }
  }
`;

const GET_EVENT_QUERY = `
  query GET_EVENT($id: ID!) {
    event(id: $id) {
      id
      title
      startTime
      endTime
      interestedCount
      attending
      venue {
        name
        area {
          name
          country {
            name
          }
        }
      }
      images {
        filename
      }
      artists {
        name
      }
      lineup
    }
  }
`;

export type RAEventRaw = {
  id: string;
  title: string | null;
  startTime: string | null;
  endTime: string | null;
  interestedCount: number | null;
  attending: number | null;
  venue: {
    name: string | null;
    area: {
      name: string | null;
      country: { name: string | null } | null;
    } | null;
  } | null;
  images: Array<{ filename: string }> | null;
  artists: Array<{ name: string }> | null;
  lineup: string | null;
};

/** Search RA events by title query. Returns raw GraphQL results. */
export async function searchRAEventsRaw(query: string): Promise<RAEventRaw[]> {
  try {
    return await withRetry(async () => {
      const res = await fetchWithTimeout(RA_GRAPHQL_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": RA_USER_AGENT,
          "Referer": RA_EVENTS_BASE_URL,
        },
        body: JSON.stringify({
          query: SEARCH_EVENTS_QUERY,
          variables: { title: { value: query } },
        }),
      });

      if (!res.ok) throw new Error(`RA search returned ${res.status}`);
      const json = await res.json();
      const results = json?.data?.facetedSearch?.results ?? [];

      return results
        .map((r: any) => r?.data)
        .filter((e: any) => e?.id) as RAEventRaw[];
    }, RETRY_OPTIONS);
  } catch {
    return [];
  }
}

/** Fetch a single RA event by numeric ID. Returns raw event data or null. */
export async function fetchRAEventRaw(id: string): Promise<RAEventRaw | null> {
  try {
    return await withRetry(async () => {
      const res = await fetchWithTimeout(RA_GRAPHQL_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": RA_USER_AGENT,
          "Referer": `${RA_EVENTS_BASE_URL}/${id}`,
        },
        body: JSON.stringify({
          query: GET_EVENT_QUERY,
          variables: { id },
        }),
      });

      if (!res.ok) throw new Error(`RA API returned ${res.status} for event ${id}`);

      const json = await res.json();
      const data = json?.data?.event;

      if (!data && json?.errors) {
        console.error(`[ra/client] RA GraphQL errors for event ${id}:`, json.errors);
      }

      return data ?? null;
    }, RETRY_OPTIONS);
  } catch (err) {
    console.error(`[ra/client] Failed to fetch RA event ${id}:`, err);
    return null;
  }
}

const GET_ARTIST_EVENTS_QUERY = `
  query GET_ARTIST_EVENTS($id: ID!) {
    artist(id: $id) {
      urlSafeName
      events(type: LATEST) {
        id
        title
        date
        startTime
        venue {
          name
          area {
            name
          }
        }
      }
    }
  }
`;

export type RAUpcomingEvent = {
  id: string;
  title: string;
  date: string;
  startTime: string | null;
  venue: string | null;
  city: string | null;
  raUrl: string;
};

/**
 * Fetch upcoming events for an RA artist by their numeric RA artist ID.
 * Returns only future events, capped at MAX_UPCOMING_EVENTS.
 */
export async function fetchRArtistEvents(raArtistId: string): Promise<RAUpcomingEvent[]> {
  try {
    const res = await fetchWithTimeout(RA_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": RA_USER_AGENT,
        "Referer": `${RA_ARTIST_BASE_URL}/${raArtistId}`,
      },
      body: JSON.stringify({
        query: GET_ARTIST_EVENTS_QUERY,
        variables: { id: raArtistId },
      }),
    });

    if (!res.ok) {
      console.error(`[ra/client] RA API returned ${res.status} for artist ${raArtistId}`);
      return [];
    }

    const json = await res.json();
    const artistData = json?.data?.artist;
    if (!artistData) return [];

    const todayStr = toIsoDate(new Date());

    return (artistData.events ?? [])
      .filter((e: any) => e?.id && e.date >= todayStr)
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
  } catch (err) {
    console.error(`[ra/client] Failed to fetch events for RA artist ${raArtistId}:`, err);
    return [];
  }
}

// ── Artist Lookup by Name (Slug) ───────────────────────────────────────────

const GET_ARTIST_BY_SLUG_QUERY = `
  query GET_ARTIST_BY_SLUG($slug: String!) {
    artist(slug: $slug) {
      id
      name
      image
      ${RA_ARTIST_DETAIL_FIELDS}
      country {
        name
        urlCode
      }
      events(type: LATEST, limit: 10) {
        id
        title
        date
        startTime
        venue {
          name
          area {
            name
          }
        }
      }
    }
  }
`;

/** Bio, follower count and related artists come along too: see artist-details.ts. */
export type RArtistData = RAArtistDetails & {
  raArtistId: string | null;
  /** The artist's name as RA spells it, to verify the slug lookup found the same artist. */
  name: string | null;
  /** RA's curated square profile photo, when the artist has one. */
  imageUrl: string | null;
  countryCode: string | null;
  countryName: string | null;
  events: RAUpcomingEvent[];
};

/**
 * RA's slug for a name: lower-case letters and digits only, accents folded
 * ("Charlotte de Witte" -> "charlottedewitte", "Patrice Bäumel" -> "patricebaumel").
 */
export function raSlugFor(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Fetch artist data from RA by name (converted to slug): RA artist ID, country, photo,
 * upcoming events, bio, followers and related artists, in a single call.
 * An artist RA doesn't have gives an empty result; a failed request THROWS, so a caller
 * never mistakes an outage for "not on RA" and overwrites stored data with nothing.
 */
export async function fetchRArtistByName(artistName: string): Promise<RArtistData> {
  const slug = raSlugFor(artistName);
  const json = await withRetry(async () => {
    const res = await fetchWithTimeout(RA_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": RA_USER_AGENT,
        "Referer": `${RA_ARTIST_BASE_URL}/${slug}`,
      },
      body: JSON.stringify({
        query: GET_ARTIST_BY_SLUG_QUERY,
        variables: { slug },
      }),
    });
    if (!res.ok) throw new Error(`RA API returned ${res.status} for artist slug ${slug}`);
    return res.json();
  }, RETRY_OPTIONS);

  const artistData = json?.data?.artist;
  if (!artistData && json?.errors?.length) {
    throw new Error(`RA API error for artist slug ${slug}: ${json.errors[0]?.message ?? "unknown"}`);
  }
  // Not on RA ({ artist: null }) - normal for lesser-known artists.
  if (!artistData) return { ...EMPTY_RA_ARTIST_DETAILS, raArtistId: null, name: null, imageUrl: null, countryCode: null, countryName: null, events: [] };

  return {
    raArtistId: String(artistData.id),
    name: artistData.name ?? null,
    imageUrl: artistData.image ?? null,
    countryCode: artistData.country?.urlCode ?? null,
    countryName: artistData.country?.name ?? null,
    events: toUpcomingEvents(artistData.events),
    ...parseRAArtistDetails(artistData),
  };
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
