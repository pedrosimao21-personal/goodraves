-- An artist's best-known tracks from Spotify, shown as "Top tracks" on the artist page.
--
-- They came from Last.fm (lastfm_top_tracks), whose API needs a paid Pro subscription since
-- 1 December 2026. Spotify refuses this app its top-tracks endpoint, but its track search still
-- works: up to 10 of the artist's tracks in Spotify's relevance order, without play counts or
-- previews. lastfm_top_tracks stays as the fallback when there is no Spotify list.
--
-- JSON: { name, url, year }[]. NULL = not fetched yet.

-- Up Migration

ALTER TABLE "artists"
  ADD COLUMN "spotify_top_tracks" text;

-- Down Migration

ALTER TABLE "artists"
  DROP COLUMN "spotify_top_tracks";
