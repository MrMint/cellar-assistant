/**
 * A bottle's freshness, as its page draws it (ux-c L02; the Freshness board):
 * the drinking window, where each end came from, and the "This bottle" rows.
 *
 * Deterministic (D29, plan L3): the window is the owner's own dates, else the
 * shelf-life table's typical one for the style, labelled "typical for …".
 * **A style with no row and no date of the owner's shows no window** — never
 * an estimate. The rules are `@cellar-assistant/contracts`' (`drinkWindow`,
 * `sealedShelfLife`), the same ones Drink soon runs on the server.
 *
 * Pure: no React, no clock (the caller passes `today`) — `freshness.test.ts`.
 */
import {
  addMonths,
  DRINK_SOON_HORIZON_MONTHS,
  type DrinkWindow,
  drinkWindow,
  lookupShelfLife,
  type ShelfLifeEntry,
  sealedShelfLife,
} from "@cellar-assistant/contracts/shelf-life";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { typeWords } from "@/components/drink-log/type-words";

/** The bottle's own fields, as `CellarItem` selects them. */
export type FreshnessBottle = {
  readonly openAt: string | null;
  readonly emptyAt: string | null;
  readonly packagedOn: string | null;
  readonly acquiredOn: string | null;
  readonly drinkFrom: string | null;
  readonly drinkUntil: string | null;
  readonly priceAmount: number | null;
  readonly priceCurrency: string | null;
  readonly location: string | null;
  /** Set where the sheet edits it (ITEM-13). */
  readonly percentageRemaining?: number | null;
};

/** The item's keys into the table. */
export type FreshnessItem = {
  readonly type: ApiItemType;
  /** WINE `style`, BEER `style`, SAKE `category`, SPIRIT `spiritType`, TEA `category`. */
  readonly style: string | null;
  readonly form: string | null;
  readonly vintageYear: number | null;
};

export type FreshnessStatus = {
  readonly label: string;
  /** `good` ready now; `soon` closing within the horizon; `wait` not yet; `past`. */
  readonly tone: "good" | "soon" | "wait" | "past";
};

export type FreshnessBar = {
  /** Percent along the axis: the window's start and width, and today. */
  readonly start: number;
  readonly width: number;
  readonly today: number;
  readonly axisFrom: string;
  readonly axisTo: string;
};

export type FreshnessRow = {
  readonly field:
    | "acquiredOn"
    | "packagedOn"
    | "drinkFrom"
    | "drinkUntil"
    | "price"
    | "location";
  readonly label: string;
  /** What it shows; `null` reads "Add". */
  readonly value: string | null;
  /** `typical`: shown muted, the table's and not the owner's. */
  readonly source: "user" | "typical" | null;
};

export type FreshnessModel = {
  readonly window: DrinkWindow | null;
  /** "2024 – 2036", "Until Feb 2027"; null with no window. */
  readonly heading: string | null;
  readonly status: FreshnessStatus | null;
  readonly bar: FreshnessBar | null;
  /** "From: your date. Until: typical for red wine, 10 years from vintage." */
  readonly sourceLine: string | null;
  readonly rows: readonly FreshnessRow[];
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const parts = (date: string): [number, number, number] | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
};

/**
 * The person's calendar day, "2026-12-31", in their own time zone (CR-12).
 * Not `toISOString()`, which is UTC: at 18:00 on 31 Dec in UTC-7 that is
 * already 1 Jan, and a bottle whose Drink until is 31 Dec reads past a day
 * early.
 */
export const localDay = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/**
 * The kit's `dateFact` (ITM-11): "Mar 12" this year, "Mar 12, 2023" any
 * other; with no `today`, always the year.
 */
export const formatDay = (date: string, today?: string): string => {
  const p = parts(date);
  if (p === null) return date;
  const day = `${MONTHS[p[1] - 1]} ${p[2]}`;
  const year = today === undefined ? null : parts(today)?.[0];
  return year === p[0] ? day : `${day}, ${p[0]}`;
};

