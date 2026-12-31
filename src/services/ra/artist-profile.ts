/**
 * Resident Advisor artist profiles: the curated square photo and the name RA
 * spells the artist with. Lookups return an explicit status so a caller can
 * tell "RA has no such artist" (a verdict worth remembering) from "the request
 * failed" (retry later, remember nothing).
 */

import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { withRetry } from "@/lib/retry";
import { realRaImage } from "./artist-image";
import { RA_ARTIST_BASE_URL, RA_GRAPHQL_URL, RA_USER_AGENT } from "./client";
import { RA_ARTIST_DETAIL_FIELDS, parseRAArtistDetails, type RAArtistDetails } from "./artist-details";

const RETRY_OPTIONS = { retries: 2, baseDelayMs: 300 };

const PROFILE_FIELDS = `id name image country { name urlCode } ${RA_ARTIST_DETAIL_FIELDS}`;

const GET_PROFILE_BY_ID_QUERY = `query GET_ARTIST_PROFILE($id: ID!) { artist(id: $id) { ${PROFILE_FIELDS} } }`;
const GET_PROFILE_BY_SLUG_QUERY = `query GET_ARTIST_PROFILE_BY_SLUG($slug: String!) { artist(slug: $slug) { ${PROFILE_FIELDS} } }`;

export type RAArtistProfile = {
  raArtistId: string;
  name: string | null;
  /** RA's curated square profile photo; null when the artist has none. */
  imageUrl: string | null;
  countryCode: string | null;
  countryName: string | null;
  /** Bio, follower count and related artists. */
  details: RAArtistDetails;
};

/** An artist as RA's search or a lineup lists them. */
export type RAArtistRef = { raArtistId: string; name: string };

const SEARCH_ARTISTS_QUERY = `query SEARCH_ARTISTS($term: String!) {
  search(searchTerm: $term, limit: 10, indices: [ARTIST], includeNonLive: false) { id value }
}`;
const GET_EVENT_ARTISTS_QUERY = `query GET_EVENT_ARTISTS($id: ID!) { event(id: $id) { artists { id name } } }`;

export type RAProfileLookup =
  | { status: "found"; profile: RAArtistProfile }
  | { status: "missing" }
  | { status: "error"; error: unknown };

async function postProfileQuery(query: string, variables: Record<string, string>, referer: string): Promise<any> {
  return withRetry(async () => {
    const res = await fetchWithTimeout(RA_GRAPHQL_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": RA_USER_AGENT, Referer: referer },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error(`RA API returned ${res.status}`);
    return res.json();
  }, RETRY_OPTIONS);
}

function toLookup(json: any): RAProfileLookup {
  const artist = json?.data?.artist;
  if (!artist?.id || !artist.name) return { status: "missing" };
  return {
    status: "found",
    profile: {
      raArtistId: String(artist.id),
      name: artist.name ?? null,
      imageUrl: realRaImage(artist.image),
      countryCode: artist.country?.urlCode ?? null,
      countryName: artist.country?.name ?? null,
      details: parseRAArtistDetails(artist),
    },
  };
}

/** An artist by RA's numeric id, the identity RA's own lineups use. */
export async function lookupRAArtistById(raArtistId: string): Promise<RAProfileLookup> {
  try {
    return toLookup(await postProfileQuery(GET_PROFILE_BY_ID_QUERY, { id: raArtistId }, `${RA_ARTIST_BASE_URL}/${raArtistId}`));
  } catch (error) {
    return { status: "error", error };
  }
}

/** An artist by RA's slug (derived from the name). The caller must check the returned name matches. */
export async function lookupRAArtistBySlug(slug: string): Promise<RAProfileLookup> {
  if (!slug) return { status: "missing" };
  try {
    return toLookup(await postProfileQuery(GET_PROFILE_BY_SLUG_QUERY, { slug }, `${RA_ARTIST_BASE_URL}/${slug}`));
  } catch (error) {
    return { status: "error", error };
  }
}

function toRefs(rows: any[] | null | undefined, nameKey: "name" | "value"): RAArtistRef[] {
  return (rows ?? []).filter((r) => r?.id && r[nameKey]).map((r) => ({ raArtistId: String(r.id), name: r[nameKey] }));
}

/** RA's own search for an artist name, in RA's order (not best match first). Throws when the request fails. */
export async function searchRAArtists(term: string): Promise<RAArtistRef[]> {
  const json = await postProfileQuery(SEARCH_ARTISTS_QUERY, { term }, RA_ARTIST_BASE_URL);
  if (!json?.data?.search) throw new Error("RA search gave no result list");
  return toRefs(json.data.search, "value");
}

/** The artists RA links in an event's lineup, with their exact ids. Throws when the request fails. */
export async function fetchRAEventArtists(raEventId: string): Promise<RAArtistRef[]> {
  const json = await postProfileQuery(GET_EVENT_ARTISTS_QUERY, { id: raEventId }, "https://ra.co/events");
  return toRefs(json?.data?.event?.artists, "name");
}
