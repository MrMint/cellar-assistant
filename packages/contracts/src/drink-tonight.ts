/**
 * Drink tonight (qa2 PR 2): bottles of yours worth opening tonight, and why.
 * `CellarsCollectionActor.drinkTonight` finds them; what a person put away for
 * the day is `UserActor`'s (`drink_tonight_skips`).
 */
import type { CellarItemDto } from "./cellars.ts";
import type { ItemRef } from "./items.ts";
import {
  addDays,
  drinkWindow,
  lookupShelfLife,
  SHELF_LIFE,
  type ShelfLifeEntry,
  type StyleFields,
  sealedShelfLife,
  type WindowSource,
} from "./shelf-life.ts";

/** Also the order the groups come in. */
export const DRINK_TONIGHT_REASONS = ["OPEN", "CLOSING", "RATED"] as const;
export type DrinkTonightReason = (typeof DRINK_TONIGHT_REASONS)[number];

/** The most picks **of each reason**; also the default (R2). */
export const DRINK_TONIGHT_MAX = 20;

/** A skip lasts until this hour of the person's morning. */
export const DRINK_TONIGHT_SKIP_UNTIL_HOUR = 5;

export type DrinkTonightArgs = {
  /** IANA zone; whose tonight it is. */
  readonly timeZone: string;
  /** Absent or null: every cellar the viewer created or co-owns. */
  readonly cellarId?: string | null;
  readonly first?: number | null;
};

/** One drink, by one bottle of it. */
export type DrinkTonightPickDto = {
  readonly bottle: CellarItemDto;
  readonly cellarId: string;
  /** Bottles of it in that cellar, this one counted. */
  readonly sameHere: number;
  readonly reason: DrinkTonightReason;
  /** `OPEN`: days since it was opened, and how long its kind keeps. */
  readonly openDays: number | null;
  readonly openLifeFromDays: number | null;
  readonly openLifeUntilDays: number | null;
  /** `CLOSING`: the last day to drink it, `yyyy-mm-dd`, and who says so. */
  readonly until: string | null;
  readonly untilSource: WindowSource | null;
  /** What a `typical` date is typical for: "Rosé". */
  readonly typicalFor: string | null;
  /** The viewer's own rating. */
  readonly rating: number | null;
  /** The day they got it, `yyyy-mm-dd`. */
  readonly gotOn: string | null;
};

export type DrinkTonightDto = {
  readonly picks: readonly DrinkTonightPickDto[];
  /** Drinks put away for the day, in every cellar. */
  readonly skipped: number;
};

export type SkipTonightInput = {
  readonly item: ItemRef;
  readonly timeZone: string;
};

/* -------------------------------------------------------------------------- */
/* The rule                                                                    */
/* -------------------------------------------------------------------------- */

/** An open bottle with this many days left, or fewer, is worth finishing. */
export const DRINK_TONIGHT_OPEN_DAYS = 14;
/** A sealed bottle whose date is this near is worth opening. */
export const DRINK_TONIGHT_CLOSING_DAYS = 91;
export const DRINK_TONIGHT_RATING_MIN = 4;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Whole days from one `yyyy-mm-dd` to another. */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** `zone` if the runtime knows it, else UTC, as the cellar dashboard reads it. */
const knownZone = (zone: string): string => {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
    }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
};

/** Calendar days and evenings in one zone. */
const calendarIn = (timeZone: string) => {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: knownZone(timeZone),
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  /** The clock on the wall at `at`, written as if it were UTC. */
  const wallClock = (at: number): number => {
    const parts: Record<string, number> = {};
    for (const { type, value } of format.formatToParts(at)) {
      parts[type] = Number(value);
    }
    return Date.UTC(
      parts.year ?? 0,
      (parts.month ?? 1) - 1,
      parts.day ?? 1,
      parts.hour ?? 0,
      parts.minute ?? 0,
      parts.second ?? 0,
    );
  };
  const dayOf = (wall: number): string =>
    new Date(wall).toISOString().slice(0, 10);
  return {
    day: (at: number): string => dayOf(wallClock(at)),
    /** The day whose evening `at` belongs to: 2 am is still last night. */
    evening: (at: number): string =>
      dayOf(wallClock(at) - DRINK_TONIGHT_SKIP_UNTIL_HOUR * HOUR_MS),
    /** The instant the clock shows `hour` on `day`. */
    instant: (day: string, hour: number): number => {
      const wanted = Date.parse(day) + hour * HOUR_MS;
      // Twice: the first guess may read the offset from across a clock change.
      const near = wanted - (wallClock(wanted) - wanted);
      return wanted - (wallClock(near) - near);
    },
  };
};