/** "Mar 2023". */
export const formatMonth = (date: string): string => {
  const p = parts(date);
  return p === null ? date : `${MONTHS[p[1] - 1]} ${p[0]}`;
};

const year = (date: string): string => date.slice(0, 4);

/** "€58.00"; the amount alone if the code is one `Intl` does not know. */
export const formatPrice = (amount: number, currency: string): string => {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
};

/** How long, said the way a person says it: "10 years", "3 months", "3–5 days". */
const spanWords = (entry: ShelfLifeEntry, end: "from" | "until"): string => {
  if (entry.basis === "opened") {
    const days = end === "from" ? entry.fromDays : entry.untilDays;
    return `${days} ${days === 1 ? "day" : "days"} once open`;
  }
  const months = end === "from" ? entry.fromMonths : entry.untilMonths;
  const basis =
    entry.basis === "vintage"
      ? "from vintage"
      : entry.basis === "packaged"
        ? "from bottling"
        : "from purchase";
  if (months === 0) return `${basis.replace("from ", "at ")}`;
  const words =
    months % 12 === 0
      ? `${months / 12} ${months === 12 ? "year" : "years"}`
      : `${months} ${months === 1 ? "month" : "months"}`;
  return `${words} ${basis}`;
};

/** The sealed row the bottle's window counts from (packaged, vintage, purchase), or null. */
export const sealedEntryFor = (
  bottle: FreshnessBottle,
  item: FreshnessItem,
): ShelfLifeEntry | null =>
  sealedShelfLife(
    item.type,
    { style: item.style, form: item.form },
    { ...dates(bottle, item), openedAt: null },
  );

const dates = (bottle: FreshnessBottle, item: FreshnessItem) => ({
  packagedOn: bottle.packagedOn,
  acquiredOn: bottle.acquiredOn,
  openedAt: bottle.openAt,
  vintageYear: item.vintageYear,
  drinkFrom: bottle.drinkFrom,
  drinkUntil: bottle.drinkUntil,
});

const DAY_MS = 86_400_000;
const dayNumber = (date: string): number => {
  const p = parts(date);
  return p === null ? 0 : Date.UTC(p[0], p[1] - 1, p[2]) / DAY_MS;
};

export const freshnessModel = (
  bottle: FreshnessBottle,
  item: FreshnessItem,
  today: string,
): FreshnessModel => {
  // The sealed window: the owner's dates, else the table's for the style.
  const sealedEntry = sealedEntryFor(bottle, item);
  const sealed = drinkWindow(
    { ...dates(bottle, item), openedAt: null },
    sealedEntry,
  );
  // Open and not finished: the card is the open life instead — once a bottle
  // is open, the cellar window no longer says how long it keeps.
  const openEntry =
    bottle.openAt !== null && bottle.emptyAt === null
      ? lookupShelfLife(
          item.type,
          { style: item.style, form: item.form },
          "opened",
        )
      : null;
  const opened =
    openEntry === null
      ? null
      : drinkWindow(
          {
            ...dates(bottle, item),
            drinkFrom: null,
            drinkUntil: null,
          },
          openEntry,
        );
  const window =
    bottle.openAt !== null && bottle.emptyAt === null ? opened : sealed;
  const entry = window === opened ? openEntry : sealedEntry;

  // W-20: a bag of tea is packed and best by, a bag of coffee roasted.
  const words = typeWords(item.type);
  const rows: FreshnessRow[] = [
    {
      field: "acquiredOn",
      label: "Bought",
      value:
        bottle.acquiredOn === null ? null : formatDay(bottle.acquiredOn, today),
      source: bottle.acquiredOn === null ? null : "user",
    },
    {
      field: "packagedOn",
      label: words.packaged,
      value:
        bottle.packagedOn === null ? null : formatDay(bottle.packagedOn, today),
      source: bottle.packagedOn === null ? null : "user",
    },
    windowRow(
      "drinkFrom",
      words.windowFrom,
      sealed?.from ?? null,
      sealed?.fromSource ?? null,
    ),
    windowRow(
      "drinkUntil",
      words.windowUntil,
      sealed?.until ?? null,
      sealed?.untilSource ?? null,
    ),
    {
      field: "price",
      label: "Price",
      value:
        bottle.priceAmount === null || bottle.priceCurrency === null
          ? null
          : formatPrice(bottle.priceAmount, bottle.priceCurrency),
      source: bottle.priceAmount === null ? null : "user",
    },
    {
      field: "location",
      label: "Where it lives",
      value: bottle.location,
      source: bottle.location === null ? null : "user",
    },
  ];

  if (window === null) {
    return {
      window,
      heading: null,
      status: null,
      bar: null,
      sourceLine: null,
      rows,
    };
  }

  if (entry?.basis === "opened") {
    const best = window.until ?? window.from ?? today;
    return {
      window,
      heading: `Best by ${formatDay(best, today)}`,
      status: openedStatusOf(window, today),
      bar: barOf(window, today, basisOf(bottle, item, entry)),
      sourceLine: `Typical for ${entry.label} once open: ${entry.fromDays}–${entry.untilDays} days.`,
      rows,
    };
  }

  return {
    window,
    heading: headingOf(window),
    status: statusOf(window, today),
    bar: barOf(
      window,
      today,
      entry === null ? null : basisOf(bottle, item, entry),
    ),
    sourceLine: sourceLineOf(window, entry),
    rows,
  };
};

