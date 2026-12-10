/**
 * The flavour-profile backfill (decisions build, part F.4, L44): queue
 * `FlavourProfileActor.compute` for every catalogue item with no profile at
 * the current lexicon version.
 *
 *   bun run --filter @cellar-assistant/actors flavour:backfill [--dry-run]
 *       [--limit N] [--max-usd X] [--interval-ms MS]
 *
 * - `--dry-run` counts the stale items per type and the estimated spend, and
 *   enqueues nothing. It needs no key and makes no model call.
 * - `--limit N` schedules at most N items; `--max-usd X` stops before the
 *   estimated spend would pass X dollars. Both stop early and say so.
 * - `--interval-ms` spaces the deliveries (default 2000), so the outbox
 *   drains them at a bounded rate; nothing runs inline here.
 *
 * Idempotent: an item already at the current lexicon version is never
 * counted, an item with a `compute` already pending is not queued twice, and
 * `compute` itself skips a current row before any model call. So a rerun —
 * after a `--limit`, an interruption, or a lexicon bump — picks up exactly
 * what is left. A lexicon version change is picked up by running this by
 * hand, never at boot (L44).
 *
 * The deliveries run as `system`, so only the `flavour_profile_decision`
 * global $ cap applies (L28); with `GOOGLE_AI_API_KEY` unset each ends
 * `unconfigured` and writes nothing. Run it where `DATABASE_URL` reaches the
 * actors' database — inside the actors container, like `operator.ts`.
 */
import { parseArgs } from "node:util";
import { enqueueFlavourBackfill } from "../src/actors/flavour-profile-actor.ts";
import { actorDb, closeActorDb } from "../src/lib/db.ts";

const numberOption = (
  name: string,
  value: string | undefined,
): number | undefined => {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`--${name} must be a non-negative number, not "${value}"`);
  }
  return parsed;
};

const main = async (): Promise<void> => {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      limit: { type: "string" },
      "max-usd": { type: "string" },
      "interval-ms": { type: "string" },
    },
    strict: true,
  });
  const result = await enqueueFlavourBackfill(actorDb(), {
    dryRun: values["dry-run"],
    limit: numberOption("limit", values.limit),
    maxUsd: numberOption("max-usd", values["max-usd"]),
    intervalMs: numberOption("interval-ms", values["interval-ms"]),
  });
  const verb = result.dryRun ? "would schedule" : "scheduled";
  console.log(
    `flavour backfill: ${result.stale} stale item(s) ` +
      `(${Object.entries(result.staleByType)
        .map(([type, count]) => `${type} ${count}`)
        .join(", ")}); ${verb} ${result.scheduled}, ` +
      `estimated $${result.estimatedUsd.toFixed(4)}` +
      (result.stoppedBy === null ? "" : `; stopped by --${result.stoppedBy}`),
  );
};

try {
  await main();
} finally {
  await closeActorDb();
}
