"use server";

import { getOptionalUserId } from "./festival-helpers";
import { fetchAcceptedFriendIds } from "./friend-ids";
import { fetchFriendsFollowingByArtist } from "./follow-friend-lookups";
import { fetchPublicArtistFollowContext, type ArtistFollowContext } from "./artist-follow-context-core";
import { isUuid } from "@/lib/uuid";

export type { ArtistFollowContext, ArtistUpcomingFestival } from "./artist-follow-context-core";

const EMPTY_CONTEXT: ArtistFollowContext = { followerCount: 0, friendsFollowing: [], upcomingFestivals: [] };

async function fetchFriendsFollowing(userId: string | null, artistId: string): Promise<string[]> {
  if (!userId) return [];
  const friendIds = await fetchAcceptedFriendIds(userId);
  const byArtist = await fetchFriendsFollowingByArtist(friendIds, [artistId]);
  return byArtist.get(artistId) ?? [];
}

/**
 * Follow-related data for the artist page: upcoming festivals on Goodraves
 * (public), follower count (public, a number only), and which of your friends
 * follow this artist (only when logged in; follows are visible to friends,
 * never as a public list). Logged-out visitors get the public part from the
 * server-built page instead (see getArtistPageData).
 */
export async function getArtistFollowContext(artistId: string): Promise<ArtistFollowContext> {
  if (!isUuid(artistId)) return EMPTY_CONTEXT;
  const userId = await getOptionalUserId();

  const [publicContext, friendsFollowing] = await Promise.all([
    fetchPublicArtistFollowContext(artistId),
    fetchFriendsFollowing(userId, artistId),
  ]);
  return { ...publicContext, friendsFollowing };
}
