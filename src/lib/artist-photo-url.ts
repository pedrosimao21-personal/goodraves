/**
 * Artist photo copies are stored as two files side by side: `<name>-512.webp` for cards and
 * `<name>-128.webp` for small avatars. The database keeps the address of the big one; the small one
 * follows from the name. Safe to import anywhere, including the browser.
 */
const BIG_SUFFIX = "-512.webp";
const SMALL_SUFFIX = "-128.webp";

/** The 128 px file next to a 512 px one; any other address is returned unchanged. */
export function smallArtistPhotoUrl(url: string): string {
  return url.endsWith(BIG_SUFFIX) ? url.slice(0, -BIG_SUFFIX.length) + SMALL_SUFFIX : url;
}

export const ARTIST_PHOTO_BIG_SUFFIX = BIG_SUFFIX;
export const ARTIST_PHOTO_SMALL_SUFFIX = SMALL_SUFFIX;
