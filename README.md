# Goodraves

A web app for discovering electronic music festivals and raves, tracking what you've attended, and rating the DJs you saw. Festival and artist data is enriched from Resident Advisor, FestivalFans, Partyflock, Spotify, and Wikipedia.

## Getting Started

### Prerequisites

- Node.js with npm
- A [Neon Postgres](https://neon.tech) database

### Environment Variables

Copy `.env.example` to `.env` and fill in the values:

| Variable | Purpose |
|---|---|
| `AUTH_SECRET` | NextAuth session signing secret (generate with `openssl rand -base64 32`); also signs the unsubscribe links in notification emails, so changing it breaks the links already sent |
| `DATABASE_URL` | Neon Postgres connection string |
| `RESEND_API_KEY` / `EMAIL_FROM` | Resend API key and the sender (`Goodraves <noreply@goodraves.com>`, on a domain verified in Resend) for confirm-email and password-reset mails. Unset in local dev, the mail and its link are printed to the server console |
| `R2_ENDPOINT` / `R2_BUCKET` / `R2_PUBLIC_URL` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | Cloudflare R2 bucket for profile photos: the account's S3 URL (no bucket name, `.eu.` for an EU bucket), the bucket, the public domain it is served from (`https://img.goodraves.com`) and a token limited to that bucket. Unset, photo upload answers "not available". R2 bills past its free tier (10 GB, 1M writes, 10M reads a month): the upload route caps writes (see `AVATAR_*` in `src/lib/constants.ts`) and photos are tiny |
| `SPOTIFY_CLIENT_ID` | Spotify app client ID (from https://developer.spotify.com/dashboard) |
| `SPOTIFY_CLIENT_SECRET` | Spotify app client secret |

### Running the Project

```bash
npm install
npm run dev          # Start dev server
npm run build        # Production build
npm run start        # Start production server
npm run lint         # Run ESLint
npm run db:migrate            # Apply pending migrations
npm run db:migrate:create -- <name>  # Scaffold a new SQL migration
```

### Populating Data

Festival and artist data is ingested through the import server actions in
`src/db/actions/` (Resident Advisor, FestivalFans, Partyflock), driven from the app
UI and two daily crons (`vercel.json`): the Partyflock agenda import, and a maintenance run that
merges duplicate festivals, re-syncs upcoming timetables and links missing ones to Partyflock
(uncertain duplicates wait for an admin on `/admin/duplicates`). Each cron run is recorded in
`cron_runs`; the admin dashboard at `/admin` shows run history, open review work, sticker scans
and festival counts. For a manual backfill or ad-hoc run:

```bash
npx tsx --env-file=.env scripts/import-pf-agenda.ts     # Partyflock agenda backfill
npx tsx --env-file=.env scripts/refresh-pf-festivals.ts # Refresh imported Partyflock festivals
npx tsx --env-file=.env.local scripts/link-pf-timetables.ts [--dry-run] # Backfill Partyflock timetables for festivals missing one (all dates)
npx tsx --env-file=.env.local scripts/refresh-timetables.ts [--dry-run]  # Re-sync timetables of festivals in the next 2 weeks (daily cron step)
npx tsx --env-file=.env.local scripts/dedupe-festivals.ts [--dry-run] [--max-merges N] [--abort-above N] # Detect + hard-merge duplicate festivals (daily cron step)
npx tsx --env-file=.env.local scripts/dedupe-lineup-artists.ts [--dry-run] # One-off: merge lineup entries that differ only by accents/punctuation ("Adrián"/"Adrian Mills")
npx tsx --env-file=.env.local scripts/backfill-artist-photos.ts [--dry-run] [--limit N] # Give artists a Resident Advisor profile photo (RA first, then Spotify); the daily cron does the same in batches
npx tsx --env-file=.env.local scripts/mirror-artist-photos.ts [--limit N] [--name TEXT] [--minutes N] # Make our own R2 copy (512 + 128 px WebP) of artist photos that have none; the daily cron does the new ones
npx tsx --env-file=.env.local scripts/mirror-festival-flyers.ts [--limit N] [--minutes N] # Same for festival flyers (800 + 400 px wide WebP, upcoming festivals first)
npx tsx --env-file=.env.local scripts/backfill-festival-schedules.ts [--dry-run] [--limit N] # Re-read RA festivals' days and clock times; overnight parties count as one day
node scripts/generate-brand-icons.mjs  # Regenerate public/icon.svg, favicon.ico and the app/touch icons from the master mark in the script
npx tsx --env-file=.env scripts/repair-pf-merges.ts [--dry-run] # One-off: un-merge separate Partyflock parties, drop stale merge records, add subtitles to names
npx tsx --env-file=.env scripts/dedupe-b2b-sets.ts [--dry-run]  # Remove duplicate B2B sets (same festival + members) and decode HTML entities in set names
npx tsx --env-file=.env.local scripts/backfill-festival-countries.ts [--dry-run]   # Backfill country_code/country_name on pre-existing rows
```

## Migrations

Migrations are managed with [node-pg-migrate](https://salsita.github.io/node-pg-migrate/).
Drizzle ORM (`src/db/schema.ts`) remains the query/type layer, but DDL lives as plain-SQL
migrations in `./migrations/`, applied over `node-postgres` against the regular `DATABASE_URL`
(run with `--no-lock`, giving real transactions over the pooled Neon endpoint). Applied
migrations are tracked in the `pgmigrations` table. See [`migrations/README.md`](./migrations/README.md)
for details, including the one-time baseline procedure.

### Creating a Migration

Update `src/db/schema.ts` (ORM types) and scaffold a matching SQL migration:

```bash
npm run db:migrate:create -- <name>
```

Write DDL under `-- Up Migration` and a real `-- Down Migration`. Raw SQL — plpgsql functions,
triggers, data backfills — is fully supported. There is no auto-diff between `schema.ts` and
migrations; keep them in sync by hand.

### Running Migrations

```bash
npm run db:migrate       # Apply pending migrations (up)
npm run db:migrate:down  # Roll back the most recent migration
```

## Database Schema

`src/db/schema.ts` is the source of truth for columns and types. Overview of the tables:

| Table | Purpose |
|---|---|
| `users` | Accounts — username, bcrypt `password_hash`, optional `city`/`favorite_genres`, an optional `avatar_url` (profile photo in the R2 bucket), `is_admin` flag, and an `email` that only counts once `email_verified_at` is set (login by email and password reset use verified addresses only) |
| `auth_tokens` | Single-use emailed links (`verify_email`, `reset_password`): SHA-256 `token_hash`, the `email` it was sent to, `expires_at`/`used_at`; spent rows are pruned by the daily-maintenance cron |
| `user_notification_settings` | One row per user who touched Notifications on the profile: `next_rave_reminder` and `monthly_recap` switches, both off by default. Mail only goes to a confirmed address |
| `notification_sends` | Ledger of notification emails, keyed by user, kind and `ref` (festival id, or `YYYY-MM` for a recap). A message is claimed here before it is sent, so the daily cron never repeats one, and today's rows count against the daily send limit; rows older than 90 days are pruned |
| `festivals` | Festivals/events (PK is text like `ra-2403879`). `source` is `"ra"`, `"custom"`, `"external"`, `"festivalfans"`, or `"partyflock"`. Includes Partyflock `interested_count`/`visitors_count` and an optional `pf_party_id` linking to a Partyflock party for timetable import, independent of `source`. `lineup_checked_at`/`image_checked_at` record the last on-demand lineup/image backfill attempt so a festival with nothing to import isn't re-scraped on every view. `country_code`/`country_name` back the search country filter — populated at import time, backfilled for older rows by `scripts/backfill-festival-countries.ts`. `pf_link_checked_at` records the daily cron's last unsuccessful Partyflock timetable search, so unmatched festivals aren't re-searched every day. `start_time`/`end_time` hold the announced clock times (RA) and `end_date` follows "a night belongs to the day it started" (an event ending by noon the next morning is one day); `times_checked_at` records the last RA re-read of the dates/times. `mirrored_image_url` is our own WebP copy of the flyer in the R2 bucket, made from `mirrored_from` and used only while that equals `image_url` (pages read `festivalFlyerUrl` from `src/db/festival-flyer-sql.ts`), so flyers skip Vercel's image optimiser |
| `artists` | Artists with inline-cached enrichment: Spotify (stale after 60 days; `spotify_top_tracks` from its track search) and Resident Advisor (1 day: events, plus `ra_bio`, `ra_followers` and `ra_related_artists` from the profile), plus country. The `lastfm_*` columns hold what Last.fm gave before its API went Pro-only (Dec 2026), kept as a fallback. JSON blobs stored as `text` alongside `*_fetched_at` timestamps. `image_url` is the artist's photo and `image_source` says where it came from (`ra` preferred, `spotify`, or `manual`); `image_locked` stops any automatic lookup replacing an admin's fix. `mirrored_image_url` is our own WebP copy of the photo in the R2 bucket, made from `mirrored_from` (the `image_url` at the time) and used only while the two match; `image_mirror_failed_at` paces retries when the source has gone |
| `genres` / `artist_genres` | Normalized genres and the artist↔genre join (from Last.fm tags, which stopped in Dec 2026; no source we can call has genres now) |
| `festival_genres` | Festival↔genre join (from the Partyflock genre estimate) |
| `festival_artists` | Lineup join between festivals and artists |
| `festival_b2b_sets` / `festival_b2b_set_members` | Back-to-back sets split into their individual member artists |
| `user_b2b_set_ratings` | A user's rating of one B2B set. Each set keeps its own, so two sets sharing a member don't share a rating; a member's per-festival rating in `user_festival_artist_ratings` is the average of the sets they were rated in (`src/db/actions/rate-b2b-set.ts`) |
| `festival_timetable_slots` | Per-stage timetable slots (stage, start/end time, ordering). `slot_date` distinguishes days once a multi-day festival's per-day rows are merged into one — see `festival_merges` |
| `festival_merges` | Audit trail for the hard-merge duplicate-festival dedup (`src/db/actions/festival-merge.ts`, `scripts/dedupe-festivals.ts`): records which festival id was merged into which winner, plus a JSON snapshot of the loser's full state. Old `/festival/<id>` links for a merged-away row redirect to the winner instead of 404ing, and importers resolve a merged-away id to its winner instead of re-creating it |
| `festival_lineup_exclusions` | Admin edits to one festival's lineup that must survive re-imports: an artist removed (`replaced_by_name` null) or merged into another. Keyed by the accent- and punctuation-folded name (`src/lib/lineup-name.ts`); applied to every lineup write by `canonicalizeLineupIds` (`src/db/actions/lineup-canonical.ts`), which also keeps spellings like "Adrián"/"Adrian Mills" from both landing in one lineup |
| `festival_duplicate_candidates` | Review queue for the daily dedupe: festival pairs that might be the same event but weren't certain enough to auto-merge. Resolved by an admin on `/admin/duplicates` — merged (row cascades away with the loser) or dismissed (kept, so the pair is never suggested again) |
| `cron_runs` | One row per Vercel Cron run (`job`, `status`, start/finish times, the route's JSON `summary`, thrown `error`), written by `recordCronRun` in `src/db/actions/cron-runs-core.ts` and shown on `/admin`. Inserted as `running` before the job starts, so a run killed at `maxDuration` stays visible with no `finished_at`. Rows older than 90 days are pruned by each run |
| `sticker_scans` | Scans of the printed stickers' QR codes: one count per sticker per UTC day, nothing about who scanned. Each sticker opens its own path (`/rate`, `/rave`; `src/lib/stickers.ts`), which counts the scan and redirects to the home page. Shown on `/admin` |
| `user_festivals` | A user's attendance/interest, with optional `rating` and `notes` |
| `user_festival_artist_ratings` | Per-festival, per-artist performance ratings, in half points (0.5-5, `real`; `src/lib/rating.ts`) |
| `user_artist_global` | A user's overall rating (half points, like the above) and notes for an artist |
| `user_artist_follows` | Artists a user follows. Drives `/following` (upcoming festivals of followed artists, read from `festival_artists` whatever the festival's source), follow suggestions, and the friends feed's "started following" items. Visible to accepted friends, never public |
| `rate_limit_counters` | Fixed-window rate-limit counters (login attempts, search/import actions), one row per identifier + action + window; rows older than 24h are pruned by the daily-maintenance cron |

### External data sources

- **Resident Advisor** (GraphQL) — festivals, lineups, artist IDs, upcoming events, country, profile photo, bio, follower count, related artists.
- **FestivalFans** / **Partyflock** — additional festival listings and interest/visitor counts.
- **Spotify** — artist ID, image, albums, and up to 10 best-known tracks from its track search (cached). It no longer gives this app followers, genres, related artists, play counts or previews.
- **Last.fm** — no longer called: its API needs a paid Pro subscription since December 2026. Bios, listener counts, similar artists, top tracks and genres it gave before stay as a fallback.
- **Wikipedia** — supplementary artist info.