/**
 * ITEM-7: the item page's one line on when to drink the bottle, in the words
 * Drink soon uses: "Drink by Jan 2016, typical for this style". Null with no
 * window.
 */
export const windowLine = (
  bottle: FreshnessBottle,
  item: FreshnessItem,
  today: string,
): string | null => {
  const { window, status } = freshnessModel(bottle, item, today);
  if (window === null || status === null || bottle.emptyAt !== null) {
    return null;
  }
  const { from, until } = window;
  if (bottle.openAt !== null) {
    const best = until ?? from;
    if (best === null) return null;
    const day = formatDay(best, today);
    return status.tone === "past"
      ? `Past its best since ${day}, typical once open`
      : `Best by ${day}, typical once open`;
  }
  const line =
    status.tone === "wait" && from !== null
      ? { words: `Drink from ${formatMonth(from)}`, source: window.fromSource }
      : until === null
        ? { words: "Ready to drink", source: window.fromSource }
        : {
            words:
              status.tone === "past"
                ? `Past its window, ended ${formatMonth(until)}`
                : `Drink by ${formatMonth(until)}`,
            source: window.untilSource,
          };
  return `${line.words}, ${line.source === "user" ? "your date" : "typical for this style"}`;
};

function windowRow(
  field: "drinkFrom" | "drinkUntil",
  label: string,
  date: string | null,
  source: "user" | "typical" | null,
): FreshnessRow {
  return {
    field,
    label,
    value:
      date === null
        ? null
        : `${formatMonth(date)} · ${source === "user" ? "yours" : "typical"}`,
    source,
  };
}

function headingOf(window: DrinkWindow): string {
  const { from, until } = window;
  if (from !== null && until !== null) {
    const years = Number(year(until)) - Number(year(from));
    return years >= 2
      ? `${year(from)} – ${year(until)}`
      : `${formatMonth(from)} – ${formatMonth(until)}`;
  }
  if (from !== null) return `From ${formatMonth(from)}`;
  return `Until ${formatMonth(until ?? "")}`;
}

function statusOf(window: DrinkWindow, today: string): FreshnessStatus {
  if (window.until !== null && window.until < today) {
    return { label: "Past its window", tone: "past" };
  }
  if (window.from !== null && window.from > today) {
    return {
      label: `Not ready until ${formatMonth(window.from)}`,
      tone: "wait",
    };
  }
  const horizon = addMonths(today, DRINK_SOON_HORIZON_MONTHS);
  if (window.until !== null && horizon !== null && window.until <= horizon) {
    return { label: "Drink soon", tone: "soon" };
  }
  return { label: "Ready now", tone: "good" };
}

