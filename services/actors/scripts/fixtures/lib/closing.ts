/**
 * Keeps Lake House Fridge's beers as near their last good day as they were on the fixture's day.
 *
 * Drink tonight picks by the server's clock, which nobody stops, so a canning date fixed on the
 * boards' day runs out: Tree House Julius, canned 25 days before it, is past its date by the middle
 * of January. The `where` stage renews them, and so does each restore of a snapshot that had that
 * stage, since a snapshot is kept for as long as the fixtures are the same.
 *
 * Only the canning dates move. The browser's clock is the boards' day, so a bottle bought or opened
 * on a later one would be from its future.
 */
import { BOTTLES, ITEMS } from "../../demo-seed-data.ts";

export const CLOSING_CELLAR = "Lake House Fridge";

/** The seed's beers with a canning date, and how many days old it is to be. */
export const CLOSING: readonly {
  readonly name: string;
  readonly days: number;
}[] = BOTTLES.flatMap((b) => {
  if (b.cellar !== "lake" || b.packaged === undefined) return [];
  const name = ITEMS.find((i) => i.key === b.item)?.name;
  if (name === undefined) throw new Error(`no item ${b.item}`);
  return [{ name, days: b.packaged }];
});

/** Each beer's canning date as of `now`'s calendar day here. */
export const closingDates = (
  now: Date = new Date(),
): readonly { readonly name: string; readonly packaged_on: string }[] =>
  CLOSING.map(({ name, days }) => ({
    name,
    packaged_on: new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - days),
    )
      .toISOString()
      .slice(0, 10),
  }));

/** `query` is a `pg` client's or pool's own. Says how many bottles it renewed. */
export async function renewClosing(
  query: (
    text: string,
    values: unknown[],
  ) => Promise<{ readonly rowCount: number | null }>,
  now: Date = new Date(),
): Promise<number> {
  const { rowCount } = await query(
    `update cellar_items ci
     set packaged_on = r.packaged_on
     from jsonb_to_recordset($1::jsonb) as r(name text, packaged_on date)
     join beers b on b.name = r.name
     where ci.beer_id = b.id and ci.open_at is null and ci.packaged_on is not null
       and ci.cellar_id in (
         select c.id from cellars c join "user" u on u.id = c.created_by_id
         where c.name = $2 and u.email = 'test@test.com')`,
    [JSON.stringify(closingDates(now)), CLOSING_CELLAR],
  );
  return rowCount ?? 0;
}
