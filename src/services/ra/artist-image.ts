import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { RA_USER_AGENT } from "./client";

/** RA's default picture for an artist without a photo. */
const RA_PLACEHOLDER_IMAGE = "/images/user/av/default";
const HTTP_NOT_FOUND = 404;

/** RA's photo address, or null when it is only the default picture. */
export function realRaImage(image: string | null | undefined): string | null {
  return image && !image.includes(RA_PLACEHOLDER_IMAGE) ? image : null;
}

/**
 * False when RA lists a photo that no longer exists on its image server, which would show as
 * a broken image. Any other answer, or none, counts as there: only a 404 is a verdict.
 */
export async function isRaImageThere(imageUrl: string): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(imageUrl, { method: "HEAD", headers: { "User-Agent": RA_USER_AGENT } });
    return res.status !== HTTP_NOT_FOUND;
  } catch {
    return true;
  }
}