/** Open: fresh until the table's first day, then drink soon, then past. */
function openedStatusOf(window: DrinkWindow, today: string): FreshnessStatus {
  if (window.until !== null && window.until < today) {
    return { label: "Past its best", tone: "past" };
  }
  if (window.from !== null && window.from <= today) {
    return { label: "Drink soon", tone: "soon" };
  }
  return { label: "Fresh", tone: "good" };
}

function basisOf(
  bottle: FreshnessBottle,
  item: FreshnessItem,
  entry: ShelfLifeEntry,
): string | null {
  switch (entry.basis) {
    case "vintage":
      return item.vintageYear === null ? null : `${item.vintageYear}-01-01`;
    case "packaged":
      return bottle.packagedOn;
    case "acquired":
      return bottle.acquiredOn;
    case "opened":
      return bottle.openAt?.slice(0, 10) ?? null;
  }
}

function barOf(
  window: DrinkWindow,
  today: string,
  basis: string | null,
): FreshnessBar | null {
  const ends = [window.from, window.until, today, basis].filter(
    (d): d is string => d !== null,
  );
  const lo = Math.min(...ends.map(dayNumber));
  const hiRaw = Math.max(...ends.map(dayNumber));
  // A little room past the last date, so neither end sits on the edge.
  const hi = hiRaw + Math.max(1, Math.round((hiRaw - lo) * 0.08));
  const span = hi - lo;
  if (span <= 0) return null;
  const pct = (date: string) => ((dayNumber(date) - lo) / span) * 100;
  const start = window.from === null ? 0 : pct(window.from);
  const end = window.until === null ? 100 : pct(window.until);
  const axis = (n: number) => {
    const d = new Date(n * DAY_MS).toISOString().slice(0, 10);
    return span > 730 ? year(d) : formatMonth(d);
  };
  return {
    start,
    width: Math.max(0, end - start),
    today: pct(today),
    axisFrom: axis(lo),
    // W-6: the last real date, not the padded edge — padding past "Dec 2026"
    // read as "2027", which is no date anyone set.
    axisTo: axis(hiRaw),
  };
}

function sourceLineOf(
  window: DrinkWindow,
  entry: ShelfLifeEntry | null,
): string {
  const part = (
    name: "From" | "Until",
    source: "user" | "typical" | null,
    end: "from" | "until",
  ): string | null => {
    if (source === null) return null;
    if (source === "user") return `${name}: your date.`;
    if (entry === null) return null;
    return `${name}: typical for ${entry.label}, ${spanWords(entry, end)}.`;
  };
  const line = [
    part("From", window.fromSource, "from"),
    part("Until", window.untilSource, "until"),
  ]
    .filter((p): p is string => p !== null)
    .join(" ");
  const typical =
    window.fromSource === "typical" || window.untilSource === "typical";
  return typical ? `${line} Set your own to override.` : line;
}

/** The edit sheet's fields, as typed: every one a string, empty for none. */
export type FreshnessDraft = {
  /** The day it was opened, in the person's own time zone; "" sealed. */
  readonly openedOn: string;
  readonly packagedOn: string;
  readonly acquiredOn: string;
  readonly drinkFrom: string;
  readonly drinkUntil: string;
  readonly price: string;
  readonly currency: string;
  readonly location: string;
  /** How much is left, 1 to 100; null when the reader did not ask for it. */
  readonly level: number | null;
};

/** An instant's day in the person's own zone ("" for none). */
export const dayOf = (iso: string | null): string => {
  if (iso === null) return "";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : localDay(at);
};

/** A saved price in its field: "48", "1250.50", never "1250.5" (V2-7). */
const priceText = (amount: number): string =>
  Number.isInteger(amount) ? String(amount) : amount.toFixed(2);

/**
 * The sheet's first draft. A bottle with no price yet starts in the currency
 * the person last used, as a real value (ITEM-9).
 */
