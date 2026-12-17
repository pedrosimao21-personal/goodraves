import { runFestivalFlyerMirror } from "../src/db/actions/festival-flyer-mirror-core";

/**
 * Makes our own R2 copy (800 px and 400 px wide WebP) of festival flyers that have none yet, upcoming
 * festivals first, with a pause between flyers. Run it again to continue; flyers already copied are skipped.
 *
 *   node --env-file=.env.local node_modules/tsx/dist/cli.mjs scripts/mirror-festival-flyers.ts --limit 50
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
  console.log(JSON.stringify(await runFestivalFlyerMirror({ limit, deadlineMs: minutes * MS_PER_MINUTE })));
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
