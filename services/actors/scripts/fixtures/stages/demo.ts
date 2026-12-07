/**
 * Stage `demo` (boards-cast plan, MC-stage and L5): spawns `../../demo-seed.ts` unchanged, with
 * this process's environment and arguments, then spreads the rows it stamped at apply time over
 * the year the fixture claims (`settleDates`, FR-9). `demo-seed.ts` dates from the wall clock
 * (L21), so `CELLAR_FIXTURE_TODAY` does not reach it.
 *
 *   bun run dev:fixture demo        # from the worktree root; sets the env vars FR-4 needs
 *
 * ## Direct writes
 *
 * `settleDates` writes Postgres directly, with triggers off for its own transaction
 * (`session_replication_role = replica`): `item_reviews` has a BEFORE UPDATE trigger that sets
 * `updated_at = now()`, so a plain backdating update leaves "Your rating · <today>" on every item.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { env } from "../lib/api.ts";
import { db, runStage, sql } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "demo",
  line: "the demo dataset: four accounts, cellars, ratings, a year of logs, tier lists, recipes",
  users: [
    { key: "me", email: "test@test.com" },
    { key: "test2", email: "test2@test.com" },
    { key: "maya", email: "maya.chen@demo.test" },
    { key: "omar", email: "omar.haddad@demo.test" },
  ],
} as const satisfies StageInfo;

const SEED = fileURLToPath(new URL("../../demo-seed.ts", import.meta.url));

/** The main account's rows spread over a year; everyone else's over the last 60 days (L19). */
export const MAIN_EMAIL = "test@test.com";
export const MAIN_SPAN_DAYS = 365;
export const FRIEND_SPAN_DAYS = 60;

/** The day `settleDates` counts back from: the fixture's today, but never later than now. */
export const settleAnchor = (today: Date, now: number = Date.now()): Date =>
  today.getTime() > now ? new Date(now) : today;

type Sql = ReturnType<typeof sql>;

/** A row's day: 1..span days before `today` (UTC), at 11:00–19:59, hashed from its id. */
const dayFor = (id: Sql, owner: Sql, today: string): Sql => sql`(
  date_trunc('day', ${today}::timestamptz at time zone 'UTC') at time zone 'UTC'
    - make_interval(days => 1 + abs(hashtext(${id}::text)) % (case when ${owner} = (select id from "user" where email = ${MAIN_EMAIL}) then ${MAIN_SPAN_DAYS - 1}::int else ${FRIEND_SPAN_DAYS - 1}::int end))
    + make_interval(hours => 11 + abs(hashtext(${id}::text || ':h')) % 9, mins => abs(hashtext(${id}::text || ':m')) % 60)
)`;

/**
 * FR-9: every rating, tier-list entry, list and list edit stamped at apply time (at or after
 * `since`) moves to a day in the past: up to a year back for the main account, up to 60 days for
 * a friend, never today or later (L21). The day is hashed from the row id, so two applies give the
 * same dates. A rating the stage backdated itself keeps its day, and gets its `updated_at` (which
 * the trigger reset) back. A list's `content_updated_at`, which the Lists card shows, becomes its
 * newest entry's day, and its history rows sit on that day, in order. "Today" is the fixture's
 * day (`CELLAR_FIXTURE_TODAY`, L33), so a board-day apply settles around the boards' date.
 */
export async function settleDates(
  since: Date,
  today: Date = env().today,
): Promise<void> {
  const at = since.toISOString();
  const day = settleAnchor(today).toISOString();
  await db().transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(sql`
      update item_reviews r set created_at = d.at, updated_at = d.at
        from (select id, ${dayFor(sql`id`, sql`user_id`, day)} at
                from item_reviews where created_at >= ${at}::timestamptz) d
       where r.id = d.id
    `);
    await tx.execute(sql`
      update item_reviews set updated_at = created_at
       where updated_at >= ${at}::timestamptz and created_at < ${at}::timestamptz
    `);
    await tx.execute(sql`
      update tier_list_items i set created_at = d.at, updated_at = d.at
        from (select i.id, ${dayFor(sql`i.id`, sql`t.created_by_id`, day)} at
                from tier_list_items i join tier_lists t on t.id = i.tier_list_id
               where i.created_at >= ${at}::timestamptz) d
       where i.id = d.id
    `);
    await tx.execute(sql`
      with touched as (
        select t.id,
               (select max(created_at) from tier_list_items where tier_list_id = t.id) newest,
               (select min(created_at) from tier_list_items where tier_list_id = t.id) oldest
          from tier_lists t
         where t.created_at >= ${at}::timestamptz or t.content_updated_at >= ${at}::timestamptz
      )
      update tier_lists t
         set created_at = case when t.created_at >= ${at}::timestamptz
                               then coalesce(x.oldest - interval '1 day', ${dayFor(sql`t.id`, sql`t.created_by_id`, day)})
                               else t.created_at end,
             content_updated_at = coalesce(x.newest, ${dayFor(sql`t.id`, sql`t.created_by_id`, day)}),
             updated_at = coalesce(x.newest, ${dayFor(sql`t.id`, sql`t.created_by_id`, day)})
        from touched x
       where t.id = x.id
    `);
    await tx.execute(sql`
      update tier_list_history h
         set created_at = t.content_updated_at
               - make_interval(mins => (select max(seq) from tier_list_history where tier_list_id = t.id) - h.seq)
        from tier_lists t
       where t.id = h.tier_list_id and h.created_at >= ${at}::timestamptz
    `);
  });
}

async function main(): Promise<void> {
  const since = new Date(Date.now() - 1000);
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [SEED, ...process.argv.slice(2)], {
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (c) => resolve(c ?? 1));
  });
  if (code !== 0) {
    process.exitCode = code;
    return;
  }
  await runStage("demo", () => settleDates(since));
}

if (import.meta.main) await main();
