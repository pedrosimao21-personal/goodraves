import type { InitialUserData } from '@/db/actions/user-data-query'
import { isFestivalPast } from '@/lib/festival-date'

export interface FestivalMeta {
  name: string
  date: string
  endDate?: string
  startTime?: string
  endTime?: string
  venue?: string | { name: string; city?: string }
  location?: string
  latitude?: number
  longitude?: number
  source?: string
  sourceId?: string
  imageUrl?: string | null
  lineup?: string[]
  genres?: string[]
  [key: string]: any
}

/** One festival where the user saw an artist, with their rating of that set (0 = not rated). */
export interface ArtistSetEntry {
  festivalId: string
  name: string
  date: string | null
  rating: number
}

export interface B2bSetData {
  id: string
  festivalId: string
  originalArtistName: string
  members: { artistId: string; artistName: string; position: number }[]
}

export interface UserDataState {
  attendedFestivals: string[]
  upcomingFestivals: string[]
  festivalMeta: Record<string, FestivalMeta>
  seenArtists: Record<string, string[]>
  wantToSee: Record<string, string[]>
  artistMeta: Record<string, any>
  artistRatings: Record<string, number>
  performanceRatings: Record<string, number>
  festivalRatings: Record<string, number>
  artistNotes: Record<string, string>
  festivalNotes: Record<string, string>
  festivalPublicComments: Record<string, string>
  raEvents: Record<string, any>
  b2bSets: Record<string, B2bSetData[]>
  /** The user's rating of each B2B set, by set id: a set is rated on its own, apart from its members. */
  b2bSetRatings: Record<string, number>
}

export interface UserDataContextType {
  // State
  attendedFestivals: string[]
  upcomingFestivals: string[]
  festivalMeta: Record<string, FestivalMeta>
  seenArtists: Record<string, string[]>
  wantToSee: Record<string, string[]>
  artistMeta: Record<string, any>
  artistRatings: Record<string, number>
  performanceRatings: Record<string, number>
  festivalRatings: Record<string, number>
  artistNotes: Record<string, string>
  festivalNotes: Record<string, string>
  festivalPublicComments: Record<string, string>
  raEvents: Record<string, any>
  b2bSets: Record<string, B2bSetData[]>
  loaded: boolean
  isAdmin: boolean
  // Mutations
  /**
   * Returns the festival id the attendance was actually recorded against.
   * Usually `eventId`, but upsertFestival redirects to an existing row with
   * the same name+date rather than creating a duplicate — callers rendering a
   * specific festival must follow that id or they'll keep reading the old one
   * and show the festival as un-attended. Returns null when not signed in.
   */
  toggleFestival: (eventId: string, meta?: any) => Promise<string | null>
  toggleSawArtist: (eventId: string, artistId: string, artistMeta?: any) => Promise<void>
  toggleWantToSee: (eventId: string, artistId: string, artistMeta?: any) => Promise<void>
  setRating: (artistId: string, rating: number) => Promise<void>
  setPerformanceRating: (eventId: string, artistId: string, rating: number) => Promise<void>
  setFestivalRating: (eventId: string, rating: number) => Promise<void>
  setNotes: (artistId: string, notes: string) => Promise<void>
  setFestivalNotes: (eventId: string, notes: string) => Promise<void>
  setFestivalPublicComment: (eventId: string, comment: string) => Promise<void>
  splitB2bArtist: (festivalId: string, artistId: string, memberNames: string[]) => Promise<void>
  createB2bSet: (festivalId: string, memberArtistIds: string[]) => Promise<void>
  unsplitB2bSet: (b2bSetId: string, festivalId: string) => Promise<void>
  renameArtist: (festivalId: string, artistId: string, newName: string) => Promise<void>
  rateB2bSet: (b2bSetId: string, rating: number) => Promise<void>
  loadB2bSets: (festivalId: string, preloaded?: B2bSetData[]) => Promise<void>
  // Reads
  isAttended: (eventId: string) => boolean
  isUpcoming: (eventId: string) => boolean
  didSeeArtist: (eventId: string, artistId: string) => boolean
  didWantToSee: (eventId: string, artistId: string) => boolean
  getSeenCount: (eventId: string) => number
  getRating: (artistId: string) => number
  getPerformanceRating: (eventId: string, artistId: string) => number
  getB2bSetRating: (b2bSetId: string) => number
  getFestivalRating: (eventId: string) => number
  getNotes: (artistId: string) => string
  getFestivalNotes: (eventId: string) => string
  getFestivalPublicComment: (eventId: string) => string
  getFestivalMeta: (eventId: string) => FestivalMeta | null
  getArtistMeta: (artistId: string) => any
  getArtistSeenCounts: () => Record<string, { count: number; events: string[] }>
  getAverageArtistRating: (artistId: string) => number
  getArtistHistory: (artistId: string) => ArtistSetEntry[]
  getB2bSets: (festivalId: string) => B2bSetData[]
  // Actions
  exportData: () => void
  importData: (data: any) => void
  addCustomFestival: (meta: any, lineup?: any[]) => Promise<string>
  clearFestivals: (type: string) => Promise<void>
  updateFestivalMeta: (id: string, meta: any) => void
  batchEnrichArtists: (metadata: Record<string, any>) => void
}

