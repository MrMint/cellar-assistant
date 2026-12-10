import type {
  WhereCellar as KeptCellar,
  WherePick,
} from "@/components/capture/where";
import { formatDistanceIn, type Units } from "@/components/user/distance";

/**
 * Home's where-block (HOM-3) as data: what "You're at" says, from MC-where
 * (`useWhere()`), the viewer's cellars, and the last pick made in the where
 * sheet.
 *
 * A pick in the sheet is the person saying where they are, so it wins over
 * what the app guessed (the last cellar visited, a place within 150 m) for a
 * few hours, then the guess takes over again. A cellar pick also becomes the
 * last cellar visited, and a place pick is where ＋ files next: MC-where
 * keeps the pick (`rememberWherePick`), so ＋ and this block agree.
 */

export type { WherePick } from "@/components/capture/where";

/**
 * A cellar as the block and sheet use it: MC-where's kept cellar
 * (`useWhereCellars`), whose noun, people and home mark are optional so a
 * bare `{ id, name, itemCount }` still reads.
 */
export type WhereCellar = Pick<KeptCellar, "id" | "name" | "itemCount"> &
  Partial<Pick<KeptCellar, "noun" | "with" | "home">>;
export {
  PICK_TTL_MS,
  parseWherePick,
  WHERE_PICK_KEY,
} from "@/components/capture/where";

export type WherePlace = { readonly id: string; readonly name: string };

/** What the block draws. */
export type WhereState =
  | { readonly kind: "place"; readonly place: WherePlace }
  | { readonly kind: "cellar"; readonly cellar: WhereCellar }
  /** "Where are you?", with "At <fallback>" when the viewer has a cellar. */
  | { readonly kind: "unknown"; readonly fallback: WhereCellar | null };

/** The viewer's cellars A to Z, as the sheet lists them. */
export const cellarsAtoZ = (cellars: readonly WhereCellar[]): WhereCellar[] =>
  [...cellars].sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
  );

/**
 * "Where are you?"'s one-tap guess (FI1-9): the viewer's home cellar, the
 * first one they made; else the first they keep.
 */
const homeCellar = (cellars: readonly WhereCellar[]): WhereCellar | null =>
  cellars.find((cellar) => cellar.home === true) ?? cellars[0] ?? null;

/**
 * What the block says. A fresh pick first; then a place you are at; then the
 * cellar MC-where names, if it is one of yours; else "Where are you?". A
 * picked cellar that is no longer yours falls through to the guesses.
 */
export const whereState = ({
  where,
  pick,
  cellars,
}: {
  where: { readonly cellarId?: string; readonly place?: WherePlace };
  pick: WherePick | undefined;
  cellars: readonly WhereCellar[];
}): WhereState => {
  const cellarById = (id: string | undefined) =>
    id === undefined ? undefined : cellars.find((cellar) => cellar.id === id);
  if (pick?.kind === "place") {
    return { kind: "place", place: { id: pick.id, name: pick.name } };
  }
  const picked = cellarById(pick?.id);
  if (picked !== undefined) return { kind: "cellar", cellar: picked };
  if (where.place !== undefined) return { kind: "place", place: where.place };
  const guessed = cellarById(where.cellarId);
  if (guessed !== undefined) return { kind: "cellar", cellar: guessed };
  return { kind: "unknown", fallback: homeCellar(cellars) };
};

const ONE: Record<KeptCellar["noun"], string> = {
  items: "item",
  bottles: "bottle",
  bags: "bag",
};

/** "With Sam", "With Sam and Alex", "With Sam and 2 more". */
export const withLine = (people: readonly string[]): string | null => {
  if (people.length === 0) return null;
  if (people.length === 1) return `With ${people[0]}`;
  if (people.length === 2) return `With ${people[0]} and ${people[1]}`;
  return `With ${people[0]} and ${people.length - 1} more`;
};

/**
 * A cellar's line in the sheet (Landing where-sheet): "27 bottles",
 * "3 bags", "12 items · With Sam", "Empty".
 */
export const cellarCountLine = (
  cellar: Pick<WhereCellar, "itemCount" | "noun" | "with">,
): string => {
  const noun = cellar.noun ?? "items";
  const count =
    cellar.itemCount <= 0
      ? "Empty"
      : `${cellar.itemCount} ${cellar.itemCount === 1 ? ONE[noun] : noun}`;
  const people = withLine(cellar.with ?? []);
  return people === null ? count : `${count} · ${people}`;
};

/**
 * The place block's line under the name (Landing `bar`): "Cocktail bar ·
 * Madison · Not ranked", or "… · #48" when it is on one of your lists. A
 * part it has no word for is left out.
 */
export const placeFactsLine = (facts: {
  readonly kind: string | null;
  readonly city: string | null;
  readonly rank: number | null;
}): string =>
  [
    facts.kind,
    facts.city,
    facts.rank === null ? "Not ranked" : `#${facts.rank}`,
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");

/** A place's distance in the sheet: "35 m", "1.2 km", or "0.4 mi" (F-158). */
export const distanceLine = (metres: number, units: Units = "km"): string => {
  if (units === "mi") return formatDistanceIn(Math.max(0, metres), units);
  return metres < 1000
    ? `${Math.max(0, Math.round(metres))} m`
    : `${(metres / 1000).toFixed(1)} km`;
};

/** Add's href for "Rate a drink here" and "Scan menu" at a place. */
export const placeAddHref = (placeId: string, mode: "bottle" | "menu") =>
  `/add?${new URLSearchParams({ mode, place: placeId }).toString()}`;