/** When a skip made at `now` ends: the next 5 am in `timeZone`. */
export const tonightEndsAt = (now: Date, timeZone: string): Date => {
  const calendar = calendarIn(timeZone);
  const tomorrow = addDays(calendar.evening(now.getTime()), 1);
  if (tomorrow === null) throw new RangeError("not a date");
  return new Date(calendar.instant(tomorrow, DRINK_TONIGHT_SKIP_UNTIL_HOUR));
};

/** A bottle with something left in it, as the rule needs it. */
export type TonightBottle = {
  readonly id: string;
  readonly cellarId: string;
  readonly item: ItemRef;
  readonly itemName: string;
  readonly style: StyleFields;
  readonly vintageYear: number | null;
  /** Opened, or poured from: the latter may have no `openAt`. */
  readonly isOpen: boolean;
  /** ISO-8601. */
  readonly openAt: string | null;
  readonly packagedOn: string | null;
  readonly acquiredOn: string | null;
  readonly drinkFrom: string | null;
  readonly drinkUntil: string | null;
  /** ISO-8601; the day they got it when `acquiredOn` is not set. */
  readonly createdAt: string;
  /** The viewer's own. */
  readonly rating: number | null;
};

/** A pick before its bottle is read whole. */
export type TonightChoice = Omit<DrinkTonightPickDto, "bottle"> & {
  readonly bottleId: string;
};

export type TonightInput = {
  readonly bottles: readonly TonightBottle[];
  /** Drinks put away for the day. */
  readonly skipped: readonly ItemRef[];
  readonly now: Date;
  readonly timeZone: string;
  /** Of each reason. */
  readonly first: number;
  readonly table?: readonly ShelfLifeEntry[];
};

type Why = Pick<
  TonightChoice,
  | "reason"
  | "openDays"
  | "openLifeFromDays"
  | "openLifeUntilDays"
  | "until"
  | "untilSource"
  | "typicalFor"
> & {
  /** The order inside the reason, lowest first. */
  readonly key: number;
};

type Candidate = {
  readonly bottle: TonightBottle;
  readonly why: Why;
  readonly gotOn: string;
};

const NO_FACTS = {
  openDays: null,
  openLifeFromDays: null,
  openLifeUntilDays: null,
  until: null,
  untilSource: null,
  typicalFor: null,
} as const;

const refKey = (item: ItemRef): string => `${item.type}:${item.id}`;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The board's order inside a reason; the bottle's id makes it total. */
const compare = (a: Candidate, b: Candidate): number =>
  a.why.key - b.why.key ||
  (b.bottle.rating ?? 0) - (a.bottle.rating ?? 0) ||
  byText(a.gotOn, b.gotOn) ||
  byText(a.bottle.itemName, b.bottle.itemName) ||
  byText(a.bottle.id, b.bottle.id);

/**
 * The first reason that holds for `bottle`, or `null`: none does, it is past
 * its best, or its window has not opened. An open bottle is judged by how long
 * its kind keeps once open; with no such row, or no day it was opened, only a
 * passed drink-by date rules it out.
 */
