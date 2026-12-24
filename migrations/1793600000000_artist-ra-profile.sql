-- An artist's bio, follower count and related artists from their Resident Advisor profile.
--
-- These came from Last.fm, whose API needs a paid Pro subscription since 1 December 2026 (every
-- request is refused with error 33). Spotify no longer gives this app follower counts or related
-- artists either. RA's profile has all three and is already read on every artist refresh, so they
-- come along in the same request. The old lastfm_* columns stay as a fallback for artists RA lacks.
--
-- `ra_related_artists` is JSON: { raArtistId, name }[].

-- Up Migration

ALTER TABLE "artists"
  ADD COLUMN "ra_bio" text,
  ADD COLUMN "ra_followers" integer,
  ADD COLUMN "ra_related_artists" text;

-- Down Migration

ALTER TABLE "artists"
  DROP COLUMN "ra_related_artists",
  DROP COLUMN "ra_followers",
  DROP COLUMN "ra_bio";
