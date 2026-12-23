/**
 * Finish-many `import`: where each row of a file goes. **Ready** rows go in,
 * **have** rows (in the cellar, or in To finish) are left out unless the
 * person ticks them in, and **not ready** ones become drafts in To finish
 * with the first thing they still need. The server decides again for itself:
 * this says beforehand what it will do, by its own function and its own limits
 * (`importNeedOf`), so both count the same bottles (R-334, R-337).
 */
import { foldAccents, makerKey } from "@cellar-assistant/contracts/batches";
import {
  type DraftNeed,
  ITEM_NAME_MAX,
  importNeedOf,
  isItemYear,
} from "@cellar-assistant/contracts/draft-needs";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { type TypeWords, typeWords } from "@/components/drink-log/type-words";
import type { ImportBottleRow } from "@/lib/api/batch";
import type { ImportRow } from "./columns";
import { MAKER_MAX, nameTooLong, type RowMatch } from "./plan";
import { type StyleLists, styleOf } from "./style";
import { isKindName } from "./words";

/**
 * What a row that isn't ready still needs, in the server's order. A
 * `LONG_NAME` is over what an import can carry and stays out; `SHORTEN_NAME`
 * is over what a drink may have, and goes to To finish. `LEFT_OUT` and
 * `NO_BOTTLES` go nowhere until somebody adds them (R-393).
 */
export const NEEDS = [
  "LONG_NAME",
  "LEFT_OUT",
  "NO_BOTTLES",
  "SEVERAL_MATCHES",
  "ONE_MATCH",
  "NO_NAME",
  "SHORTEN_NAME",
  "NO_KIND",
  "NO_STYLE",
  "NO_YEAR",
] as const;
export type RowNeed = (typeof NEEDS)[number];

export const NEED_WORDS: Readonly<Record<RowNeed, string>> = {
  LONG_NAME: "Name too long",
  LEFT_OUT: "Left out",
  NO_BOTTLES: "No bottles",
  SEVERAL_MATCHES: "Several matches",
  ONE_MATCH: "One possible match",
  NO_NAME: "No name",
  SHORTEN_NAME: `Name over ${ITEM_NAME_MAX} characters`,
  NO_KIND: "No kind",
  NO_STYLE: "No style",
  NO_YEAR: "No year",
};

export type KindPick = { type: ApiItemType; style: string | null };
export type YearPick = { vintage: number | null };

/** What the person answered for rows the file didn't. */
export type Picks = {
  kinds: ReadonlyMap<number, KindPick>;
  years: ReadonlyMap<number, YearPick>;
  /** Rows left out of the file, or put in though it says none. */
  rows: ReadonlyMap<number, RowPick>;
};
export type RowPick = "in" | "out";
export const NO_PICKS: Picks = {
  kinds: new Map(),
  years: new Map(),
  rows: new Map(),
};

/** These rows go nowhere: not in, and not to To finish. */
const STAYS_OUT: readonly (RowNeed | null)[] = [
  "LONG_NAME",
  "LEFT_OUT",
  "NO_BOTTLES",
];
export const staysOut = ({ need }: Pick<SortedRow, "need">): boolean =>
  STAYS_OUT.includes(need);

export type Place = "ready" | "have" | "not-ready";

export type SortedRow = {
  row: ImportRow;
  place: Place;
  /** Still needed; a row you have may lack something too. */
  need: RowNeed | null;
  itemType: ApiItemType | null;
  style: string | null;
  vintage: number | null;
  /** For a possible match, the likeliest: "Reserva by Bodega Norton". */
  like: string | null;
  /** The year is answered: a year, or "no vintage". */
  yearKnown: boolean;
  /** The catalogue's drink, when it is this one. */
  itemId: string | null;
  /** Bottles of it in the cellar the file goes to. */
  inCellar: number;
  draftWaiting: boolean;
  /** The file's style, where this app has no word for it. */
  lostStyle: string | null;
  /** The style was picked here: the file has none this app knows. */
  stylePicked: boolean;
  /** The file's words for the kind or style still asked for. */
  unread: string | null;
};

/** The server's word for it as this screen has it. */
const NEED_OF: Partial<Record<DraftNeed, RowNeed>> = {
  SEVERAL_MATCHES: "SEVERAL_MATCHES",
  NO_NAME: "NO_NAME",
  CHECK_NAME: "SHORTEN_NAME",
  NO_KIND: "NO_KIND",
  NO_YEAR: "NO_YEAR",
};