export const draftOf = (
  bottle: FreshnessBottle,
  usualCurrency = "",
): FreshnessDraft => ({
  openedOn: dayOf(bottle.openAt),
  packagedOn: bottle.packagedOn ?? "",
  acquiredOn: bottle.acquiredOn ?? "",
  drinkFrom: bottle.drinkFrom ?? "",
  drinkUntil: bottle.drinkUntil ?? "",
  price: bottle.priceAmount === null ? "" : priceText(bottle.priceAmount),
  currency: bottle.priceCurrency ?? usualCurrency,
  location: bottle.location ?? "",
  level: bottle.percentageRemaining ?? null,
});

export type FreshnessPatch = {
  percentageRemaining?: number;
  openAt?: string | null;
  packagedOn?: string | null;
  acquiredOn?: string | null;
  drinkFrom?: string | null;
  drinkUntil?: string | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  location?: string | null;
};

/** The dearest price: `BOTTLE_PRICE_MAX` in the contracts. */
export const PRICE_MAX = 99_999_999.99;

/** The currency codes a price may use, as the server checks them. */
const CURRENCIES: ReadonlySet<string> = new Set(
  Intl.supportedValuesOf("currency"),
);

/** The currencies to choose from, by name; retired ones ("(1863–1963)") out. */
export const currencyOptions = (
  stored: string | null,
): { code: string; name: string }[] => {
  const names = new Intl.DisplayNames("en", { type: "currency" });
  return [...CURRENCIES]
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .filter(({ code, name }) => code === stored || !/\d{4}/.test(name))
    .sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * A price as people type it (ITEM-18): "1,250.50", "1.250,50", "12,50" and
 * "1 250,50" are all amounts. A lone separator before three digits groups
 * thousands. `null` when it is not an amount.
 */
export const parsePrice = (raw: string): number | null => {
  const text = raw.replace(/[\s\u00a0\u202f'’]/g, "").replace(/^[.,]/, "0$&");
  const match =
    /^(\d+)(?:[.,](\d{0,2}))?$/.exec(text) ??
    /^([1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{0,2}))?$/.exec(text) ??
    /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{0,2}))?$/.exec(text);
  if (match === null) return null;
  return Number(`${match[1]?.replace(/[.,]/g, "")}.${match[2] || "0"}`);
};

/** "$48" and "48 €" as the sign and the rest; no sign is null (V2-7). */
const splitSign = (raw: string): { sign: string | null; rest: string } => {
  const match = /^(\p{Sc})\s*([^\p{Sc}]*)$|^([^\p{Sc}]*?)\s*(\p{Sc})$/u.exec(
    raw,
  );
  return match === null
    ? { sign: null, rest: raw }
    : { sign: match[1] ?? match[4] ?? null, rest: match[2] ?? match[3] ?? "" };
};

/** "$" for USD and CAD, "€" for EUR. */
const signOf = (currency: string): string | undefined => {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value;
  } catch {
    return undefined;
  }
};

/** Whether the sheet asks how much is left: an open bottle's level. */
export const asksLevel = (
  bottle: FreshnessBottle,
  draft: FreshnessDraft,
): boolean =>
  bottle.emptyAt === null &&
  draft.level !== null &&
  (draft.openedOn !== "" ||
    (bottle.openAt === null && (bottle.percentageRemaining ?? 100) < 100));

/**
 * Only what changed, empty as null (a clear). The price pair travels
 * together, as the server takes it. The server re-checks all of it; this is
 * the friendly first word.
 */
