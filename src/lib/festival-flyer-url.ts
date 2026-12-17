/**
 * Festival flyer copies are stored as two files side by side: `<name>-800.webp` for festival pages
 * and `<name>-400.webp` for cards and lists. The database keeps the address of the big one; the small
 * one follows from the name. Safe to import anywhere, including the browser.
 */
const BIG_SUFFIX = "-800.webp";
const SMALL_SUFFIX = "-400.webp";

/** The 400 px file next to an 800 px one; any other address is returned unchanged. */
export function smallFestivalFlyerUrl(url: string): string {
  return url.endsWith(BIG_SUFFIX) ? url.slice(0, -BIG_SUFFIX.length) + SMALL_SUFFIX : url;
}

export const FESTIVAL_FLYER_BIG_SUFFIX = BIG_SUFFIX;
export const FESTIVAL_FLYER_SMALL_SUFFIX = SMALL_SUFFIX;
