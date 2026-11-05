import { ARTIST_PHOTO_SMALL_SIZE } from "@/lib/constants";
import { smallArtistPhotoUrl } from "@/lib/artist-photo-url";

/**
 * Loader for our own artist photo copies (see components/AppImage.tsx). They are already small WebP
 * files cached by Cloudflare, so they are served as they are and Vercel's image optimiser, which has a
 * monthly quota, is skipped. The 128 px file is used when only a small size is asked for.
 */
const ARTIST_PHOTO_PREFIX = "https://img.goodraves.com/artists/";

export function isArtistPhotoUrl(src: string): boolean {
  return src.startsWith(ARTIST_PHOTO_PREFIX);
}

export function artistPhotoLoader({ src, width }: { src: string; width: number }): string {
  return width <= ARTIST_PHOTO_SMALL_SIZE ? smallArtistPhotoUrl(src) : src;
}
