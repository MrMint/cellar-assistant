/**
 * Drink tonight, pure (`drink-tonight.test.ts`): a pick's words and badge, and
 * which three are up. The rule itself is the server's
 * (`packages/contracts/src/drink-tonight.ts`); this is the board's `words`,
 * `fill`, `threePicks` and `swapped` over what it answers.
 */
import { styleLabel } from "@cellar-assistant/contracts/taste";
import type { WhereCellar } from "@/components/capture/where";
import { cellarGridItem } from "@/components/cellar/adapter";
import { CellarBottleCardFragment } from "@/components/cellar/fragments";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  primaryBrandName,
  subtitleDescriptor,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { type ResultOf, readFragment } from "@/lib/api/graphql";
import type { DrinkTonightPick, DrinkTonightQuery } from "@/lib/api/tonight";
import { drinkHref } from "@/lib/links";

/** One drink worth opening tonight, as the row and its sheet draw it. */
export type TonightBottle = {
  readonly itemId: string;
  readonly type: ApiItemType;
  readonly reason: DrinkTonightPick["reason"];
  readonly name: string;
  readonly maker: string | null;
  readonly year: string | null;
  readonly style: string | null;
  readonly cellarName: string;
  /** Where in the cellar: "Rack A, row 4". */
  readonly location: string | null;
  readonly photoUrl: string | null;
  readonly placeholder: string | null;
  /** Yours. */
  readonly rating: number | null;
  /** What decides the evening: "Open · 40%", "1 of 2". */
  readonly badge: string | null;
  readonly why: string;
  /** Its page, with the pour in view. */
  readonly href: string;
};

type Words = Pick<
  DrinkTonightPick,
  | "reason"
  | "openDays"
  | "openLifeFromDays"
  | "openLifeUntilDays"
  | "until"
  | "untilSource"
  | "typicalFor"
  | "gotOn"
>;

const DAY_MS = 86_400_000;

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const dayWords = (date: string): string => DAY.format(new Date(date));

/** "3 weeks", "7 months", "almost 2 years": how long you have had it. */
export const spanWords = (days: number): string => {
  if (days < 7) return "less than a week";
  if (days < 14) return "a week";
  if (days < 60) return `${Math.floor(days / 7)} weeks`;
  if (days < 330) return `${Math.round(days / 30.4)} months`;
  const years = days / 365.25;
  const whole = Math.round(years);
  const near =
    Math.abs(years - whole) < 0.05 ? "" : years > whole ? "over " : "almost ";
  return `${near}${whole === 1 ? "a year" : `${whole} years`}`;
};

/** Why this one, in words. `today` is the person's day, `YYYY-MM-DD`. */
export const tonightWhy = (pick: Words, today: string): string => {
  if (pick.reason === "OPEN") {
    const days = pick.openDays ?? 0;
    const since =
      days === 0
        ? "Opened today"
        : days === 1
          ? "Open since yesterday"
          : `Open for ${days} days`;
    const { openLifeFromDays: from, openLifeUntilDays: until } = pick;
    return from === null || until === null
      ? since
      : `${since}, best within ${from === until ? until : `${from} to ${until}`}`;
  }
  if (pick.reason === "CLOSING" && pick.until !== null) {
    const day = dayWords(pick.until);
    if (pick.untilSource === "USER") return `Drink by ${day}, the date you set`;
    return pick.typicalFor === null
      ? `Usually best by ${day}`
      : `Usually best by ${day} for ${pick.typicalFor}`;
  }
  if (pick.gotOn === null) return "Top rated";
  const days = Math.floor(
    (Date.parse(today) - Date.parse(pick.gotOn)) / DAY_MS,
  );
  return `Top rated, and yours for ${spanWords(days)}`;
};

/** "1 of 2 · Open · 40%"; null when there is nothing to say. */
export const tonightBadge = (
  sameHere: number,
  /** Percent left of an open one; null when sealed. */
  open: number | null,
): string | null =>
  [
    ...(sameHere > 1 ? [`1 of ${sameHere}`] : []),
    ...(open === null ? [] : [`Open · ${open}%`]),
  ].join(" · ") || null;

