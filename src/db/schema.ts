import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  real,
  boolean,
  date,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ── Users ──────────────────────────────────────────────
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    username: text("username").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    city: text("city"),
    favoriteGenres: text("favorite_genres"), // comma-separated list, e.g. "Techno, House"
    isAdmin: boolean("is_admin").default(false).notNull(),
    // The address the user entered. Only usable for login / password reset once
    // `emailVerifiedAt` is set (they clicked the emailed link).
    email: text("email"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    // Public URL of the profile photo in the R2 bucket; null = show an initial.
    avatarUrl: text("avatar_url"),
  },
  (t) => [
    // Case-insensitive uniqueness: prevents "Maarten" and "maarten" coexisting.
    uniqueIndex("users_username_lower_idx").on(sql`lower(${t.username})`),
    uniqueIndex("users_email_lower_idx").on(sql`lower(${t.email})`).where(sql`${t.email} IS NOT NULL`),
  ]
);

// ── Auth tokens (emailed single-use links) ─────────────
// Verify-email and reset-password links. Only the SHA-256 hash of a token is
// stored; see src/db/auth-tokens.ts. `email` is the address the link was sent to,
// so a link goes stale if the account's address changes before it's used.
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // "verify_email" | "reset_password"
    tokenHash: text("token_hash").notNull().unique(),
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("auth_tokens_user_kind_idx").on(t.userId, t.kind)]
);

// ── Email notifications ────────────────────────────────
// Opt-in, all off by default; mail only goes to a confirmed address. See
// src/db/notification-settings.ts and src/db/actions/notification-send-core.ts.
export const userNotificationSettings = pgTable("user_notification_settings", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  nextRaveReminder: boolean("next_rave_reminder").notNull().default(false),
  monthlyRecap: boolean("monthly_recap").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// One row per message sent (or claimed, while it is being sent): `ref` is a festival
// id for a reminder and "YYYY-MM" for a monthly recap. The primary key stops a
// repeat; counting today's rows keeps the cron inside the email provider's daily limit.
export const notificationSends = pgTable(
  "notification_sends",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    ref: text("ref").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.ref] }), index("notification_sends_sent_at_idx").on(t.sentAt)]
);

// ── Festivals ──────────────────────────────────────────
export const festivals = pgTable("festivals", {
  id: text("id").primaryKey(), // e.g. "ra-2403879"
  name: text("name").notNull(),
  date: text("date").notNull(), // ISO date string
  endDate: text("end_date"),
  // Announced local clock times, "HH:MM" (RA provides them). `endDate` follows
  // the "a night belongs to the day it started" rule — see lib/event-schedule.ts —
  // so a party ending at 04:00 the next morning has an `endTime` but no `endDate`.
  startTime: text("start_time"),
  endTime: text("end_time"),
  location: text("location"),
  venue: text("venue"),
  latitude: real("latitude"),
  longitude: real("longitude"),
  // English country name + ISO-2 code, populated at import time (or by the
  // backfill script for pre-existing rows) from location-normalizer.ts.
  // Kept as real columns rather than derived from `location` at read time
  // because ~47% of rows have no country in that free-text string at all.
  countryCode: text("country_code"),
  countryName: text("country_name"),
  source: text("source"), // "ra", "custom", "external", etc.
  sourceId: text("source_id"),
  imageUrl: text("image_url"),
  // Linked Partyflock party ID, used to import a timetable for a festival
  // whose own source (RA/FestivalFans) doesn't provide one. Independent of
  // `source`/`sourceId` — a festival can be RA-sourced and PF-linked at once.
  pfPartyId: text("pf_party_id"),
  // Last time we attempted a lineup re-import / image backfill from the origin
  // source for this festival. Stamped on every attempt regardless of outcome so
  // a festival with no announced lineup (or no available image) isn't re-scraped
  // on every page view — see LINEUP_RECHECK_STALE_MS / IMAGE_RECHECK_STALE_MS.
  lineupCheckedAt: timestamp("lineup_checked_at", { withTimezone: true }),
  imageCheckedAt: timestamp("image_checked_at", { withTimezone: true }),
  // Last time the daily cron searched Partyflock for this festival's
  // timetable without linking one — see festival-timetable-autolink.ts.
  pfLinkCheckedAt: timestamp("pf_link_checked_at", { withTimezone: true }),
  // Last attempt to read this RA event's dates and times from RA, successful or
  // not — see festival-ra-schedule-core.ts.
  timesCheckedAt: timestamp("times_checked_at", { withTimezone: true }),
  // Our own WebP copy of the flyer in the R2 bucket (800 px wide; the 400 px one ends -400.webp), made
  // from `mirroredFrom` (the imageUrl at that time). Shown only while mirroredFrom === imageUrl; see
  // src/db/festival-flyer-sql.ts and src/db/actions/festival-flyer-mirror-core.ts.
  mirroredImageUrl: text("mirrored_image_url"),
  mirroredFrom: text("mirrored_from"),
  imageMirroredAt: timestamp("image_mirrored_at", { withTimezone: true }),
  imageMirrorFailedAt: timestamp("image_mirror_failed_at", { withTimezone: true }),
  interestedCount: integer("interested_count").default(0),
  visitorsCount: integer("visitors_count").default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("festivals_name_date_idx").on(t.name, t.date),
  index("festivals_date_idx").on(t.date),
  index("festivals_source_idx").on(t.source),
  index("festivals_country_code_idx").on(t.countryCode),
  index("festivals_interested_count_idx").on(sql`${t.interestedCount} DESC`),
  // Trigram GIN indexes backing the leading-wildcard ILIKE free-text search.
  index("festivals_name_trgm_idx").using("gin", sql`${t.name} gin_trgm_ops`),
  index("festivals_venue_trgm_idx").using("gin", sql`${t.venue} gin_trgm_ops`),
  index("festivals_location_trgm_idx").using("gin", sql`${t.location} gin_trgm_ops`),
]);

