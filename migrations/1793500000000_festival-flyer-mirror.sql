-- Our own copy of each festival flyer in the R2 bucket (served from img.goodraves.com), like the
-- artist photo copies (migration 1793400000000).
--
-- Flyers went through Vercel's image optimiser, whose free 5,000 transformations a month ran out: new
-- flyers then failed to load (HTTP 402). The originals are also large (about 500 KB, up to 2 MB). The
-- copy is an 800 px and a 400 px wide WebP. `image_url` stays the original.
--
-- `mirrored_image_url` is the 800 px copy (the 400 px one is the same name ending -400.webp).
-- `mirrored_from` is the `image_url` it was made from: when `image_url` changes the copy no longer
-- matches and stops being shown until it is remade. `image_mirror_failed_at` paces retries.

-- Up Migration

ALTER TABLE "festivals"
  ADD COLUMN "mirrored_image_url" text,
  ADD COLUMN "mirrored_from" text,
  ADD COLUMN "image_mirrored_at" timestamptz,
  ADD COLUMN "image_mirror_failed_at" timestamptz;

-- Down Migration

ALTER TABLE "festivals"
  DROP COLUMN "image_mirror_failed_at",
  DROP COLUMN "image_mirrored_at",
  DROP COLUMN "mirrored_from",
  DROP COLUMN "mirrored_image_url";
