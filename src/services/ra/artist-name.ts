import { foldArtistName } from "@/lib/lineup-name";

/**
 * Comparing our artist names with Resident Advisor's. RA has many artists with nearly the
 * same name ("Storm" is STORM, not STØRM; "Âme" is not &ME), so a photo or bio is only
 * taken from an RA artist whose name is the same as ours.
 */

/** Letters that don't split into a plain letter plus an accent, as RA writes them in its slugs. */
const PLAIN_LETTERS: Record<string, string> = {
  ø: "o", æ: "ae", œ: "oe", ł: "l", đ: "d", ð: "d", þ: "th", ß: "ss", ı: "i", ŧ: "t",
};
const SPECIAL_LETTERS = /[øæœłđðþßıŧ]/g;

/** RA tells artists who share a name apart with a number or country: "Lens (2)", "Violet (PT)". */
const RA_NAME_SUFFIX = /\s*\((?:\d+|[a-z]{2,3})\)\s*$/i;

/**
 * RA's slug for a name: lower-case plain letters and digits only ("Charlotte de Witte" ->
 * "charlottedewitte", "Patrice Bäumel" -> "patricebaumel", "AREA ØNE" -> "areaone").
 */
export function raSlugFor(name: string): string {
  return name
    .toLowerCase()
    .replace(SPECIAL_LETTERS, (letter) => PLAIN_LETTERS[letter])
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function isSameRaName(ours: string, theirs: string | null | undefined): boolean {
  return Boolean(theirs) && foldArtistName(ours) === foldArtistName(theirs as string);
}

/** The same name once RA's "(2)" or "(NL)" is left out, on either side. */
export function isSameRaNameWithoutSuffix(ours: string, theirs: string | null | undefined): boolean {
  return Boolean(theirs) && isSameRaName(ours.replace(RA_NAME_SUFFIX, ""), (theirs as string).replace(RA_NAME_SUFFIX, ""));
}

export function withoutRaNameSuffix(name: string): string {
  return name.replace(RA_NAME_SUFFIX, "");
}
