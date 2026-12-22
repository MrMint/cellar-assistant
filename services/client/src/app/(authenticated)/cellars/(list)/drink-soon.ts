/**
 * Drink soon on the Cellars index (RA-18 (4), CEL-1, WALK-5): the viewer's
 * sealed bottles whose window has ended or closes within three months, what
 * is due now first (CELLAR-29), read from the server's own list (`me.drinkSoon`, which
 * lists the opened bottles past their style's open life first). The opened
 * ones stay Home's: "past-its-best bottles still lead Home's Open rail"
 * (RA-18 (4)), and the board's rows are all sealed. Owner-only on the
 * server: nobody else's bottle is in it.
 *
 * Each row is a page row to the bottle page (RA-17 (8), WALK-6): nothing on
 * it opens, pours or changes the bottle.
 *
 * The model is pure (the caller passes `today`), so `cellars-index.test.tsx`
 * reads every line without a page.
 */
import { bottlePhotoOf } from "@/components/cellar/bottle-photo";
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
/**
 * How many rows the index and See all read: the most one page holds, since
 * the opened rows come first and only the sealed ones after them are drawn.
 */
export const DRINK_SOON_READ = 100;

export const CellarsDrinkSoonQuery = graphql(`
  query CellarsDrinkSoon($first: Int!, $after: String) {
    me {
      __typename
      id
      drinkSoon(first: $first, after: $after) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            reason
            urgency
            openDays
            openLifeFromDays
            openLifeUntilDays
            typicalFor
            window {
              until
              untilSource
            }
            bottle {
              __typename
              id
              cellarId
              location
              cellar {
                __typename
                id
                name
              }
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
                images(first: 1) {
                  edges {
                    node {
                      __typename
                      id
                      placeholder
                      file {
                        __typename
                        id
                        url
                      }
                    }
                  }
                }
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

/**
 * Every node: the server lists the longest overdue first, so what is due now
 * can be past the first page. Five pages at most.
 */
export const readDrinkSoonNodes = async (
  read: (
    after: string | null,
  ) => Promise<ResultOf<typeof CellarsDrinkSoonQuery> | null | undefined>,
): Promise<RowNode[]> => {
  const nodes: RowNode[] = [];
  let after: string | null = null;
  for (let page = 0; page < 5; page++) {
    const connection: DrinkSoonConnection | undefined = (await read(after))?.me
      ?.drinkSoon;
    if (connection === undefined) break;
    nodes.push(...connection.edges.map((edge) => edge.node));
    after = connection.pageInfo.endCursor;
    if (!connection.pageInfo.hasNextPage || after === null) break;
  }
  return nodes;
};

/** The three groups, in the order they are drawn (CELLAR-29). */
export const SOON_GROUPS = [
  { due: "month", title: "This month" },
  { due: "next", title: "Next" },
  { due: "past", title: "Past its window" },
] as const;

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
  /** "Basement Racks · Rack C, row 8": the cellar, and the shelf if set. */
  readonly where: string;
  /** Bottles of the same item in the same cellar with the same dates. */
  readonly count: number;
  readonly due: (typeof SOON_GROUPS)[number]["due"];
  /** The end of the window, "YYYY-MM-DD"; none for an opened bottle. */
  readonly until: string | null;
  /** The end is the style's usual one, not the owner's date. */
  readonly typical: boolean;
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

type DrinkSoonConnection = NonNullable<
  ResultOf<typeof CellarsDrinkSoonQuery>["me"]
>["drinkSoon"];
type RowNode = DrinkSoonConnection["edges"][number]["node"];

const isApiItemType = (value: string): value is ApiItemType =>
  (ITEM_TYPES as readonly string[]).includes(value);

/** The row's second line, or null for a row with nothing to say why. */
const metaLine = (
  node: RowNode,
  today: string,
  opened: boolean,
): string | null => {
  if (node.reason === "OPENED" && opened) {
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
  if (node.reason !== "SEALED") return null;
  const date = node.window?.until;
  if (date === null || date === undefined) return null;
  if (node.window?.untilSource === "USER") {
    // VK-3: a date gone by never reads as one to come.
    return date < today
      ? `Sealed · your date was ${monthYear(date, today)}`
      : `Sealed · your date: drink by ${monthYear(date, today)}`;
  }
  // START-14, D29: a rule of thumb for the style, never a fact about the
  // bottle, so it says so, with its year.
  const best = `Sealed · usually best by ${monthYear(date, "")}`;
  return node.typicalFor ? `${best} for ${node.typicalFor}` : best;
};

const dueOf = (until: string | null, today: string): SoonRow["due"] => {
  const month = until?.slice(0, 7) ?? today.slice(0, 7);
  if (month === today.slice(0, 7)) return "month";
  return month < today.slice(0, 7) ? "past" : "next";
};

/** This month and Next soonest first; Past its window the latest first. */
const byDue = (a: SoonRow, b: SoonRow): number => {
  const group = (row: SoonRow) =>
    SOON_GROUPS.findIndex(({ due }) => due === row.due);
  if (a.due !== b.due) return group(a) - group(b);
  const order = (a.until ?? "").localeCompare(b.until ?? "");
  return a.due === "past" ? -order : order;
};

/**
 * `me.drinkSoon` nodes → the rows, what is due now first (CELLAR-29), with
 * the same item in the same cellar as one row (CELLAR-30). A row whose item
 * is gone or of no known kind, or which has no reason to show, is dropped,
 * and so is an opened bottle unless `opened` (Home's Open rail has those).
 * `today` is the viewer's day, "YYYY-MM-DD".
 */
export const soonRowsFromNodes = (
  nodes: readonly RowNode[],
  today: string,
  { opened = false }: { opened?: boolean } = {},
): SoonRow[] => {
  const rows = new Map<string, SoonRow & { readonly shelves: string[] }>();
  for (const node of nodes) {
    const item = node.bottle.item;
    if (item === null || item === undefined || !isApiItemType(item.type)) {
      continue;
    }
    const meta = metaLine(node, today, opened);
    if (meta === null) continue;
    const { cellar, cellarId, location } = node.bottle;
    const key = [cellarId, item.type, item.id, meta].join("|");
    const same = rows.get(key);
    const shelves = [...new Set([...(same?.shelves ?? []), location ?? ""])];
    const where = [cellar?.name ?? "", ...shelves].filter(Boolean).join(" · ");
    if (same !== undefined) {
      rows.set(key, { ...same, shelves, where, count: same.count + 1 });
      continue;
    }
    const until =
      node.reason === "SEALED" ? (node.window?.until ?? null) : null;
    const name = displayItemName(item.name);
    const photo = bottlePhotoOf(node.bottle);
    const vintage =
      item.__typename === "Wine"
        ? formatItemVintage("WINE", item.vintage)
        : undefined;
    rows.set(key, {
      id: node.bottle.id,
      href: cellarItemHref(cellarId, item.type, node.bottle.id),
      type: item.type,
      title: vintage ? `${vintage} ${name}` : name,
      photoUrl: photo?.url ?? null,
      placeholder: photo?.placeholder ?? null,
      meta,
      where,
      shelves,
      count: 1,
      due: dueOf(until, today),
      until,
      typical: until !== null && node.window?.untilSource !== "USER",
    });
  }
  return [...rows.values()].map(({ shelves: _, ...row }) => row).sort(byDue);
};

/**
 * The row's name for a screen reader: "Name Sealed · ended Jan 2011", the
 * visible title and meta as one run (F-73, QACHECK-1), so the name starts
 * with what the row shows and voice control matches it.
 */
export const soonRowLabel = (
  row: Pick<SoonRow, "title" | "meta"> &
    Partial<Pick<SoonRow, "where" | "count">>,
): string =>
  [
    row.title,
    (row.count ?? 1) > 1 ? `×${row.count}` : "",
    row.meta,
    row.where ?? "",
  ]
    .filter(Boolean)
    .join(" ");

/** See all's name (Cellars-Shelves a11y table): "See all 79 to drink soon". */
export const seeAllLabel = (total: number): string =>
  `See all ${total} to drink soon`;
