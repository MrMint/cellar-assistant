/**
 * Drink soon on the Cellars index (RA-18 (4), CEL-1, WALK-5): the viewer's
 * bottles past or near the end of their window, read from the server's own
 * list (`me.drinkSoon`: opened bottles past their style's open life, most
 * overdue first, then sealed ones whose window closes within three months,
 * soonest first). Owner-only on the server: nobody else's bottle is in it.
 *
 * Each row is a page row to the bottle page (RA-17 (8), WALK-6): nothing on
 * it opens, pours or changes the bottle.
 *
 * The model is pure (the caller passes `today`), so `cellars-index.test.tsx`
 * reads every line without a page.
 */
import {
  type ApiItemType,
  cellarItemHref,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import { formatSpan } from "@/components/home/drink-soon";
import { graphql, type ResultOf } from "@/lib/api/graphql";
import { formatItemVintage } from "@/utilities";
import { displayItemName } from "@/utilities/smart-title-case";

/** The index's panel: three rows at most (Cellars-Shelves `index`). */
export const DRINK_SOON_PANEL_ROWS = 3;
/** The See all page: the most one page of `me.drinkSoon` holds. */
export const DRINK_SOON_PAGE_ROWS = 100;

export const CellarsDrinkSoonQuery = graphql(`
  query CellarsDrinkSoon($first: Int!) {
    me {
      __typename
      id
      drinkSoon(first: $first) {
        totalCount
        edges {
          node {
            reason
            urgency
            openDays
            openLifeFromDays
            openLifeUntilDays
            window {
              until
              untilSource
            }
            bottle {
              __typename
              id
              cellarId
              displayImage {
                __typename
                id
                placeholder
                file {
                  __typename
                  id
                  url
                }
              }
              item {
                __typename
                id
                type
                name
                ... on Wine {
                  vintage
                }
              }
            }
          }
        }
      }
    }
  }
`);

/** One row of the panel, as it draws. */
export type SoonRow = {
  readonly id: string;
  readonly href: string;
  readonly type: ApiItemType;
  /** "2019 Barbera d'Alba": the vintage leads a wine's name. */
  readonly title: string;
  readonly photoUrl: string | null;
  readonly placeholder: string | null;
  /** "Sealed · ended Jan 2011", "Open 12 days · keeps 3–5 days". */
  readonly meta: string;
};

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** The kit's `dateFact`: "Jan" this year, "Jan 2027" any other. */
const monthYear = (date: string, today: string): string => {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? date.slice(0, 7);
  return today.slice(0, 4) === date.slice(0, 4)
    ? month
    : `${month} ${date.slice(0, 4)}`;
};

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

type RowNode = NonNullable<
  ResultOf<typeof CellarsDrinkSoonQuery>["me"]
>["drinkSoon"]["edges"][number]["node"];

const isApiItemType = (value: string): value is ApiItemType =>
  (ITEM_TYPES as readonly string[]).includes(value);

/** The row's second line, or null for a row with nothing to say why. */
const metaLine = (node: RowNode, today: string): string | null => {
  if (node.reason === "OPENED") {
    const open =
      node.openDays === null || node.openDays === undefined
        ? "Open"
        : `Open ${plural(node.openDays, "day", "days")}`;
    const from = node.openLifeFromDays;
    const until = node.openLifeUntilDays;
    return from === null ||
      from === undefined ||
      until === null ||
      until === undefined
      ? open
      : `${open} · keeps ${formatSpan({ minDays: from, maxDays: until, label: "" })}`;
  }
  const date = node.window?.until as string | null | undefined;
  if (date === null || date === undefined) return null;
  if (node.window?.untilSource === "USER") {
    return `Sealed · your date: drink by ${monthYear(date, today)}`;
  }
  const ends = node.urgency === "PAST" ? "ended" : "ends";
  return `Sealed · ${ends} ${monthYear(date, today)}`;
};

/**
 * `me.drinkSoon` nodes → the rows, in the server's order. A row whose item
 * is gone or of no known kind, or which has no reason to show, is dropped.
 * `today` is the viewer's day, "YYYY-MM-DD".
 */
export const soonRowsFromNodes = (
  nodes: readonly RowNode[],
  today: string,
): SoonRow[] =>
  nodes.flatMap((node): SoonRow[] => {
    const item = node.bottle.item;
    if (item === null || item === undefined || !isApiItemType(item.type)) {
      return [];
    }
    const meta = metaLine(node, today);
    if (meta === null) return [];
    const name = displayItemName(item.name);
    const vintage =
      item.__typename === "Wine"
        ? formatItemVintage("WINE", item.vintage)
        : undefined;
    return [
      {
        id: node.bottle.id,
        href: cellarItemHref(node.bottle.cellarId, item.type, node.bottle.id),
        type: item.type,
        title: vintage ? `${vintage} ${name}` : name,
        photoUrl: node.bottle.displayImage?.file.url ?? null,
        placeholder: node.bottle.displayImage?.placeholder ?? null,
        meta,
      },
    ];
  });

/** The row's name for a screen reader: "Name, Sealed · ended Jan 2011". */
export const soonRowLabel = (row: Pick<SoonRow, "title" | "meta">): string =>
  `${row.title}, ${row.meta}`;

/** See all's name (Cellars-Shelves a11y table): "See all 79 to drink soon". */
export const seeAllLabel = (total: number): string =>
  `See all ${total} to drink soon`;
