/**
 * A bottle's state line on a BottleCard (N13b): "Sealed", "Open · 8d",
 * "Finished" — plus the level its bar draws. Pure, so the card can render on
 * the server and the rules are tested without a DOM.
 *
 * The age is measured against a `now` the caller passes in, never read here:
 * the server's render and the browser's hydration pass must print the same
 * text, so the grid seeds `now` from the request and only moves it forward
 * after mount (`useNow`). `now === null` prints the state without an age.
 */

export type BottleFields = {
  openAt?: string | null;
  emptyAt?: string | null;
  /** 0–100; the API's default for a new bottle is 100. */
  percentageRemaining?: number | null;
};

export type BottleKind = "sealed" | "open" | "finished";

export type BottleState = {
  kind: BottleKind;
  /** What the card prints: "Open · 8d". */
  label: string;
  /** What a screen reader hears: "Open 8 days, 40% left". */
  spoken: string;
  /** 0–100, what the level bar fills to. */
  level: number;
};

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * A short age and its spoken form. Under a day it is hours ("<1h", "5h"),
 * not "today": the age is measured in elapsed time, so a bottle opened at
 * 11 pm would still read "today" at 10 pm the next evening. Then days up to
 * two weeks, weeks up to eight, months (of 30 days) up to a year, then years.
 * A future or unparseable instant has no age.
 */
