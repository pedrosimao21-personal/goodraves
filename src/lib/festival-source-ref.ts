export type FestivalSourceRef = { provider: 'ff' | 'ra' | 'pf'; sourceId: string }

/** Partyflock's permanent series addresses (/event/slug); the slug resolves to a numeric party id. */
const PF_SERIES_ID = /^pf-event-([a-z0-9-]+)$/

/** Parse the origin provider and its own event id out of a festival ID. */
export function parseFestivalSourceRef(id: string): FestivalSourceRef | null {
  const ffMatch = id.match(/^ff-([a-z0-9-]+)$/)
  if (ffMatch) return { provider: 'ff', sourceId: ffMatch[1] }

  const raMatch = id.match(/^ra-(\d+)$/)
  if (raMatch) return { provider: 'ra', sourceId: raMatch[1] }

  const pfMatch = id.match(/^pf-(\d+)$/)
  if (pfMatch) return { provider: 'pf', sourceId: pfMatch[1] }

  return null
}

export function parsePfSeriesSlug(id: string): string | null {
  return id.match(PF_SERIES_ID)?.[1] ?? null
}

/** True when an id we don't have yet could still be imported from its source on a visit. */
export function isImportableFestivalId(id: string): boolean {
  return parseFestivalSourceRef(id) !== null || parsePfSeriesSlug(id) !== null
}
