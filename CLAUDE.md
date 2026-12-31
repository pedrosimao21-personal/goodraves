# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Goodraves is a Next.js 15 (App Router) web app for discovering electronic music
festivals/raves, tracking attendance, and rating DJs. It enriches event and artist
data from external services (Resident Advisor, FestivalFans, Partyflock, Spotify,
Wikipedia) and caches the results in a Neon Postgres database via Drizzle.

## Commands

```bash
npm run dev          # Dev server
npm run build        # Production build
npm run lint         # ESLint (eslint-config-next). Linting gates merges — run before committing.
npm run db:migrate            # Apply pending migrations (node-pg-migrate, over DATABASE_URL)
npm run db:migrate:down       # Roll back the most recent migration
npm run db:migrate:create -- <name>  # Scaffold migrations/<timestamp>_<name>.sql

# Maintenance scripts (run with tsx; those hitting the DB need DATABASE_URL)
npx tsx scripts/clear-artist-cache.ts               # Clear cached Spotify/RA (and old Last.fm) artist data
npx tsx scripts/cleanup-artist-data.ts [--dry-run]  # Fix encoding/junk artist records
npx tsx --env-file=.env scripts/import-pf-agenda.ts    # Backfill/re-run the daily Partyflock agenda import
npx tsx --env-file=.env scripts/refresh-pf-festivals.ts # Force the Partyflock festival refresh (7-/2-day checkpoints)
npx tsx --env-file=.env.local scripts/link-pf-timetables.ts [--dry-run] # Backfill Partyflock timetables for festivals missing one (all dates)
npx tsx --env-file=.env.local scripts/refresh-timetables.ts [--dry-run]  # Re-sync timetables of festivals in the next 2 weeks (daily cron step)
npx tsx --env-file=.env.local scripts/dedupe-festivals.ts [--dry-run] [--max-merges N] [--abort-above N] # Detect + hard-merge duplicate festivals (daily cron step)
npx tsx --env-file=.env.local scripts/dedupe-lineup-artists.ts [--dry-run] # One-off: merge lineup entries that differ only by accents/punctuation ("Adrián"/"Adrian Mills")
node scripts/generate-brand-icons.mjs  # Regenerate public/icon.svg, favicon.ico and the app/touch icons from the master mark in the script
npx tsx --env-file=.env scripts/repair-pf-merges.ts [--dry-run] # One-off: un-merge separate Partyflock parties, drop stale merge records, add subtitles to names
npx tsx --env-file=.env scripts/dedupe-b2b-sets.ts [--dry-run]  # Remove duplicate B2B sets (same festival + members) and decode HTML entities in set names
npx tsx --env-file=.env.local scripts/backfill-festival-countries.ts [--dry-run]   # Backfill country_code/country_name on pre-existing rows
npx tsx --env-file=.env --env-file=.env.local scripts/refresh-spotify-matches.ts [--dry-run] [--limit <n>] # Re-verify stored Spotify artist matches (stamps spotify_verified_at; daily cron step too)
npx tsx --env-file=.env.local scripts/backfill-artist-photos.ts [--dry-run] [--missing] [--limit <n>] # Give artists a Resident Advisor profile photo, RA first then Spotify (daily cron step too); --missing = all upcoming-lineup artists without a photo
npx tsx --env-file=.env.local scripts/backfill-ra-artist-profiles.ts [--dry-run] [--limit <n>] # Fill in the RA bio, followers and related artists of artists with a known RA id (repeat to retry failures)
npx tsx --env-file=.env.local scripts/mirror-artist-photos.ts [--limit <n>] [--name <text>] [--minutes <n>] # Make our own R2 copy (512 + 128 px WebP) of artist photos that have none (daily cron step too)
npx tsx --env-file=.env.local scripts/mirror-festival-flyers.ts [--limit <n>] [--minutes <n>] # Same for festival flyers (800 + 400 px wide WebP), upcoming first (daily cron step too)
npx tsx --env-file=.env.local scripts/backfill-festival-schedules.ts [--dry-run] [--limit <n>] # Re-read RA festivals' days + clock times (overnight parties become one day; rescheduled dates fixed)
```

There is **no test suite** in this repo — do not assume `npm test` exists.

Environment variables (`.env`, see `.env.example`): `AUTH_SECRET`, `DATABASE_URL`,
`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` (mail; in dev, unset prints it to the console).

## Git workflow

Commit and push **directly to `main`** — this is the preferred workflow. Do not create a
feature branch or open a pull request unless the user explicitly asks for one. Committing
and pushing still happens only when the user asks.

**Pull before starting any task:** run `git pull --rebase --autostash` first, before reading
or editing code. Other people push to `main` too, so a stale checkout means working against
old code, missing schema/migration changes, and a rejected push at the end.

