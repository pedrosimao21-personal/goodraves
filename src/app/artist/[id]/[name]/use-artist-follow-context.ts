'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useFollows } from '@/context/FollowsContext'
import { getArtistFollowContext, type ArtistFollowContext } from '@/db/actions/artist-follow-context'

const EMPTY_CONTEXT: ArtistFollowContext = { followerCount: 0, friendsFollowing: [], upcomingFestivals: [] }

/**
 * Follower count, friends following and this artist's upcoming festivals from
 * our own lineups. A logged-out visitor sees `initial`, the public part built
 * into the cached page, so the visit makes no database call. A logged-in one
 * also gets which friends follow the artist, refetched when a follow changes
 * so the count stays in step with the Follow button. Null only while the first
 * load is running.
 */
export function useArtistFollowContext(
  artistId: string | null,
  initial: ArtistFollowContext | null,
): ArtistFollowContext | null {
  const { version } = useFollows()
  const { status } = useSession()
  const [context, setContext] = useState<ArtistFollowContext | null>(null)
  const isSignedIn = status === 'authenticated'
  // Without server data (an artist resolved in the browser), anyone needs the fetch.
  const shouldFetch = Boolean(artistId) && (isSignedIn || !initial)

  useEffect(() => {
    if (!shouldFetch || !artistId) return
    let isCancelled = false
    getArtistFollowContext(artistId)
      .then((next) => { if (!isCancelled) setContext(next) })
      .catch((err) => {
        // The page renders without the follower stat and with RA shows only.
        console.error('[artist] Failed to load follow context:', err)
        if (!isCancelled) setContext(initial ?? EMPTY_CONTEXT)
      })
    return () => { isCancelled = true }
  }, [artistId, version, shouldFetch, initial])

  return shouldFetch ? (context ?? initial) : initial
}
