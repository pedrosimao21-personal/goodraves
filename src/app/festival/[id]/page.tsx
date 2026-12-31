import type { Metadata } from 'next'
import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { getFestival, getTimetable, getMergeRedirectTarget, getB2bSetsForFestival } from '@/db/actions/festivals'
// Core (unrated) version, not the "use server" action: this runs in the same
// server-rendered request as getTimetable's unstable_cache call, and the
// action's enforceRateLimit reads headers(), which Next.js disallows
// anywhere in such a request. See festival-playlist-core.ts's file comment.
import { getFestivalPlaylistCore as getFestivalPlaylist } from '@/db/actions/festival-playlist-core'
import JsonLd from '@/components/JsonLd'
import { buildFestivalJsonLd, buildFestivalMetadata, UNLISTED_FESTIVAL_METADATA } from '@/lib/festival-seo'
import { isImportableFestivalId } from '@/lib/festival-source-ref'
import { festivalPath } from '@/lib/public-paths'
import FestivalDetailClient from './FestivalDetailClient'

// Served from Vercel's cache and rebuilt at most once a week (the root layout reads
// nothing from the request, so this applies). Crawlers visit thousands of different
// pages and each rebuild wakes the database, so the window is long. Edits, imports and
// the nightly crons call revalidatePath/revalidateTag for the page they change, so those
// still show straight away; the week only bounds data nothing announces (the playlist).
export const revalidate = 604800

/**
 * No pages are built ahead of time; each one is rendered on its first visit and then cached
 * (the revalidate window above). Without this, a route with a dynamic segment is rendered on
 * every request.
 */
export function generateStaticParams() {
  return []
}

// Read once for both the metadata and the page. A first visit imports the festival, so the title has
// to wait for it: this page is cached, and so would a title made before the import.
const loadFestival = cache(getFestival)
const loadMergeTarget = cache(getMergeRedirectTarget)

interface Props {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const decodedId = decodeURIComponent(id)
  if (decodedId.startsWith('custom-')) return UNLISTED_FESTIVAL_METADATA

  const festival = await loadFestival(decodedId)
  if (festival) return buildFestivalMetadata(festival)
  // The page redirects a merged festival, but only in the browser (it is already streaming by then),
  // so search engines are pointed to the festival that replaced it here.
  const winnerId = await loadMergeTarget(decodedId)
  return winnerId ? { title: 'Festival · Goodraves', alternates: { canonical: festivalPath(winnerId) } } : UNLISTED_FESTIVAL_METADATA
}

type ServerFestival = Awaited<ReturnType<typeof getFestival>>

/**
 * The playlist lookup needs the festival name and lineup (used to confirm a
 * candidate playlist really is this festival's). `undefined` means "not
 * looked up here" (the client then does it); `null` means "looked up, none" —
 * including when Spotify is failing, so the client doesn't immediately retry
 * and spend more of the shared Spotify quota.
 */
async function fetchPlaylistForFestival(festival: ServerFestival) {
  if (!festival) return undefined
  const lineupNames = (festival.lineup ?? []).map((a: { name: string }) => a.name)
  return getFestivalPlaylist(festival.name, lineupNames).catch(() => null)
}

export default async function FestivalDetailPage({ params }: Props) {
  const { id } = await params
  const decodedId = decodeURIComponent(id)

  // Custom ("custom-…") festivals aren't in the festivals table and rely on
  // client-side festivalMeta context, so they're left for the client fetch.
  if (decodedId.startsWith('custom-')) {
    return <FestivalDetailClient initialFestival={null} initialTimetable={null} />
  }

  // Server-fetch the public (non-user-specific) festival data so the initial
  // HTML has real content instead of a loading skeleton (better LCP/SEO). The
  // timetable and playlist were separate client-side round trips that started
  // only after hydration; neither is user-specific, so they belong here. The
  // timetable is independent of the festival read, so it runs in parallel.
  const festivalPromise = loadFestival(decodedId)
  // B2B sets are public too; reading them here means a visit to the cached page
  // doesn't query the database from the browser.
  const [initialFestival, initialTimetable, initialPlaylist, initialB2bSets] = await Promise.all([
    festivalPromise,
    getTimetable(decodedId),
    festivalPromise.then(fetchPlaylistForFestival),
    getB2bSetsForFestival(decodedId),
  ])

  // Not found locally and not auto-importable (parseFestivalSourceRef/
  // tryAutoImport in festival-data.ts already tried) — this id may be a merge
  // loser (see festival-merge.ts) whose data now lives on a winner row.
  // Redirect rather than 404 so old bookmarks/links keep working.
  if (!initialFestival) {
    const winnerId = await loadMergeTarget(decodedId)
    if (winnerId) redirect(`/festival/${winnerId}`)
    // An importable id may only have failed because its source was down, and a 404 would stay
    // cached for a week: the browser tries that one again instead. (Ids no source could have
    // never get here: next.config.ts answers those with a real 404.)
    if (!isImportableFestivalId(decodedId)) notFound()
  }

  const jsonLd = initialFestival ? buildFestivalJsonLd(initialFestival) : null

  return (
    <>
      {jsonLd && <JsonLd data={jsonLd} />}
      <FestivalDetailClient
        initialFestival={initialFestival}
        initialTimetable={initialTimetable}
        initialPlaylist={initialPlaylist}
        initialB2bSets={initialB2bSets}
      />
    </>
  )
}
