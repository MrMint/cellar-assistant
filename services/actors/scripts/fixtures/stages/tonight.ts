/**
 * Stage `tonight` (qa2 PR 2, Drink-tonight): who said "Not tonight" to what, on test@test.com.
 * - `--left <n>`: everything in Lake House Fridge is put away for the night but the last `n` of
 *   {@link TONIGHT_LAST}, the board's own (`two`, `home-one`). 0 is `done` and `home-skipped`:
 *   every cellar's drinks, since a cellar with nothing left shows the other cellars' picks.
 * - `--nothing`: a Home Cellar with bottles and no reason to open one (`nothing-fits`): sealed
 *   spirits, which don't age, never rated.
 *
 * The skips are written to Postgres directly: `skipTonight` lasts until five the next morning, so
 * a snapshot restored a day later would have none. These last until {@link SKIPPED_UNTIL}. The
 * drinks and bottles go through the API.
 */
import { ITEMS } from "../../demo-seed-data.ts";
import { daysAgo, fixtureId, gql, isoDate, run } from "../lib/api.ts";
import { ownCellar } from "../lib/boards-seed.ts";
import { db, exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import {
  cellarNamed,
  inCatalog,
  MANY_EMAIL,
  manyItemId,
} from "../lib/many-seed.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "tonight",
  line: "Drink tonight's edges: all but --left <n> of Lake House Fridge put away, or --nothing worth opening",
  users: [{ key: "me", email: MANY_EMAIL }],
} as const satisfies StageInfo;

/** The board's last two picks at Lake House Fridge, in the order they go. */
export const TONIGHT_LAST = [
  "Tree House Julius",
  "3 Floyds Zombie Dust",
] as const;

export const SKIPPED_UNTIL = "2099-01-01T11:00:00Z";

/** `--nothing`'s bottles: spirits of the cast, by key. */
export const TONIGHT_NOTHING = [
  "s_hendricks",
  "s_plantation",
  "s_rittenhouse",
  "s_vida",
] as const;

/** `--left <n>`, 0 to 2. */
export function leftOf(argv: readonly string[]): number {
  const at = argv.indexOf("--left");
  const left = Number(at < 0 ? Number.NaN : argv[at + 1]);
  if (!Number.isInteger(left) || left < 0 || left > TONIGHT_LAST.length)
    throw new Error(`--left takes 0 to ${TONIGHT_LAST.length}`);
  return left;
}

const ADD_ITEM_TO_CELLAR = gql`
  mutation FixtureTonightAddItemToCellar($cellarId: ID!, $input: AddCellarItemInput!) {
    addItemToCellar(cellarId: $cellarId, input: $input) {
      __typename
      ... on CellarItem { id }
      ... on Error { message }
    }
  }
`;

async function nothing(): Promise<void> {
  const home = await cellarNamed("Home Cellar");
  const items = TONIGHT_NOTHING.map((key) => {
    const item = ITEMS.find((i) => i.key === key);
    if (item === undefined) throw new Error(`the cast has no ${key}`);
    return item;
  });
  await inCatalog(items);
  for (const item of items) {
    const id = fixtureId(`tonight-bottle:${item.key}`);
    if (await exists(sql`select 1 from cellar_items where id = ${id}::uuid`))
      continue;
    await run(
      MANY_EMAIL,
      ADD_ITEM_TO_CELLAR,
      {
        cellarId: home,
        input: {
          cellarItemId: id,
          item: { id: manyItemId(item.key), type: item.type },
          sourceType: "manual",
          acquiredOn: isoDate(daysAgo(30)),
        },
      },
      "CellarItem",
    );
  }
  console.log(`[tonight] ${items.length} sealed spirits, none rated`);
}

async function skipAllBut(left: number): Promise<void> {
  const me = await userIdFor(MANY_EMAIL, "run `bun run dev:seed` first");
  const lake = await ownCellar(me, "Lake House Fridge");
  const kept = TONIGHT_LAST.slice(TONIGHT_LAST.length - left);
  await db().execute(sql`
    insert into drink_tonight_skips (user_id, item_type, item_id, until)
    select distinct ${me}::uuid, ci.type::item_type,
           coalesce(ci.beer_id, ci.wine_id, ci.spirit_id, ci.coffee_id, ci.sake_id, ci.tea_id),
           ${SKIPPED_UNTIL}::timestamptz
    from cellar_items ci
    left join beers b on b.id = ci.beer_id
    where (${left === 0} or ci.cellar_id = ${lake}::uuid) and ci.empty_at is null
      and (b.name is null or not (b.name = any(array[${sql.join(
        kept.map((name) => sql`${name}`),
        sql`, `,
      )}]::text[])))
    on conflict (user_id, item_type, item_id) do update set until = excluded.until
  `);
  const row = await one<{ skipped: number; left: number }>(sql`
    select (select count(*)::int from drink_tonight_skips where user_id = ${me}::uuid) as skipped,
           (select count(distinct b.name)::int from cellar_items ci join beers b on b.id = ci.beer_id
            where ci.cellar_id = ${lake}::uuid and ci.empty_at is null
              and not exists (select 1 from drink_tonight_skips s
                              where s.user_id = ${me}::uuid and s.item_id = b.id)) as left
  `);
  if (row?.left !== left)
    throw new Error(
      `${row?.left} drinks left at Lake House Fridge, not ${left}`,
    );
  console.log(`[tonight] ${row.skipped} put away, ${left} left`);
}

async function main(): Promise<void> {
  if (process.argv.includes("--nothing")) await nothing();
  else await skipAllBut(leftOf(process.argv));
}

if (import.meta.main) await runStage("tonight", main);