// ── Festival Duplicate Candidates (review queue for the daily dedupe) ───
// Pairs the daily dedupe (festival-dedupe-core.ts) thinks MIGHT be the same
// event but isn't confident enough to auto-merge. An admin resolves each one
// on /admin/duplicates: "merge" runs the normal hard merge (which deletes the
// loser, cascading this row away); "dismiss" keeps the row with status
// 'dismissed' so the pair is never suggested again. `festivalA` < `festivalB`
// (lexicographic), so each unordered pair has exactly one row.
export const festivalDuplicateCandidates = pgTable("festival_duplicate_candidates", {
  festivalA: text("festival_a").notNull().references(() => festivals.id, { onDelete: "cascade" }),
  festivalB: text("festival_b").notNull().references(() => festivals.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"), // "pending" | "dismissed"
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.festivalA, t.festivalB] }),
  index("festival_duplicate_candidates_status_idx").on(t.status),
  index("festival_duplicate_candidates_festival_b_idx").on(t.festivalB),
]);

// ── Festival Merges (audit trail for the hard-merge dedup) ─────────────
// When two rows turn out to be the same festival edition, the loser's data is
// copied onto the winner and the loser row is deleted. This table remembers
// that mapping so (a) old /festival/<loserId> URLs can redirect instead of
// 404ing, and (b) a wrong auto-merge is recoverable — `snapshot` holds enough
// of the loser's original state to reconstruct it. `winnerId` is deliberately
// NOT a foreign key: if the winner is itself later merged into a third
// festival (a chain), it becomes a loser in its own row here, which a strict
// FK to festivals.id can't represent. Resolve chains by following winnerId
// until it names a live festival.
export const festivalMerges = pgTable("festival_merges", {
  loserId: text("loser_id").primaryKey(),
  winnerId: text("winner_id").notNull(),
  mergedAt: timestamp("merged_at", { withTimezone: true }).defaultNow().notNull(),
  snapshot: text("snapshot").notNull(), // JSON.stringify'd — see festival-merge.ts
}, (t) => [
  index("festival_merges_winner_id_idx").on(t.winnerId),
]);