export function sortRow(
  row: ImportRow,
  match: RowMatch | undefined,
  picks: Picks,
  lists: StyleLists,
): SortedRow {
  const found =
    match?.status === "MATCH" ? (match.candidates[0] ?? null) : null;
  const kind = picks.kinds.get(row.rowIndex);
  const year = picks.years.get(row.rowIndex);
  // A pick fills what the file left out; a kind the file has is kept (F3).
  const itemType = found?.itemType ?? row.itemType ?? kind?.type ?? null;
  const read = itemType === null ? null : styleOf(row, itemType, lists);
  const style =
    read ?? (kind?.type === itemType ? (kind?.style ?? null) : null);
  // One no drink can have is asked for as a blank one is.
  const written =
    row.vintage !== null && year !== undefined && !isItemYear(row.vintage)
      ? null
      : row.vintage;
  const vintage = written ?? year?.vintage ?? null;
  const yearKnown =
    vintage !== null || row.nonVintage === true || year !== undefined;
  const inCellar = match?.inCellar ?? 0;
  const draftWaiting = match?.draftWaiting ?? false;
  const asked = importNeedOf({
    itemId: found?.itemId ?? null,
    itemType,
    name: row.name,
    vintage,
    nonVintage: vintage === null && yearKnown,
    style,
    askWhichOne: match?.status === "CHECK",
  });
  const pick = picks.rows.get(row.rowIndex);
  const need: RowNeed | null = nameTooLong(row.name)
    ? "LONG_NAME"
    : pick === "out"
      ? "LEFT_OUT"
      : row.noBottles === true && pick !== "in"
        ? "NO_BOTTLES"
        : asked === null
          ? null
          : asked === "SEVERAL_MATCHES" && match?.candidates.length === 1
            ? "ONE_MATCH"
            : // Wine, beer or spirit is known: only its style is missing.
              asked === "NO_KIND" && itemType !== null
              ? "NO_STYLE"
              : (NEED_OF[asked] ?? null);
  const [likely] = isMatchNeed(need) ? (match?.candidates ?? []) : [];
  // "Wine" and "Beer" are kinds, not styles this app lacks.
  const [styled] = (row.styleWords ?? []).filter(
    (words) => itemType === null || !isKindName(words, itemType),
  );
  return {
    row,
    place: staysOut({ need })
      ? "not-ready"
      : // "Add it" puts it in, whatever is there already (R-434).
        pick !== "in" && (inCellar > 0 || draftWaiting)
        ? "have"
        : need === null
          ? "ready"
          : "not-ready",
    need,
    itemType,
    style,
    vintage,
    like:
      likely === undefined
        ? null
        : likely.maker == null
          ? likely.name
          : `${likely.name} by ${likely.maker}`,
    yearKnown,
    itemId: found?.itemId ?? null,
    inCellar,
    draftWaiting,
    lostStyle:
      found === null &&
      need === null &&
      read === null &&
      styled !== undefined &&
      style === null
        ? styled
        : null,
    stylePicked: found === null && read === null && style !== null,
    unread: need === "NO_KIND" || need === "NO_STYLE" ? (styled ?? null) : null,
  };
}

const isMatchNeed = (need: RowNeed | null): boolean =>
  need === "SEVERAL_MATCHES" || need === "ONE_MATCH";

/** One row as the batch takes it. */
export const toSend = (sorted: SortedRow): ImportBottleRow => {
  const { row, itemId, itemType, style, vintage, yearKnown, need } = sorted;
  const base = {
    rowIndex: row.rowIndex,
    quantity: row.quantity,
    ...(row.name === "" ? {} : { name: row.name }),
    ...(row.maker === "" ? {} : { maker: row.maker.slice(0, MAKER_MAX) }),
    ...(itemType === null ? {} : { itemType }),
    ...(vintage === null ? {} : { vintage }),
  };
  if (itemId !== null) return { ...base, itemId };
  return {
    ...base,
    ...(style === null ? {} : { style }),
    ...(vintage === null && yearKnown ? { nonVintage: true } : {}),
    ...(isMatchNeed(need) ? { askWhichOne: true } : {}),
  };
};

/**
 * One drink of a file's, by the makers' one rule (LB20, LB22), so "59 new"
 * counts what gets made.
 */
const drinkKey = ({ row, itemType, vintage }: SortedRow): string => {
  const maker = makerKey(row.maker);
  // Only a word for a producer: no other row is surely the same drink.
  const own = maker === "" && row.maker.trim() !== "" ? row.rowIndex : "";
  return [itemType, row.name, vintage, maker, own]
    .map((part) =>
      foldAccents(String(part ?? ""))
        .trim()
        .replace(/\s+/g, " "),
    )
    .join("\u0000");
};

const bottlesIn = (rows: readonly SortedRow[]): number =>
  rows.reduce((sum, { row }) => sum + row.quantity, 0);

export type SortedFile = {
  rows: readonly SortedRow[];
  ready: readonly SortedRow[];
  have: readonly SortedRow[];
  notReady: readonly SortedRow[];
};

export const sortFile = (rows: readonly SortedRow[]): SortedFile => ({
  rows,
  ready: rows.filter(({ place }) => place === "ready"),
  have: rows.filter(({ place }) => place === "have"),
  notReady: rows.filter(({ place }) => place === "not-ready"),
});

/** What one press of Add does. */
export type Sending = {
  rows: ImportBottleRow[];
  /** Bottles that go in. */
  bottles: number;
  /** What they are: bags when all of them come in bags (R-603). */
  containers: Pick<TypeWords, "container" | "containers">;
  /** Drinks the shared catalogue doesn't have yet. */
  newDrinks: number;
  /** Rows that become drafts. */
  toFinish: number;
  /** Rows you have, left out. */
  leftOut: readonly SortedRow[];
};

export function sendingOf(file: SortedFile, addHave: boolean): Sending {
  const going = file.rows.filter(
    (row) => !staysOut(row) && (row.place !== "have" || addHave),
  );
  const landing = going.filter(({ need }) => need === null);
  const [first, ...rest] = landing.map(({ itemType }) =>
    typeWords(itemType ?? ""),
  );
  const isAlike = rest.every((one) => one.container === first?.container);
  return {
    rows: going.map(toSend),
    bottles: bottlesIn(landing),
    containers: first !== undefined && isAlike ? first : typeWords(""),
    newDrinks: new Set(
      landing.filter(({ itemId }) => itemId === null).map(drinkKey),
    ).size,
    toFinish: going.length - landing.length,
    leftOut: addHave ? [] : file.have,
  };
}

/** The most bottles one import holds (the server's `BATCH_BOTTLES_MAX`). */
export const FILE_BOTTLES_MAX = 5_000;

/** The rows a "for all" pick answers. */
export const rowsNeeding = (
  file: SortedFile,
  need: RowNeed,
): readonly SortedRow[] => file.notReady.filter((row) => row.need === need);