/** Derive the provider-specific sourceId from a prefixed festival ID (e.g. "ra-12345" -> "12345") */
function deriveSourceId(eventId: string): string | null {
  const match = eventId.match(/^(?:ra|ff|pf)-(.+)$/)
  return match ? match[1] : null
}

/** Build the upsert payload used by toggleFestival / addCustomFestival */
export function buildUpsertPayload(eventId: string, meta: any) {
  return {
    id: eventId,
    name: meta.name,
    date: meta.date ?? meta.startDate ?? '',
    endDate: meta.endDate ?? null,
    venue: typeof meta.venue === 'object' ? meta.venue?.name : meta.venue,
    location: meta.location ?? (typeof meta.venue === 'object' ? meta.venue?.city : undefined),
    latitude: meta.latitude ?? null,
    longitude: meta.longitude ?? null,
    imageUrl: meta.imageUrl ?? meta.image ?? null,
    source: meta.source ?? (eventId.startsWith('ra-') ? 'ra' : 'external'),
    sourceId: deriveSourceId(eventId),
    lineup: meta.lineup?.length ? meta.lineup : undefined,
  }
}

/**
 * Moves an optimistically-added festival's local state from a guessed id to
 * the real one the server actually used (see upsertFestival's collision
 * redirect in festival-import.ts). No-op if `oldId` isn't present anywhere.
 */
export function reconcileFestivalId(state: UserDataState, oldId: string, newId: string): UserDataState {
  const meta = state.festivalMeta[oldId]
  if (!meta) return state

  const restMeta = Object.fromEntries(
    Object.entries(state.festivalMeta).filter(([id]) => id !== oldId)
  )
  return {
    ...state,
    attendedFestivals: state.attendedFestivals.map(id => (id === oldId ? newId : id)),
    upcomingFestivals: state.upcomingFestivals.map(id => (id === oldId ? newId : id)),
    festivalMeta: { ...restMeta, [newId]: meta },
  }
}

export const DEFAULT_STATE: UserDataState = {
  attendedFestivals: [],
  upcomingFestivals: [],
  festivalMeta: {},
  seenArtists: {},
  wantToSee: {},
  artistMeta: {},
  artistRatings: {},
  performanceRatings: {},
  festivalRatings: {},
  artistNotes: {},
  festivalNotes: {},
  festivalPublicComments: {},
  raEvents: {},
  b2bSets: {},
  b2bSetRatings: {},
}

/** Transform raw DB data into local state shape */
export function transformDbData(data: NonNullable<InitialUserData>): UserDataState {
  const attended: string[] = []
  const upcoming: string[] = []
  const festivalMeta: Record<string, FestivalMeta> = {}
  const festivalRatings: Record<string, number> = {}
  const seenArtists: Record<string, string[]> = {}
  const wantToSee: Record<string, string[]> = {}
  const performanceRatings: Record<string, number> = {}
  const artistRatings: Record<string, number> = {}
  const artistNotes: Record<string, string> = {}
  const festivalNotes: Record<string, string> = {}
  const festivalPublicComments: Record<string, string> = {}

  for (const f of data.festivals) {
    if (isFestivalPast(f.date, f.endDate)) attended.push(f.festivalId)
    else upcoming.push(f.festivalId)

    festivalMeta[f.festivalId] = {
      name: f.name,
      date: f.date,
      endDate: f.endDate ?? undefined,
      startTime: f.startTime ?? undefined,
      endTime: f.endTime ?? undefined,
      venue: f.venue ? { name: f.venue, city: f.location ?? undefined } : undefined,
      location: f.location ?? undefined,
      latitude: f.latitude ?? undefined,
      longitude: f.longitude ?? undefined,
      imageUrl: f.imageUrl,
      source: f.source ?? undefined,
      genres: f.genres ?? [],
    }

    if (f.rating) festivalRatings[f.festivalId] = f.rating
    if (f.notes) festivalNotes[f.festivalId] = f.notes
    if (f.publicComment) festivalPublicComments[f.festivalId] = f.publicComment
  }

  for (const ar of data.artistRatings) {
    if (!seenArtists[ar.festivalId]) seenArtists[ar.festivalId] = []
    seenArtists[ar.festivalId].push(ar.artistId)
    if (ar.rating) {
      performanceRatings[`${ar.festivalId}::${ar.artistId}`] = ar.rating
    }
  }

  for (const w of data.wantToSee) {
    if (!wantToSee[w.festivalId]) wantToSee[w.festivalId] = []
    wantToSee[w.festivalId].push(w.artistId)
  }

  for (const g of data.globalArtistData) {
    if (g.rating) artistRatings[g.artistId] = g.rating
    if (g.notes) artistNotes[g.artistId] = g.notes
  }

  const artistMeta: Record<string, any> = {}
  for (const a of (data.artistGenres ?? [])) {
    artistMeta[a.id] = {
      name: a.name,
      image: a.image ?? null,
      genres: a.genres ?? [],
    }
  }

  return {
    attendedFestivals: attended,
    upcomingFestivals: upcoming,
    festivalMeta,
    seenArtists,
    wantToSee,
    artistMeta,
    artistRatings,
    performanceRatings,
    festivalRatings,
    artistNotes,
    festivalNotes,
    festivalPublicComments,
    raEvents: {},
    b2bSets: {},
    b2bSetRatings: Object.fromEntries((data.b2bSetRatings ?? []).map((r) => [r.b2bSetId, r.rating])),
  }
}