// ── Artists ────────────────────────────────────────────
// Defined before festival_artists so the FK reference resolves correctly.
export const artists = pgTable("artists", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  // Spotify cache
  spotifyId: text("spotify_id"),
  imageUrl: text("image_url"),
  // Where imageUrl came from: 'ra' (Resident Advisor profile photo, preferred),
  // 'spotify', or 'manual' (an admin set it). image_locked = an admin fixed or
  // removed the photo, so no automatic lookup replaces it.
  imageSource: text("image_source"),
  imageLocked: boolean("image_locked").default(false).notNull(),
  // Our own WebP copy of the photo in the R2 bucket (512 px; the 128 px one ends -128.webp), made from
  // `mirroredFrom` (the imageUrl at that time). Shown only while mirroredFrom === imageUrl; see
  // src/db/artist-image-sql.ts and src/db/actions/artist-photo-mirror-core.ts.
  mirroredImageUrl: text("mirrored_image_url"),
  mirroredFrom: text("mirrored_from"),
  imageMirroredAt: timestamp("image_mirrored_at", { withTimezone: true }),
  imageMirrorFailedAt: timestamp("image_mirror_failed_at", { withTimezone: true }),
  spotifyFollowers: integer("spotify_followers"),
  spotifyAlbums: text("spotify_albums"),    // JSON SpotifyAlbum[]
  // The artist's best-known tracks from Spotify's track search; NULL = not fetched yet.
  spotifyTopTracks: text("spotify_top_tracks"), // JSON { name, url, year }[]
  spotifyFetchedAt: timestamp("spotify_fetched_at", { withTimezone: true }),
  // Last time the stored Spotify match was checked against the artist's name.
  spotifyVerifiedAt: timestamp("spotify_verified_at", { withTimezone: true }),
  // Related artists (Spotify). No longer filled: Spotify refuses this app the endpoint.
  relatedArtists: text("related_artists"),  // JSON { id, name, image, followers }[]
  relatedArtistsFetchedAt: timestamp("related_artists_fetched_at", { withTimezone: true }),
  // Last.fm cache. No longer refreshed (Last.fm's API needs Pro since Dec 2026); kept as the
  // fallback for artists without the RA or Spotify equivalents.
  lastfmId: text("lastfm_id"),             // mbid
  lastfmBio: text("lastfm_bio"),
  lastfmListeners: integer("lastfm_listeners"),
  lastfmPlaycount: integer("lastfm_playcount"),
  lastfmSimilar: text("lastfm_similar"),   // JSON { name, url, image }[]
  lastfmTopTracks: text("lastfm_top_tracks"), // JSON { name, playcount, url, listeners, previewUrl? }[]
  lastfmFetchedAt: timestamp("lastfm_fetched_at", { withTimezone: true }),
  // Resident Advisor
  raArtistId: text("ra_artist_id"),
  raUpcomingEvents: text("ra_upcoming_events"),   // JSON RAUpcomingEvent[]
  raEventsFetchedAt: timestamp("ra_events_fetched_at", { withTimezone: true }),
  // From the RA profile, refreshed with the events; written only when RA's name matches ours.
  raBio: text("ra_bio"),
  raFollowers: integer("ra_followers"),
  raRelatedArtists: text("ra_related_artists"),   // JSON { raArtistId, name }[]
  // Last RA photo lookup (found or not), so artists not on RA aren't re-queried daily.
  raPhotoCheckedAt: timestamp("ra_photo_checked_at", { withTimezone: true }),
  // Country (from RA)
  countryCode: text("country_code"),    // ISO code, e.g. "BE", "DE", "UK"
  countryName: text("country_name"),    // Full name, e.g. "Belgium", "Germany"
}, (t) => [
  // Case-insensitive uniqueness on name (there is NO plain unique on name in
  // prod). Artist inserts use onConflictDoNothing() with no explicit target and
  // rely on this index to dedupe "Boris" / "boris". This unique index also
  // serves lookups, so no separate plain index on lower(name) is needed.
  uniqueIndex("artists_name_ci_unique").on(sql`lower(${t.name})`),
  // Partial index — only rows enriched from Resident Advisor carry a ra id.
  index("artists_ra_artist_id_idx").on(t.raArtistId).where(sql`${t.raArtistId} IS NOT NULL`),
  index("artists_spotify_followers_idx").on(t.spotifyFollowers),
  // Trigram GIN index backing the artist-name ILIKE match in festival search.
  index("artists_name_trgm_idx").using("gin", sql`${t.name} gin_trgm_ops`),
]);

