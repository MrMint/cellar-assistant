/**
 * FR-9 on an applied database: after `bun run dev:fixture full`, no rating, tier-list entry, list
 * or list edit is dated today or later; the main account's ratings span most of a year and the
 * friends' sit in the last 60 days (W-5). Runs only under CELLAR_FIXTURE_LIVE_TEST=1, against the
 * database DATABASE_URL names (this worktree's:
 * `postgres://cellar:cellar@127.0.0.1:<POSTGRES_PORT>/cellar`); it only reads.
 */
import { createDb } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import { MAIN_EMAIL } from "../stages/demo.ts";

const URL = process.env.DATABASE_URL;
const db =
  process.env.CELLAR_FIXTURE_LIVE_TEST !== "1" ||
  URL === undefined ||
  URL === ""
    ? undefined
    : createDb(URL);
afterAll(async () => {
  if (db !== undefined) await db.$client.end();
});

const one = async (
  q: ReturnType<typeof sql>,
): Promise<Record<string, unknown>> =>
  ((await db?.execute<Record<string, unknown>>(q))?.rows[0] ?? {}) as Record<
    string,
    unknown
  >;

describe.skipIf(db === undefined)(
  "an applied fixture's dates (FR-9, W-5)",
  () => {
    it("dates no rating, list entry, list or list edit today or later", async () => {
      const today = sql`date_trunc('day', now())`;
      const row = await one(sql`
      select
        (select count(*) from item_reviews where updated_at >= ${today} or created_at >= ${today})::int reviews,
        (select count(*) from tier_list_items where created_at >= ${today})::int entries,
        (select count(*) from tier_lists where content_updated_at >= ${today})::int lists,
        (select count(*) from tier_list_history where created_at >= ${today})::int edits
    `);
      expect(row).toEqual({ reviews: 0, entries: 0, lists: 0, edits: 0 });
    });

    it("spreads the main account's ratings over the year and the friends' over 60 days", async () => {
      const row = await one(sql`
      select
        extract(day from max(r.updated_at) filter (where u.email = ${MAIN_EMAIL}) - min(r.updated_at) filter (where u.email = ${MAIN_EMAIL})) main_span,
        min(r.created_at) filter (where u.email <> ${MAIN_EMAIL} and r.created_at >= now() - interval '61 days') is not null friends_recent,
        count(distinct r.updated_at::date) filter (where u.email = ${MAIN_EMAIL}) main_days
        from item_reviews r join "user" u on u.id = r.user_id
    `);
      expect(Number(row.main_span)).toBeGreaterThan(300);
      expect(Number(row.main_days)).toBeGreaterThan(100);
      expect(row.friends_recent).toBe(true);
    });
  },
);
