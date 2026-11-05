-- Our own copy of each artist photo, kept in the R2 bucket (served from img.goodraves.com).
--
-- Artist photos were linked straight from Resident Advisor and Spotify: a removed file showed as a
-- broken image, a 312x210 RA thumbnail looked blurry on a big card, and every view went through
-- Vercel's image optimiser, which has a monthly quota. `image_url` stays the original (it is what an
-- admin or the RA/Spotify jobs set); the copy is a 512 px and a 128 px WebP.
--
-- `mirrored_image_url` is the 512 px copy (the 128 px one is the same name ending -128.webp).
-- `mirrored_from` is the `image_url` it was made from: when `image_url` changes the copy no longer
-- matches and stops being shown until it is remade. `image_mirror_failed_at` paces retries.

-- Up Migration

ALTER TABLE "artists"
  ADD COLUMN "mirrored_image_url" text,
  ADD COLUMN "mirrored_from" text,
  ADD COLUMN "image_mirrored_at" timestamptz,
  ADD COLUMN "image_mirror_failed_at" timestamptz;

-- Down Migration

ALTER TABLE "artists"
  DROP COLUMN "image_mirror_failed_at",
  DROP COLUMN "image_mirrored_at",
  DROP COLUMN "mirrored_from",
  DROP COLUMN "mirrored_image_url";