// ── Festival Artists (lineup join table) ───────────────
export const festivalArtists = pgTable(
  "festival_artists",
  {
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.festivalId, t.artistId] }),
    index("festival_artists_artist_id_idx").on(t.artistId),
  ]
);

// ── User Festivals (attendance / upcoming) ─────────────
export const userFestivals = pgTable(
  "user_festivals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    rating: integer("rating"),
    notes: text("notes"),
    // Distinct from `notes`: that field is presented to users as private,
    // so the friends activity feed reads this instead rather than exposing
    // notes people wrote assuming no one else would see them.
    publicComment: text("public_comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.festivalId] })]
);

// ── Friendships ─────────────────────────────────────────
export const friendships = pgTable(
  "friendships",
  {
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // 'pending' | 'accepted'
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.requesterId, t.addresseeId] }),
    index("friendships_addressee_status_idx").on(t.addresseeId, t.status),
  ]
);

// ── Rate Limiting ──────────────────────────────────────
// One row per (identifier, action, window_start) bucket, incremented
// atomically via `INSERT ... ON CONFLICT DO UPDATE SET count = count + 1` —
// see rate-limit.ts and migration 1787751943533 for why this replaced a
// sliding-window log table (the count-then-insert there raced under
// concurrent requests).
export const rateLimitCounters = pgTable(
  "rate_limit_counters",
  {
    identifier: text("identifier").notNull(),
    action: text("action").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.identifier, t.action, t.windowStart] }),
  ]
);

// ── Cron Runs (history for the /admin dashboard) ───────
// One row per Vercel Cron run, written by recordCronRun (cron-runs-core.ts).
// Inserted as 'running' when the job starts; a run killed at maxDuration
// keeps finishedAt null. Rows older than CRON_RUN_RETENTION_DAYS are pruned
// by each new run.
export const cronRuns = pgTable(
  "cron_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    job: text("job").notNull(), // "import-pf-agenda" | "daily-maintenance"
    status: text("status").notNull().default("running"), // "running" | "ok" | "partial" | "error"
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    summary: text("summary"), // JSON.stringify'd route response
    error: text("error"),
  },
  (t) => [
    index("cron_runs_job_started_at_idx").on(t.job, sql`${t.startedAt} DESC`),
  ]
);

// ── Sticker Scans (QR codes on the printed stickers) ───
// One row per sticker per UTC day, counted by the sticker links (src/lib/stickers.ts)
// and shown on /admin. Holds nothing about who scanned.
export const stickerScans = pgTable(
  "sticker_scans",
  {
    sticker: text("sticker").notNull(), // StickerId
    scanDate: date("scan_date").notNull(), // YYYY-MM-DD
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.sticker, t.scanDate] })]
);

// ── User Festival Artist Ratings (per-festival performance) ─
export const userFestivalArtistRatings = pgTable(
  "user_festival_artist_ratings",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    rating: real("rating"), // half points, 0.5..5
    notes: text("notes"),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.festivalId, t.artistId] }),
    // migrateRatingsToMembers (b2b-split.ts) filters by festivalId + artistId
    // without userId, which can't use a leftmost prefix of the PK above.
    index("user_festival_artist_ratings_festival_artist_idx").on(t.festivalId, t.artistId),
  ]
);

// ── Want to see (upcoming-festival lineup picks) ────────
// Deliberately a separate table from userFestivalArtistRatings rather than a
// column on it: every row in that table is treated as "seen" throughout the
// app (getArtistSeenCounts, Top DJs, Insights) — adding a want-to-see column
// there would either need a matching "seen" backfill everywhere or silently
// count unattended picks as seen artists. A dedicated table sidesteps that.
export const userArtistWantToSee = pgTable(
  "user_artist_want_to_see",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.festivalId, t.artistId] })]
);

// ── Artist Follows ──────────────────────────────────────
// A user follows an artist to see that artist's upcoming festivals (from our
// own festival_artists lineups, whatever source the festival came from) on
// /following. Visible to the user's accepted friends, never public.
export const userArtistFollows = pgTable(
  "user_artist_follows",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.artistId] }),
    index("user_artist_follows_artist_id_idx").on(t.artistId),
    index("user_artist_follows_user_created_idx").on(t.userId, sql`${t.createdAt} DESC`),
  ]
);