## Keeping docs current

When you change code, update the docs it's mirrored in — in the same change. A Stop
hook (`.claude/hooks/check-doc-sync.sh`) reminds you if you miss one.

- Change `src/db/schema.ts` tables/columns → update the schema overview in `README.md`
  and the key-tables list in this file.
- Add/rename/remove a `scripts/` file or an npm script in `package.json` → update the
  Commands block in this file (and `README.md` if it's a user-facing command).
- Add an external image domain → both places in `next.config.ts` (see Conventions).
- Change a coding convention → `AGENTS.md`.
- Store a new kind of personal data, change who can see it, or add a third-party service/embed
  that the browser loads → update `/privacy` (`src/app/privacy/page.tsx`) and bump
  `LEGAL_LAST_UPDATED` in `src/lib/site.ts`. The "no cookie banner" claim there holds only while
  nothing non-essential (analytics, embeds) loads before the user opts in.

Prefer describing code over mirroring it (e.g. point at `schema.ts` rather than
re-listing columns) so there's less to keep in sync.

## Architecture

**Data mutation = Server Actions, not API routes.** The app deliberately avoids REST
endpoints for app data. Mutations and reads live as `"use server"` functions in
`src/db/actions/`. The only API routes (`src/app/api/`) are NextAuth handlers,
registration, the profile photo upload (`avatar`), the logged-out email flows (`email/verify`, `password-reset/*`, `unsubscribe`, which is authorised by a signed token), and the `cron/` routes (scheduled jobs triggered by Vercel Cron, gated by a
`CRON_SECRET` bearer token — see `vercel.json`: `import-pf-agenda` at 04:00, then
`daily-maintenance` at 06:00 — prune old `rate_limit_counters` rows (they hold IPs), dedupe, timetable re-sync for the next 2 weeks, timetable
auto-link, RA artist photos, artist photo and festival flyer copies in R2, opt-in reminder/recap emails, Spotify match re-verification; Hobby-plan crons may fire up to 59 min late, hence the gap). Every server action must:
1. Call `requireAuth()` (or `requireAdmin()`) from `festival-helpers.ts` to verify the session.
2. Use the Drizzle query builder against `db` from `src/db/index.ts`.
3. Return plain serializable objects.

**`src/db/actions/festivals.ts` is a curated barrel** — it re-exports the public action
API from focused submodules (`festival-search`, `festival-data`, `festival-attendance`,
`festival-import`, `festival-import-{ra,ff,pf}`, `b2b-split`, etc.). Import app-facing
actions from `@/db/actions/festivals`; the submodules are the implementation.

**External services live in `src/services/<provider>/`** with a `client.ts` (HTTP/GraphQL
calls, raw responses) and usually a `parser.ts` (maps raw responses to app types).
Providers: `ra` (Resident Advisor GraphQL), `festivalfans`, `partyflock`, `spotify`,
`wikipedia`. Server actions in `db/actions/` orchestrate these clients and
persist results. Keep HTTP/parsing in `services/`; keep DB logic in `db/actions/`.

**Artist enrichment is cached in the DB with staleness windows.** The `artists` table
stores Spotify and RA data inline as columns (JSON blobs stored as `text`,
e.g. `spotifyAlbums`, `raRelatedArtists`, `raUpcomingEvents`) alongside `*FetchedAt`
timestamps. Refetch only when stale (Spotify ~60 days, RA 1 day). Don't hit the
external APIs on every render. RA's profile gives the bio, followers and related artists
(`src/services/ra/artist-details.ts`). Last.fm is gone (its API needs a paid Pro subscription
since Dec 2026) and Spotify refuses this app followers, genres, related artists and its top-tracks
endpoint; top tracks come from Spotify's track search instead (`spotify_top_tracks`, see
`src/services/spotify/artist-tracks.ts`). Spotify matching needs the exact name, and prefers "Name (UK)"
when the suffix is the artist's RA country (`artist-match.ts`): the plain name is then somebody else. The `lastfm_*` columns and `artist_genres` are what
Last.fm gave before: bio, similar artists and top tracks show only when RA or Spotify has none.
`ArtistData` is cached inside the pages and outlives deploys: bump `ARTIST_PAGE_CACHE_VERSION` when its shape changes.

