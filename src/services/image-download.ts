import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { ARTIST_PHOTO_FETCH_TIMEOUT_MS, ARTIST_PHOTO_MAX_SOURCE_BYTES } from "@/lib/constants";

/**
 * Downloads an image we are about to copy into our own bucket (artist photos, festival flyers).
 * Returns the bytes, "gone" when the file is not there any more (404/410, not an image, or absurdly
 * large), or a message for any other failure, which is worth trying again later.
 */
const USER_AGENT = "Mozilla/5.0 (compatible; Goodraves image mirror)";

export async function downloadImage(url: string): Promise<Buffer | "gone" | string> {
  const res = await fetchWithTimeout(url, { headers: { "User-Agent": USER_AGENT } }, ARTIST_PHOTO_FETCH_TIMEOUT_MS);
  if (res.status === 404 || res.status === 410) return "gone";
  if (!res.ok) return `${url} answered ${res.status}`;
  if (!(res.headers.get("content-type") ?? "").startsWith("image/")) return "gone";
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.length > ARTIST_PHOTO_MAX_SOURCE_BYTES ? "gone" : bytes;
}
