-- Scans of the printed stickers' QR codes, shown on /admin. Each sticker opens its own path
-- (/rate, /rave; see src/lib/stickers.ts), which adds one here and redirects to the home page.
-- One row per sticker per UTC day: a count and nothing about who scanned.

-- Up Migration

CREATE TABLE "sticker_scans" (
  "sticker" text NOT NULL,
  "scan_date" date NOT NULL,
  "count" integer NOT NULL DEFAULT 0,
  PRIMARY KEY ("sticker", "scan_date")
);

-- Down Migration

DROP TABLE IF EXISTS "sticker_scans";