**Client state: `UserDataContext`** (`src/context/`) holds the user's festivals/ratings,
does optimistic updates, then calls server actions. It loads in the browser (`getFullUserData`).
**The root layout must not read the request** (`auth()`, `cookies()`, `headers()`): that would make
every route render per request, so festival, artist and home pages could not be served from
Vercel's cache and every visit, crawlers included, would wake the database (Neon bills awake time).
The session is fetched by `SessionProvider` in the browser. Festival and artist pages cache for a
week (`revalidate` + an empty `generateStaticParams`); changes call `revalidatePath`/`revalidateTag`.
Everything a page shows that is the same for every visitor is read on the server and built into the
cached page (artist: `getArtistPageData`; festival: timetable, playlist, B2B sets), so a logged-out
visit doesn't fetch it again from the browser; an artist's external data is refreshed only once
its `refreshDueAt` passes. `robots.ts` blocks SEO and AI-training crawlers, not search engines.
**Search engines:** titles, canonical addresses and schema.org data are built in `src/lib/festival-seo.ts`
and `artist-seo.ts`; the sitemap and the home page's links (`ComingUp.tsx`) read `public-pages-core.ts`.
Build page addresses with `src/lib/public-paths.ts`, so links match the canonical address. A festival id
without a source prefix gets a 404 from `next.config.ts`; an unknown importable one stays 200 with `noindex`,
because a cached 404 would hide a festival whose source was briefly down. A new source needs its prefix in both
`next.config.ts` and `festival-source-ref.ts`.
State-shaping helpers (`transformDbData`, `buildUpsertPayload`) live in `user-data-state.ts`; read selectors in `use-user-data-readers.ts`.

**Auth:** NextAuth v5 (beta) Credentials provider in `auth.ts` (bcrypt password hashes,
JWT sessions, login rate-limited per IP+username via `rate-limit.ts`). `middleware.ts` protects
`/dashboard/*`. Admin actions are gated by the `users.isAdmin` boolean column, re-checked
against the DB in `requireAdmin()` (`festival-helpers.ts`) on every admin action.

## Database & migrations

Two distinct sources of truth, kept in sync **by hand**:
- **ORM types / queries:** `src/db/schema.ts` (Drizzle ORM query builder over the neon-http
  driver — see `src/db/index.ts`). Deeply embedded across `db/actions/`; unchanged by the
  migration tooling.
- **DDL:** plain-SQL migrations in `./migrations/`, applied with **node-pg-migrate** over
  `node-postgres` against the regular `DATABASE_URL` (run with `--no-lock`). Applied migrations
  tracked in the `pgmigrations` table.

node-pg-migrate gives real transactions over TCP — the fix for drizzle-kit, which was
fundamentally broken here: the app's neon-http driver has no transaction support, so
drizzle-kit's transactional migrator never worked and migrations were applied by hand,
corrupting `__drizzle_migrations` and the old journal. Migrations run with `--no-lock` because
node-pg-migrate's session advisory lock misbehaves over Neon's pooled (PgBouncer) endpoint;
transactions themselves are unaffected, and the lock is unnecessary for manual single-operator
migrations.

Workflow: edit `schema.ts` (ORM types) **and** author a migration
(`npm run db:migrate:create -- <name>`, write DDL under `-- Up Migration` + a real
`-- Down Migration`) → `npm run db:migrate`. plpgsql/triggers/backfills are plain SQL. There is
**no auto-diff** between `schema.ts` and migrations — keep them consistent yourself. See
`migrations/README.md` for the full workflow and the one-time baseline procedure.

