/**
 * Spotify serves each release cover in three fixed sizes: the same address, with a different
 * prefix on the image id. Loading the right one straight from Spotify saves Vercel's image
 * quota, and once that is used up, it saves visitors the full 640 px file.
 */
const COVER_ADDRESS = /^https:\/\/i\.scdn\.co\/image\/ab67616d0000(?:b273|1e02|4851)([0-9a-f]{24})$/

/**
 * The size used up to each requested width. 300 px also covers a 400 px request: that is a
 * cover shown at about 160 px on a sharp (2x) screen, where 640 px weighs 3-4 times as much
 * for no visible gain.
 */
const COVER_SIZES = [
  { prefix: 'ab67616d00004851', maxWidth: 64 },
  { prefix: 'ab67616d00001e02', maxWidth: 400 },
]
const FULL_SIZE_PREFIX = 'ab67616d0000b273'

export function isSpotifyCoverUrl(url: string): boolean {
  return COVER_ADDRESS.test(url)
}

/** `next/image` loader: Spotify's own version of the cover that suits the requested width. */
export function spotifyCoverLoader({ src, width }: { src: string; width: number }): string {
  const prefix = COVER_SIZES.find((size) => width <= size.maxWidth)?.prefix ?? FULL_SIZE_PREFIX
  return src.replace(COVER_ADDRESS, `https://i.scdn.co/image/${prefix}$1`)
}
