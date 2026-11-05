import { runArtistPhotoMirror } from "../src/db/actions/artist-photo-mirror-core";

/**
 * Makes our own R2 copy (512 px and 128 px WebP) of artist photos that have none yet, gently: a pause
 * between photos. Run it again to continue; photos already copied are skipped.
 *
 *   node --env-file=.env.local node_modules/tsx/dist/cli.mjs scripts/mirror-artist-photos.ts --limit 50
 *   ... --name "Armin"        only artists whose name contains this
 *   ... --minutes 20          stop after this long (default 10)
 */
const DEFAULT_LIMIT = 50;
const DEFAULT_MINUTES = 10;
const MS_PER_MINUTE = 60_000;

function readArg(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

async function main() {
  const limit = Number(readArg("limit") ?? DEFAULT_LIMIT);
  const minutes = Number(readArg("minutes") ?? DEFAULT_MINUTES);
  const summary = await runArtistPhotoMirror({ limit, deadlineMs: minutes * MS_PER_MINUTE, nameFilter: readArg("name") });
  console.log(JSON.stringify(summary));
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