Key tables: `festivals` (our own R2 copy of each flyer: `mirrored_image_url`, made from `mirrored_from` and shown only while it equals `image_url`, so page queries read `festivalFlyerUrl` from `src/db/festival-flyer-sql.ts`, never `festivals.imageUrl`; made by `festival-flyer-mirror-core.ts`; PK is text like `ra-2403879`; `source` is
`"ra"|"custom"|"external"|"festivalfans"|"partyflock"`; `name` is the source's own name and
is what matching, dedupe and imports read, while queries that feed a page read `festivalDisplayName`
from `src/db/festival-display-name-sql.ts`, which adds the lineup to a night named after its venue
("Thuishaven: Mall Grab, Milion +6"), and `upsertFestival` never stores that display name back; optional `pf_party_id` links to a
Partyflock party for timetable import, independent of `source`; `lineup_checked_at` /
`image_checked_at` gate the on-demand lineup/image backfills in `getFestival`;
`country_code`/`country_name` are populated at import time — see
`src/utils/location-normalizer.ts` — and by `scripts/backfill-festival-countries.ts` for
pre-existing rows; `pf_link_checked_at` throttles the daily cron's Partyflock timetable search;
`start_time`/`end_time` are the announced clock times (RA), and `end_date` follows "a night belongs to the day it started" —
see `src/lib/event-schedule.ts`; `times_checked_at` paces the RA re-read in `festival-ra-schedule-core.ts`),
`artists` (`ra_bio`/`ra_followers`/`ra_related_artists` from the RA profile, written only when RA's name matches ours — see `artist-ra-profile-core.ts`; which RA artist is ours is decided by `ra-artist-finder-core.ts` (stored id, RA lineups, slug, search; the name must be the same); our own R2 copy of each photo: `mirrored_image_url` (512 px; the 128 px file ends `-128.webp`) made from `mirrored_from`, shown only while it equals `image_url`, so queries read `artistPhotoUrl` from `src/db/artist-image-sql.ts`, never `artists.imageUrl`, and every `<Image>` goes through `src/components/AppImage.tsx`, which loads these copies and Spotify's release covers without Vercel's image optimiser (monthly quota); made by `artist-photo-mirror-core.ts`. Photos: `image_source` is `ra`|`spotify`|`manual`, `image_locked` = an admin fixed it; RA's curated
profile photo is preferred over Spotify's name match and neither replaces a locked one — see
`artist-photo-core.ts` and `artist-image-guard.ts`; `ra_photo_checked_at` / `spotify_verified_at` pace the daily jobs),
`users` (`avatar_url` is the profile photo's public URL in the R2 bucket, one file per user, uploaded through `/api/avatar` and handled in `src/db/avatar-core.ts`; an `email` is only usable for login/password reset once `email_verified_at` is set; emailed confirm/reset links are single-use hashed rows in `auth_tokens`, see `src/db/auth-tokens.ts`), `user_notification_settings` (opt-in reminder/recap switches, off by default) and `notification_sends` (ledger the daily cron claims a message in before sending, so it never repeats one, and counts against the daily send limit — see `notification-send-core.ts`), `festival_artists` (lineup join), `genres`/`artist_genres` (artist↔genre join),
`festival_genres` (festival↔genre join, from the Partyflock genre estimate),
`user_festivals` (attendance + rating + notes),
`user_festival_artist_ratings` and `user_artist_global` (ratings in half points, 0.5-5, `real`), `user_artist_follows` (followed artists →
`/following`, which reads their upcoming festivals from `festival_artists` only; follows are
visible to friends, never public), `festival_b2b_sets`/`_members`
(splitting back-to-back DJ sets into individuals; `user_b2b_set_ratings` holds a user's rating of each set on its own, so two sets sharing a member stay independent, and a member's festival rating is the average of their rated sets), `festival_timetable_slots` (per-stage
slots; `slot_date` distinguishes days once a multi-day festival's rows are merged),
`festival_duplicate_candidates` (review queue for the daily dedupe — pairs that weren't certain
enough to auto-merge; resolved on `/admin/duplicates`; dismissed pairs stay so they're never
re-suggested), `festival_merges` (audit trail for the hard-merge dedup in `festival-merge.ts` — old
`/festival/<id>` URLs for a merged-away row redirect via `getMergeRedirectTarget`, and every
importer checks `resolveMergedFestivalId` first so a merged-away id is never re-created),
`festival_lineup_exclusions` (admin "remove from lineup" / "merge duplicate" edits, keyed by the folded artist
name so they survive re-imports; every lineup write goes through `canonicalizeLineupIds` in
`lineup-canonical.ts`, which applies them and collapses same-name spellings within one festival),
`cron_runs` (one row per cron run, written by `recordCronRun` in `cron-runs-core.ts`, which wraps
both cron routes; read by the `/admin` dashboard; pruned after 90 days),
`sticker_scans` (QR scans of the printed stickers, one count per sticker per UTC day, shown on `/admin`; the sticker paths
`/rate` and `/rave` in `src/lib/stickers.ts` are printed, so never rename or remove them).

## Conventions

`AGENTS.md` holds the full coding conventions. Enforced hard limits worth remembering: **files ≤ 300 lines**, **functions ≤ 3
levels of nesting**, single-responsibility per file, no magic numbers (extract to
UPPER_SNAKE_CASE constants — many live in `src/lib/constants.ts`), no empty/log-only catch
blocks, verb-first camelCase functions, `is`/`has`/`can`/`should` for booleans. The large
file count in `db/actions/` and `services/` reflects this SRP-by-splitting style — follow it
when adding features rather than growing existing files.

Image domains must be allowlisted in **both** `next.config.ts` `remotePatterns` **and** the
CSP `img-src` header (same file) when adding a new external image source.

## Redesign reference

`docs/redesign/` holds the "Flyer, not dashboard" redesign: tokens, component rules, a
board-per-route map and the behaviour changes it implies (`README.md`), plus the canvas
source per screen (`boards/*.dc.html`, mock data in each file's `renderVals()`). Use it as
the spec when restyling pages; the live canvas link is in the README.