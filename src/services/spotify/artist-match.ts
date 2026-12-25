import { foldArtistName } from "@/lib/lineup-name";

/** An artist's country as RA gives it, e.g. { code: "UK", name: "United Kingdom" }. */
export type ArtistCountry = { code: string | null; name: string | null };

/** "Charlie Sparks (UK)" -> "Charlie Sparks" and "UK". */
const COUNTRY_SUFFIX = /^(.*\S)\s*[([]([^()[\]]+)[)\]]$/;
/** "(ITA)", "(BEL)": a country is also abbreviated to the first letters of its name. */
const COUNTRY_ABBREVIATION_LENGTH = 3;

/**
 * Whether a Spotify name is ours plus the artist's own country. Artists add it when somebody
 * else already has the plain name, so this one is a surer match than an exact one: the techno
 * DJ Charlie Sparks is "Charlie Sparks (UK)"; plain "Charlie Sparks" is another musician.
 */
export function isNameWithCountry(spotifyName: string, name: string, country: ArtistCountry | null): boolean {
  const [, base, suffix] = COUNTRY_SUFFIX.exec(spotifyName.trim()) ?? [];
  if (!base || foldArtistName(base) !== foldArtistName(name)) return false;
  const known = [country?.code, country?.name, country?.name?.slice(0, COUNTRY_ABBREVIATION_LENGTH)];
  return known.some((label) => label && label.toLowerCase() === suffix.trim().toLowerCase());
}

/** Whether a Spotify artist's name is this artist's: the same name, with or without their country. */
export function isSpotifyNameOf(spotifyName: string, name: string, country: ArtistCountry | null): boolean {
  return foldArtistName(spotifyName) === foldArtistName(name) || isNameWithCountry(spotifyName, name, country);
}