// ── Genres ─────────────────────────────────────────────
export const genres = pgTable("genres", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
});

// ── Artist Genres (many-to-many join table) ────────────
export const artistGenres = pgTable(
  "artist_genres",
  {
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    genreId: uuid("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.artistId, t.genreId] }),
    index("artist_genres_genre_id_idx").on(t.genreId),
  ]
);

// ── Festival Genres (many-to-many join table) ──────────
export const festivalGenres = pgTable(
  "festival_genres",
  {
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    genreId: uuid("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.festivalId, t.genreId] }),
    index("festival_genres_genre_id_idx").on(t.genreId),
  ]
);

// ── B2B Sets (grouped artists from split B2B imports) ──
export const festivalB2bSets = pgTable("festival_b2b_sets", {
  id: uuid("id").defaultRandom().primaryKey(),
  festivalId: text("festival_id")
    .notNull()
    .references(() => festivals.id, { onDelete: "cascade" }),
  originalArtistName: text("original_artist_name").notNull(),
}, (t) => [
  index("festival_b2b_sets_festival_id_idx").on(t.festivalId),
]);

// A user's rating of one B2B set. Each set keeps its own, so two sets sharing a member (Armin b2b
// Deep Dish, Armin b2b Funk Tribu) don't share a rating; a member's per-festival rating in
// user_festival_artist_ratings is worked out from these (src/db/actions/rate-b2b-set.ts).
export const userB2bSetRatings = pgTable(
  "user_b2b_set_ratings",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    b2bSetId: uuid("b2b_set_id").notNull().references(() => festivalB2bSets.id, { onDelete: "cascade" }),
    rating: real("rating").notNull(), // half points, 0.5..5
  },
  (t) => [primaryKey({ columns: [t.userId, t.b2bSetId] }), index("user_b2b_set_ratings_set_idx").on(t.b2bSetId)]
);

export const festivalB2bSetMembers = pgTable(
  "festival_b2b_set_members",
  {
    b2bSetId: uuid("b2b_set_id")
      .notNull()
      .references(() => festivalB2bSets.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.b2bSetId, t.artistId] }),
    index("festival_b2b_set_members_artist_id_idx").on(t.artistId),
  ]
);

// ── Festival Timetable Slots ───────────────────────────
export const festivalTimetableSlots = pgTable(
  "festival_timetable_slots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    stageName: text("stage_name").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    stageOrder: integer("stage_order").notNull(),
    slotOrder: integer("slot_order").notNull(),
    // ISO date this slot actually falls on. Needed once a multi-day festival's
    // per-day rows are merged into one: startTime/endTime are bare "HH:MM"
    // with no date, so two days reusing the same stage name at overlapping
    // clock times (e.g. Partyflock's "Area A" on both Fri and Sat) are
    // indistinguishable without this. Defaults to the source festival's own
    // `date` for slots imported before this column existed or before a merge.
    slotDate: text("slot_date").notNull(),
  },
  (t) => [
    index("festival_timetable_slots_festival_id_idx").on(t.festivalId),
    uniqueIndex("festival_timetable_slots_unique_idx").on(
      t.festivalId,
      t.artistId,
      t.stageName,
      t.startTime,
      t.endTime,
      t.slotDate,
    ),
  ]
);

// ── Lineup exclusions (admin removals / merges that survive re-imports) ─
// name_key is the accent- and punctuation-folded artist name (see
// src/lib/lineup-name.ts); replaced_by_name is the artist to use instead, or
// null when the artist was simply removed from the lineup.
export const festivalLineupExclusions = pgTable(
  "festival_lineup_exclusions",
  {
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    nameKey: text("name_key").notNull(),
    replacedByName: text("replaced_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.festivalId, t.nameKey] })]
);

// ── User Artist Global (overall artist ratings & notes) ─
export const userArtistGlobal = pgTable(
  "user_artist_global",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    rating: real("rating"), // half points, 0.5..5
    notes: text("notes"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.artistId] })]
);
