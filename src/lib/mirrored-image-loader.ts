import { ARTIST_PHOTO_SMALL_SIZE, FESTIVAL_FLYER_SMALL_WIDTH } from "@/lib/constants";
import { smallArtistPhotoUrl } from "@/lib/artist-photo-url";
import { smallFestivalFlyerUrl } from "@/lib/festival-flyer-url";

/**
 * Loader for our own copies of artist photos and festival flyers (see components/AppImage.tsx). They
 * are already small WebP files cached by Cloudflare, so they are served as they are and Vercel's image
 * optimiser, which has a monthly quota, is skipped. The small file is used when only a small size is
 * asked for.
 */
const OUR_IMAGES = "https://img.goodraves.com/";
const ARTIST_PHOTOS = `${OUR_IMAGES}artists/`;
const FESTIVAL_FLYERS = `${OUR_IMAGES}festivals/`;

/** An address on our own image domain: a copy we made, or a profile photo. */
export function isOurImageUrl(src: string): boolean {
  return src.startsWith(OUR_IMAGES);
}

/** A copy that this loader knows how to size. */
export function isMirroredImageUrl(src: string): boolean {
  return src.startsWith(ARTIST_PHOTOS) || src.startsWith(FESTIVAL_FLYERS);
}

export function mirroredImageLoader({ src, width }: { src: string; width: number }): string {
  if (src.startsWith(FESTIVAL_FLYERS)) return width <= FESTIVAL_FLYER_SMALL_WIDTH ? smallFestivalFlyerUrl(src) : src;
  return width <= ARTIST_PHOTO_SMALL_SIZE ? smallArtistPhotoUrl(src) : src;
}
