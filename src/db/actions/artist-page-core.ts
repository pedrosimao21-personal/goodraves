import { unstable_cache } from "next/cache";
import { getArtistDataSnapshot, type ArtistData } from "./artists";
import { fetchPublicArtistFollowContext, type ArtistFollowContext } from "./artist-follow-context-core";
import {
  ALL_ARTIST_PAGES_CACHE_TAG,
  ARTIST_PAGE_CACHE_SECONDS,
  ARTIST_PAGE_CACHE_VERSION,
  artistPageCacheTag,
} from "@/lib/artist-page-cache";
import { isUuid } from "@/lib/uuid";

export type ArtistPageData = {
  artist: ArtistData | null;
  /** Public follow data (friendsFollowing empty); null when the artist isn't in the database. */
  followContext: ArtistFollowContext | null;
};

const NOT_FOUND: ArtistPageData = { artist: null, followContext: null };

async function fetchArtistPageData(artistId: string): Promise<ArtistPageData> {
  const artist = await getArtistDataSnapshot(artistId);
  if (!artist) return NOT_FOUND;
  return { artist, followContext: await fetchPublicArtistFollowContext(artist.id) };
}

/**
 * Everything the artist page shows that is the same for every visitor, so a visit to
 * the cached page needs no database call from the browser. Tagged so a refresh of this
 * artist's data (getArtistData) or an admin photo fix rebuilds the page straight away.
 * A URL id that isn't a UUID is left for the page to resolve by name in the browser.
 */
export async function getArtistPageData(artistId: string): Promise<ArtistPageData> {
  if (!isUuid(artistId)) return NOT_FOUND;
  return unstable_cache(
    fetchArtistPageData,
    ["artist-page", ARTIST_PAGE_CACHE_VERSION],
    { revalidate: ARTIST_PAGE_CACHE_SECONDS, tags: [artistPageCacheTag(artistId), ALL_ARTIST_PAGES_CACHE_TAG] }
  )(artistId);
}
