/**
 * The descriptive part of a Resident Advisor artist profile: bio, follower count and
 * the artists RA lists as related. Fetched in the same request as the artist's events
 * (see fetchRArtistByName), so it costs no extra call. Replaces Last.fm, whose API
 * needs a paid Pro subscription since December 2026.
 */

const MAX_RELATED_ARTISTS = 6;

/** GraphQL fields to add to an `artist { ... }` selection. */
export const RA_ARTIST_DETAIL_FIELDS = "followerCount biography { blurb content } relatedArtists { id name }";

export type RARelatedArtist = { raArtistId: string; name: string };

export type RAArtistDetails = {
  /** Plain-text bio, paragraphs separated by blank lines; null when RA has none. */
  bio: string | null;
  followers: number | null;
  relatedArtists: RARelatedArtist[];
};

export const EMPTY_RA_ARTIST_DETAILS: RAArtistDetails = { bio: null, followers: null, relatedArtists: [] };

/** RA's bio text with Windows line breaks and any stray HTML tags removed. */
function cleanBioText(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.replace(/\r\n?/g, "\n").replace(/<[^>]+>/g, "").trim();
}

/** RA's short blurb then the full text, as one bio. */
function toBio(biography: { blurb?: unknown; content?: unknown } | null | undefined): string | null {
  const parts = [cleanBioText(biography?.blurb), cleanBioText(biography?.content)].filter(Boolean);
  return parts.length ? parts.join("\n\n") : null;
}

function toRelatedArtists(related: unknown): RARelatedArtist[] {
  if (!Array.isArray(related)) return [];
  return related
    .filter((a) => a?.id && typeof a.name === "string" && a.name.trim())
    .slice(0, MAX_RELATED_ARTISTS)
    .map((a) => ({ raArtistId: String(a.id), name: a.name.trim() }));
}

/** The details from a GraphQL `artist` object that selected RA_ARTIST_DETAIL_FIELDS. */
export function parseRAArtistDetails(artist: any): RAArtistDetails {
  const followers = Number(artist?.followerCount);
  return {
    bio: toBio(artist?.biography),
    followers: Number.isFinite(followers) && followers > 0 ? followers : null,
    relatedArtists: toRelatedArtists(artist?.relatedArtists),
  };
}