const reasonFor = (
  bottle: TonightBottle,
  today: string,
  evening: (at: number) => string,
  table: readonly ShelfLifeEntry[],
): Why | null => {
  const { type } = bottle.item;
  if (type === "COFFEE" || type === "TEA") return null;

  const life = bottle.isOpen
    ? lookupShelfLife(type, bottle.style, "opened", table)
    : null;
  const opened =
    bottle.openAt === null ? Number.NaN : Date.parse(bottle.openAt);
  if (life !== null && !Number.isNaN(opened)) {
    const openDays = daysBetween(evening(opened), today);
    const left = life.untilDays - openDays;
    if (left < 0) return null;
    if (openDays >= life.fromDays && left <= DRINK_TONIGHT_OPEN_DAYS) {
      return {
        ...NO_FACTS,
        reason: "OPEN",
        key: left,
        openDays,
        openLifeFromDays: life.fromDays,
        openLifeUntilDays: life.untilDays,
      };
    }
  } else {
    const dates = { ...bottle, openedAt: null };
    const entry = sealedShelfLife(type, bottle.style, dates, table);
    const window = drinkWindow(dates, entry);
    const until = window?.until ?? null;
    if (until !== null && until < today) return null;
    if (!bottle.isOpen) {
      if ((window?.from ?? today) > today) return null;
      const left = until === null ? null : daysBetween(today, until);
      if (left !== null && left <= DRINK_TONIGHT_CLOSING_DAYS) {
        const typical = window?.untilSource === "typical";
        return {
          ...NO_FACTS,
          reason: "CLOSING",
          key: left,
          until,
          untilSource: window?.untilSource ?? null,
          typicalFor: typical ? (entry?.label ?? null) : null,
        };
      }
    }
  }

  const rating = bottle.rating ?? 0;
  return rating >= DRINK_TONIGHT_RATING_MIN
    ? { ...NO_FACTS, reason: "RATED", key: -rating }
    : null;
};

/**
 * LB4, R3: the drinks tied at the top rating take turns at the front, one a
 * day, by item id. Nothing is stored: two days running never start with the
 * same one while the ties stay the same.
 */
const takeTurns = (rated: readonly Candidate[], today: string): Candidate[] => {
  const top = rated.filter((c) => c.why.key === rated[0]?.why.key);
  if (top.length < 2) return [...rated];
  const inTurn = [...top].sort((a, b) =>
    byText(refKey(a.bottle.item), refKey(b.bottle.item)),
  );
  const start = daysBetween("1970-01-01", today) % top.length;
  return [
    ...inTurn.slice(start),
    ...inTurn.slice(0, start),
    ...rated.slice(top.length),
  ];
};

/**
 * What to drink tonight, by the rule of board Drink-tonight: one bottle of
 * each drink that has a reason, `OPEN` then `CLOSING` then `RATED`, best first
 * in each. The day turns at 5 in the morning throughout, so an evening that
 * runs past midnight keeps its picks.
 */
export const pickTonight = (input: TonightInput): TonightChoice[] => {
  const { bottles, now, first, table = SHELF_LIFE } = input;
  const calendar = calendarIn(input.timeZone);
  const today = calendar.evening(now.getTime());

  // An open bottle stands for its drink before a sealed one does.
  const rank = ({ bottle, why }: Candidate): number =>
    (bottle.isOpen ? 0 : DRINK_TONIGHT_REASONS.length) +
    DRINK_TONIGHT_REASONS.indexOf(why.reason);
  const best = new Map<string, Candidate>();
  const inCellar = new Map<string, number>();
  const hereKey = (bottle: TonightBottle): string =>
    `${bottle.cellarId}:${refKey(bottle.item)}`;
  for (const bottle of bottles) {
    const here = hereKey(bottle);
    inCellar.set(here, (inCellar.get(here) ?? 0) + 1);
    const why = reasonFor(bottle, today, calendar.evening, table);
    if (why === null) continue;
    const candidate: Candidate = {
      bottle,
      why,
      gotOn: bottle.acquiredOn ?? calendar.day(Date.parse(bottle.createdAt)),
    };
    const key = refKey(bottle.item);
    const had = best.get(key);
    if (
      had === undefined ||
      (rank(candidate) - rank(had) || compare(candidate, had)) < 0
    ) {
      best.set(key, candidate);
    }
  }

  // Skips leave after the turns are set, so one does not reshuffle the rest.
  const skipped = new Set(input.skipped.map(refKey));
  return DRINK_TONIGHT_REASONS.flatMap((reason) => {
    const group = [...best.values()]
      .filter((candidate) => candidate.why.reason === reason)
      .sort(compare);
    return (reason === "RATED" ? takeTurns(group, today) : group)
      .filter(({ bottle }) => !skipped.has(refKey(bottle.item)))
      .slice(0, first);
  }).map(({ bottle, why: { key: _key, ...why }, gotOn }) => ({
    ...why,
    bottleId: bottle.id,
    cellarId: bottle.cellarId,
    sameHere: inCellar.get(hereKey(bottle)) ?? 1,
    rating: bottle.rating,
    gotOn,
  }));
};
