"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "./festival-helpers";
import {
  removeArtistPhotoCore,
  resetArtistPhotoCore,
  setArtistPhotoFromLinkCore,
} from "./artist-photo-admin-core";

const MAX_LINK_LENGTH = 500;

/** Artist pages are cached for a day: show an admin's photo fix on every artist page straight away. */
function refreshArtistPages(): void {
  revalidatePath("/artist/[id]/[name]", "page");
}

/** Admin: set (and lock) an artist's photo from a Spotify artist, RA DJ page or allowed image link. */
export async function setArtistPhotoFromLink(artistId: string, link: string): Promise<{ imageUrl: string }> {
  await requireAdmin();
  if (typeof link !== "string" || link.length > MAX_LINK_LENGTH) throw new Error("That link is too long.");
  const imageUrl = await setArtistPhotoFromLinkCore(artistId, link);
  refreshArtistPages();
  return { imageUrl };
}

/** Admin: remove an artist's photo and keep it removed. */
export async function removeArtistPhoto(artistId: string): Promise<void> {
  await requireAdmin();
  await removeArtistPhotoCore(artistId);
  refreshArtistPages();
}

/** Admin: put an artist's photo back under automatic matching. */
export async function resetArtistPhoto(artistId: string): Promise<void> {
  await requireAdmin();
  await resetArtistPhotoCore(artistId);
  refreshArtistPages();
}