const plain = (words: string): string[] =>
  words
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ø/g, "o")
    .replace(/æ/g, "ae")
    .split(/[^\p{L}\p{N}]+/u);

/** Words of a maker's name that don't tell one maker from another. */
const TRADE = new Set(
  "the and company brewing brewery brouwerij brauerei winery wines vineyard vineyards estate estates distillery distillers cellars roasters coffee tea teas bodega bodegas domaine chateau weingut cantina sake shuzo house works".split(
    " ",
  ),
);

/** The maker, when the drink's name doesn't already say it. */
export const makerUnlessNamed = (
  name: string,
  maker: string | null,
): string | null => {
  if (maker === null) return null;
  const named = new Set(plain(name));
  return plain(maker).some(
    (word) => word.length > 2 && !TRADE.has(word) && named.has(word),
  )
    ? null
    : maker;
};

export const tonightBottle = (
  pick: DrinkTonightPick,
  today: string,
): TonightBottle => {
  const { type, item: card, bottle } = cellarGridItem(pick.bottle);
  const item = readFragment(
    ItemCardFragment,
    readFragment(CellarBottleCardFragment, pick.bottle).item,
  );
  const styled =
    subtitleDescriptor(item) ?? ("spiritType" in item ? item.spiritType : null);
  return {
    itemId: card.itemId,
    type,
    reason: pick.reason,
    name: card.name,
    maker: primaryBrandName(item) ?? null,
    year: card.vintage ?? null,
    style: styled?.trim() ? styleLabel(styled) : null,
    cellarName: pick.cellar.name,
    location: pick.bottle.location?.trim() || null,
    photoUrl: card.displayImageUrl ?? null,
    placeholder: card.placeholder ?? null,
    rating: pick.rating,
    badge: tonightBadge(
      pick.sameHere,
      bottle.openAt !== null && bottle.emptyAt === null
        ? (bottle.percentageRemaining ?? 100)
        : null,
    ),
    why: tonightWhy(pick, today),
    href: drinkHref({
      id: pick.bottle.id,
      cellarId: pick.bottle.cellarId,
      type,
    }),
  };
};

/** What one read of `me.drinkTonight` came to. */
export type TonightAnswer = {
  readonly bottles: readonly TonightBottle[];
  /** Drinks put away until morning, in every cellar. */
  readonly skipped: number;
};

/**
 * How long Home waits for Drink tonight. What comes under the row is not drawn
 * before its answer, so a read this late draws no row this time (T3).
 */
export const TONIGHT_WAIT_MS = 2000;

/** The first three for Home's row, or null when the read fails or is late. */
export const firstTonight = async (
  read: Promise<TonightAnswer | null>,
): Promise<TonightAnswer | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), TONIGHT_WAIT_MS);
  });
  try {
    const answer = await Promise.race([read.catch(() => null), late]);
    return answer && { ...answer, bottles: threePicks(answer.bottles) };
  } finally {
    clearTimeout(timer);
  }
};

/** Whether the row is drawn: a drink, or the way back to those put away. */
export const hasTonight = (
  answer: TonightAnswer | null,
): answer is TonightAnswer =>
  answer !== null && (answer.bottles.length > 0 || answer.skipped > 0);