export const freshnessPatch = (
  bottle: FreshnessBottle,
  draft: FreshnessDraft,
  now: Date = new Date(),
):
  | {
      readonly ok: true;
      readonly patch: FreshnessPatch;
      /** Possible but unlikely: say it, and save if they save again. */
      readonly ask?: string;
    }
  | { readonly ok: false; readonly error: string } => {
  const patch: FreshnessPatch = {};
  const date = (value: string): string | null =>
    value.trim() === "" ? null : value.trim();
  for (const field of [
    "packagedOn",
    "acquiredOn",
    "drinkFrom",
    "drinkUntil",
  ] as const) {
    const next = date(draft[field]);
    if (next !== null && parts(next) === null) {
      return { ok: false, error: "Use a full date." };
    }
    if (next === bottle[field]) continue;
    if (field === "acquiredOn" && next !== null && next > localDay(now)) {
      return { ok: false, error: "Added can’t be in the future." };
    }
    patch[field] = next;
  }
  // Opened is a day on the sheet and an instant on the bottle: a new day is
  // sent as that day's local noon, so it reads back as the same day; the
  // day it already had sends nothing, so its time is kept.
  const opened = date(draft.openedOn);
  if (opened !== null && parts(opened) === null) {
    return { ok: false, error: "Use a full date." };
  }
  if ((opened ?? "") !== dayOf(bottle.openAt)) {
    if (opened !== null && opened > localDay(now)) {
      return { ok: false, error: "Opened can’t be in the future." };
    }
    const noon = new Date(`${opened}T12:00:00`);
    patch.openAt =
      opened === null ? null : (noon < now ? noon : now).toISOString();
    // A sealed bottle is full: a level left under 100 would still read as
    // open here and as sealed in the cellar (ITEM-19).
    if (opened === null) patch.percentageRemaining = 100;
  }
  if (
    patch.percentageRemaining === undefined &&
    draft.level !== null &&
    draft.level !== bottle.percentageRemaining &&
    asksLevel(bottle, draft)
  ) {
    patch.percentageRemaining = draft.level;
  }

  const from = date(draft.drinkFrom);
  const until = date(draft.drinkUntil);
  if (from !== null && until !== null && from > until) {
    return { ok: false, error: "Drink from comes before drink until." };
  }

  const typed = draft.price.trim();
  const { sign, rest } = splitSign(typed);
  const amount = typed === "" ? null : parsePrice(rest);
  const currency =
    amount === null ? null : draft.currency.trim().toUpperCase() || null;
  if (typed !== "" && amount === null) {
    return { ok: false, error: "Price is a number, 0 or more." };
  }
  if (amount !== null && amount > PRICE_MAX) {
    return { ok: false, error: "That price is too high." };
  }
  if (
    amount !== null &&
    (currency === null ||
      (currency !== bottle.priceCurrency && !CURRENCIES.has(currency)))
  ) {
    return { ok: false, error: "Choose a currency for the price." };
  }
  // "€48" beside USD is one or the other: never saved as a guess.
  if (sign !== null && currency !== null && sign !== signOf(currency)) {
    return {
      ok: false,
      error: `The price says ${sign} but the currency is ${currency}. Change one of them.`,
    };
  }
  if (amount !== bottle.priceAmount || currency !== bottle.priceCurrency) {
    patch.priceAmount = amount;
    patch.priceCurrency = currency;
  }

  const location = draft.location.trim() === "" ? null : draft.location.trim();
  if (location !== null && location.length > 80) {
    return { ok: false, error: "Keep where it lives to 80 characters." };
  }
  if (location !== bottle.location) patch.location = location;
  if (
    opened !== null &&
    draft.acquiredOn !== "" &&
    opened < draft.acquiredOn &&
    (patch.openAt !== undefined || patch.acquiredOn !== undefined)
  ) {
    return {
      ok: true,
      patch,
      ask: "Opened is before Added. Save again if that’s right.",
    };
  }
  return { ok: true, patch };
};

/**
 * A stored day ("2025-10-09") as the board writes it (FI2-26, kit
 * `dateFact`): "Oct 9" this year, "Oct 9, 2025" any other; "" when unset or
 * unreadable. Read as a calendar day, so no zone moves it.
 */
export const freshnessDayText = (day: string, now: Date): string =>
  dayText(day, (y) => y !== now.getFullYear());

/**
 * A day in one of This bottle's fields (F-84, W-b-21): always with its
 * year, so Added, Opened and Drink until read alike side by side, and a
 * date this year is never taken for one in another.
 */
export const freshnessFieldText = (day: string): string =>
  dayText(day, () => true);

const dayText = (day: string, withYear: (year: number) => boolean): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (match === null) return "";
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "";
  // A fixed locale and UTC: a calendar day prints the same on server and client.
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(withYear(y) ? { year: "numeric" } : {}),
  }).format(date);
};