export const bottleAge = (
  iso: string,
  now: number,
): { short: string; long: string } | null => {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const days = Math.floor((now - at) / DAY_MS);
  if (days < 0) return null;
  const plural = (n: number, unit: string) =>
    `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (days === 0) {
    const hours = Math.floor((now - at) / HOUR_MS);
    return hours < 1
      ? { short: "<1h", long: "less than an hour" }
      : { short: `${hours}h`, long: plural(hours, "hour") };
  }
  if (days < 14) return { short: `${days}d`, long: plural(days, "day") };
  if (days < 56) {
    const weeks = Math.floor(days / 7);
    return { short: `${weeks}w`, long: plural(weeks, "week") };
  }
  if (days < 365) {
    const months = Math.floor(days / 30);
    return { short: `${months}mo`, long: plural(months, "month") };
  }
  const years = Math.floor(days / 365);
  return { short: `${years}y`, long: plural(years, "year") };
};

const clampLevel = (value: number | null | undefined, fallback: number) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? fallback
    : Math.min(100, Math.max(0, value));

/**
 * Finished wins (an emptied bottle is finished whatever its level says);
 * then open — by `openAt`, or by a level already below full, which the API
 * allows without an `openAt` — then sealed.
 */
export const bottleState = (
  bottle: BottleFields,
  now: number | null,
): BottleState => {
  if (bottle.emptyAt !== null && bottle.emptyAt !== undefined) {
    return {
      kind: "finished",
      label: "Finished",
      spoken: "Finished",
      level: 0,
    };
  }
  const level = clampLevel(bottle.percentageRemaining, 100);
  const opened =
    (bottle.openAt !== null && bottle.openAt !== undefined) || level < 100;
  if (!opened) {
    return { kind: "sealed", label: "Sealed", spoken: "Sealed", level: 100 };
  }
  const age =
    now === null || bottle.openAt === null || bottle.openAt === undefined
      ? null
      : bottleAge(bottle.openAt, now);
  const left = `${Math.round(level)}% left`;
  if (age === null) {
    return { kind: "open", label: "Open", spoken: `Open, ${left}`, level };
  }
  return {
    kind: "open",
    label: `Open · ${age.short}`,
    spoken: `Open ${age.long}, ${left}`,
    level,
  };
};

/* -------------------------------------------------------------------------- */
/* The item page's bottle block (RA-14, Cellars-Pour)                          */
/* -------------------------------------------------------------------------- */

/** The block's noun for one of an item: "bottle", "beer", "bag" (kit). */
export type BlockNoun = { readonly one: string; readonly many: string };

const NOUNS: Readonly<Record<string, BlockNoun>> = {
  BEER: { one: "beer", many: "beers" },
  TEA: { one: "bag", many: "bags" },
  COFFEE: { one: "bag", many: "bags" },
};
const BOTTLE_NOUN: BlockNoun = { one: "bottle", many: "bottles" };

/**
 * The board's nouns (Cellars-Bottles: "This beer", "1 beer", "No beers";
 * Cellars-Pour tea: "This bag", "1 bag", ITM-64). Wine, spirit and sake are
 * bottles.
 */
export const blockNoun = (type: string): BlockNoun =>
  NOUNS[type] ?? BOTTLE_NOUN;

export const countOf = (noun: BlockNoun, count: number): string =>
  `${count} ${count === 1 ? noun.one : noun.many}`;

/** One of your bottles, as the block reads it. */
export type BlockBottle = {
  readonly id: string;
  readonly cellarId: string;
  readonly cellarName: string | null;
  readonly openAt: string | null;
  readonly emptyAt: string | null;
  readonly percentageRemaining: number;
  /** When it was added: sealed bottles share a row only with their day. */
  readonly createdAt?: string | null;
};

/**
 * The day a sealed bottle joins a row by (F-205; Cellars-Bottles S13 groups
 * identical sealed bottles by the day they were added). The ISO day, so the
 * server and the browser draw the same rows.
 */
const addedDay = (bottle: BlockBottle): string =>
  bottle.createdAt?.slice(0, 10) ?? "";

/** The one act a row offers, as a ghost button (Round 8 lead corrections). */
export type RowAct = "open" | "pour" | "putBack" | null;

export type BlockRow = {
  /** The row's bottles: one, or identical sealed ones in one cellar. */
  readonly bottles: readonly BlockBottle[];
  readonly kind: BottleKind;
  /** "This bottle", "2 bottles". */
  readonly title: string;
  /** Which date the sub-line shows: opened, finished, or none (sealed). */
  readonly date: {
    readonly label: "Opened" | "Finished";
    readonly at: string;
  } | null;
  /** Sealed rows: "Sealed", or "Sealed · Garage" when cellars differ. */
  readonly note: string | null;
  readonly act: RowAct;
};

export type BlockCellar = {
  readonly id: string;
  readonly name: string;
  /** "1 bottle", "2 beers": this item's count there, never the cellar's. */
  readonly count: string;
};

export type BottleBlock = {
  /** "Sealed", "2 sealed", "70% left", "Finished it?", "Finished", "No beers". */
  readonly status: string;
  /** The bottle Check in logs from, and the status speaks for; null = none. */
  readonly lead: BlockBottle | null;
  /** The level the read-only gauge shows (an open lead), else null. */
  readonly level: number | null;
  /** The lead is open at 0% and not yet finished: ask inline. */
  readonly asking: boolean;
  readonly rows: readonly BlockRow[];
  readonly cellars: readonly BlockCellar[];
};

/**
 * The block's model (Cellars-Pour Revision + Round 8; Cellars-Bottles
 * `open-bottle`, `finish-ask`, `finished`, `many`, `none`), pure so each
 * state is tested without a DOM.
 *
 * - The lead is the first bottle still in the cellar, in the order given
 *   (the page puts the URL's bottle first, then open before sealed); the
 *   status is its level alone, one line (W-14, ITM-25), or the sealed count
 *   when nothing is open ("2 sealed", ITM-32).
 * - An open lead at 0% asks "Finished it?" in the status (ITM-28), unless
 *   `notYet` (the person said Not yet).
 * - Identical sealed bottles in one cellar, added the same day, are one row
 *   ("2 bottles" over "Added Nov 3"; F-205). Open
 *   and finished bottles are a row each.
 * - Acts: a sealed row offers Open one only while nothing is open (the board
 *   draws the second bottle of `open-bottle` without one); an open row
 *   offers Pour… (none for a single-serve beer, none at 0%); a finished row
 *   offers Put back (ITM-29).
 * - The cellar rows count bottles still in each cellar.
 */
export const bottleBlock = (
  type: string,
  bottles: readonly BlockBottle[],
  { notYet = false }: { notYet?: boolean } = {},
): BottleBlock => {
  const noun = blockNoun(type);
  const stateOf = (bottle: BlockBottle) => bottleState(bottle, null);
  const live = bottles.filter((bottle) => stateOf(bottle).kind !== "finished");
  const open = live.filter((bottle) => stateOf(bottle).kind === "open");
  const sealed = live.filter((bottle) => stateOf(bottle).kind === "sealed");
  const lead = open[0] ?? live[0] ?? null;
  const leadState = lead === null ? null : stateOf(lead);
  const asking =
    leadState !== null &&
    leadState.kind === "open" &&
    Math.round(leadState.level) === 0 &&
    !notYet;

  let status: string;
  if (bottles.length === 0) status = `No ${noun.many}`;
  else if (lead === null || leadState === null) status = "Finished";
  else if (asking) status = "Finished it?";
  else if (leadState.kind === "open")
    status = `${Math.round(leadState.level)}% left`;
  else status = sealed.length === 1 ? "Sealed" : `${sealed.length} sealed`;

  const cellarIds = Array.from(new Set(live.map((bottle) => bottle.cellarId)));
  const severalCellars = cellarIds.length > 1;

  const rows: BlockRow[] = [];
  const sealedRow = new Map<string, BlockBottle[]>();
  for (const bottle of bottles) {
    const state = stateOf(bottle);
    if (state.kind === "sealed") {
      const key = `${bottle.cellarId}\u0000${addedDay(bottle)}`;
      const group = sealedRow.get(key);
      if (group !== undefined) {
        group.push(bottle);
        continue;
      }
      const fresh = [bottle];
      sealedRow.set(key, fresh);
      rows.push({
        bottles: fresh,
        kind: "sealed",
        title: "",
        date: null,
        note: null,
        act: null,
      });
      continue;
    }
    const finished = state.kind === "finished";
    const at = finished ? bottle.emptyAt : bottle.openAt;
    rows.push({
      bottles: [bottle],
      kind: state.kind,
      title: `This ${noun.one}`,
      date:
        at === null ? null : { label: finished ? "Finished" : "Opened", at },
      note: null,
      act: finished
        ? "putBack"
        : type === "BEER" || Math.round(state.level) === 0
          ? null
          : "pour",
    });
  }
  // Open one sits on a cellar's first sealed row only (the board offers it
  // on the first group of the day-split rows).
  const offeredOpen = new Set<string>();
  const filled = rows.map((row): BlockRow => {
    if (row.kind !== "sealed") return row;
    const first = row.bottles[0];
    const count = row.bottles.length;
    const cellarId = first?.cellarId ?? "";
    const offers = open.length === 0 && !offeredOpen.has(cellarId);
    if (offers) offeredOpen.add(cellarId);
    return {
      ...row,
      title: count === 1 ? `This ${noun.one}` : countOf(noun, count),
      note:
        severalCellars && first?.cellarName
          ? `Sealed · ${first.cellarName}`
          : "Sealed",
      act: offers ? "open" : null,
    };
  });

  const cellars: BlockCellar[] = cellarIds.map((id) => {
    const here = live.filter((bottle) => bottle.cellarId === id);
    return {
      id,
      name: here[0]?.cellarName ?? "Your cellar",
      count: countOf(noun, here.length),
    };
  });

  return {
    status,
    lead,
    level:
      leadState !== null && leadState.kind === "open"
        ? Math.round(leadState.level)
        : null,
    asking,
    rows: filled,
    cellars,
  };
};

/** The ten-cell gauge's lit cells: 70% → 7; any level above 0 lights one. */
export const gaugeCells = (level: number): number =>
  level <= 0 ? 0 : Math.max(1, Math.min(10, Math.round(level / 10)));