/** `YYYY-MM-DD` where the person is. */
const localToday = (now: number, timeZone: string): string => {
  const day = (zone: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
  try {
    return day(timeZone);
  } catch {
    return day("UTC");
  }
};

export const tonightAnswer = (
  data: ResultOf<typeof DrinkTonightQuery> | null | undefined,
  now: number,
  timeZone: string,
): TonightAnswer | null => {
  const tonight = data?.me?.drinkTonight;
  if (tonight == null) return null;
  const today = localToday(now, timeZone);
  return {
    bottles: tonight.picks.edges.map(({ node }) => tonightBottle(node, today)),
    skipped: tonight.skipped,
  };
};

// --- which three ------------------------------------------------------------

type Pick3 = Pick<TonightBottle, "itemId" | "type" | "reason">;

const REASONS = ["OPEN", "CLOSING", "RATED"] as const;

/**
 * The next drink for a slot: the first left with reason `from`, else of the
 * reasons after it. When the two kept are the same kind, another kind first.
 */
const fill = <B extends Pick3>(
  list: readonly B[],
  kept: readonly B[],
  from: number,
): B | null => {
  const left = list.filter(
    (bottle) => !kept.some((pick) => pick.itemId === bottle.itemId),
  );
  const [one, two] = kept;
  const crowded =
    kept.length === 2 && one?.type === two?.type ? one?.type : undefined;
  const order = [...REASONS.slice(from), ...REASONS.slice(0, from)];
  for (const avoid of crowded === undefined
    ? [undefined]
    : [crowded, undefined])
    for (const reason of order) {
      const hit = left.find(
        (bottle) => bottle.reason === reason && bottle.type !== avoid,
      );
      if (hit !== undefined) return hit;
    }
  return null;
};

/** One of each reason, in turn. */
export const threePicks = <B extends Pick3>(list: readonly B[]): B[] => {
  const picks: B[] = [];
  for (let slot = 0; slot < 3; slot += 1) {
    const next = fill(list, picks, slot);
    if (next !== null) picks.push(next);
  }
  return picks;
};

/** "Not tonight": the others keep their places, and the next takes the slot. */
export const swapped = <B extends Pick3>(
  list: readonly B[],
  picks: readonly B[],
  slot: number,
): B[] => {
  const gone = picks[slot];
  if (gone === undefined) return [...picks];
  const kept = picks.filter((_, at) => at !== slot);
  const next = fill(
    list.filter((bottle) => bottle.itemId !== gone.itemId),
    kept,
    REASONS.indexOf(gone.reason),
  );
  return next === null
    ? kept
    : picks.map((pick, at) => (at === slot ? next : pick));
};

/**
 * A fresh read under picks already on the screen: each that still fits keeps
 * its place, with what is new about it; the others' slots are filled.
 */
export const settled = <B extends Pick3>(
  list: readonly B[],
  picks: readonly B[],
): B[] => {
  const slots = picks.map((pick) =>
    list.find((bottle) => bottle.itemId === pick.itemId),
  );
  while (slots.length < 3) slots.push(undefined);
  for (const [at, held] of slots.entries()) {
    if (held !== undefined) continue;
    const kept = slots.filter((bottle) => bottle !== undefined);
    slots[at] =
      fill(
        list,
        kept,
        Math.max(
          0,
          REASONS.indexOf(picks[at]?.reason ?? REASONS[at] ?? "OPEN"),
        ),
      ) ?? undefined;
  }
  return slots.filter((bottle) => bottle !== undefined);
};

// --- at a cellar --------------------------------------------------------------

export type TonightScope = {
  /** Named only when it leaves some of your cellars out. */
  readonly name: string | null;
  /** One cellar's bottles: their tiles say where in it. */
  readonly single: boolean;
};

/** What the title says of the picked cellar (the server's rule for `cellarId`). */
export const tonightScope = (
  cellars: readonly Pick<WhereCellar, "id" | "name" | "place">[] | null,
  cellarId: string | null,
): TonightScope => {
  const all: TonightScope = { name: null, single: false };
  const at = cellars?.find((cellar) => cellar.id === cellarId);
  if (at === undefined || cellars === null) return all;
  const place = at.place ?? null;
  const here =
    place === null
      ? [at]
      : cellars.filter((cellar) => cellar.place?.id === place.id);
  if (here.length === cellars.length) return all;
  return here.length === 1
    ? { name: at.name, single: true }
    : { name: place?.name ?? null, single: false };
};

/** The row's second line, and the first words of its name. */
export const tonightLine = (picks: number): string =>
  picks === 0
    ? "All skipped until tomorrow"
    : picks === 1
      ? "Drink tonight"
      : `Drink tonight, and ${picks - 1} more`;
