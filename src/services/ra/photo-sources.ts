/**
 * Resident Advisor keeps each DJ photo in several sizes under static.ra.co/images/profiles/:
 * `square/` (a 1,440 px square), `lg/` (a wide banner up to 2,560 px) and the plain folder (a 312x210
 * thumbnail). Not every size exists for every DJ, and a file RA removes returns 404. For the address
 * we have stored, these are the files to try, best first. Other sites' addresses are used as they are.
 */
const RA_PROFILE = /^https:\/\/static\.ra\.co\/images\/profiles\/(?:square\/|lg\/)?([^/?#]+)/;
const RA_BASE = "https://static.ra.co/images/profiles/";

export type PhotoSource = { url: string; isSquare: boolean };

export function photoSourceCandidates(imageUrl: string): PhotoSource[] {
  const match = RA_PROFILE.exec(imageUrl);
  if (!match) return [{ url: imageUrl, isSquare: true }];
  const file = match[1];
  return [
    { url: `${RA_BASE}square/${file}`, isSquare: true },
    { url: `${RA_BASE}lg/${file}`, isSquare: false },
    { url: `${RA_BASE}${file}`, isSquare: false },
  ];
}
