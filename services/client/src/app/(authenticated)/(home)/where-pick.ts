/**
 * Home's where-block (HOM-3) as data: what "You're at" says, from MC-where
 * (`useWhere()`), the viewer's cellars, and the last pick made in the where
 * sheet.
 *
 * A pick in the sheet is the person saying where they are, so it wins over
 * what the app guessed (the last cellar visited, a place within 150 m) for a
 * few hours, then the guess takes over again. A cellar pick also becomes the
 * last cellar visited (`rememberLastCellar`), so ＋ takes its "Into …" from
 * it; a place pick lives here only (hand-off: MC-where has no place setter).
 */

export type WhereCellar = {
  readonly id: string;
  readonly name: string;
  readonly itemCount: number;
};

export type WherePlace = { readonly id: string; readonly name: string };

/** What the sheet remembers, with when it was picked (ms). */
export type WherePick =
  | { readonly kind: "cellar"; readonly id: string; readonly at: number }
  | {
      readonly kind: "place";
      readonly id: string;
      readonly name: string;
      readonly at: number;
    };

/** What the block draws. */
export type WhereState =
  | { readonly kind: "place"; readonly place: WherePlace }
  | { readonly kind: "cellar"; readonly cellar: WhereCellar }
  /** "Where are you?", with "At <fallback>" when the viewer has a cellar. */
  | { readonly kind: "unknown"; readonly fallback: WhereCellar | null };

/** How long a pick outweighs the app's own guess. */
export const PICK_TTL_MS = 3 * 60 * 60 * 1000;

/** The localStorage key holding the sheet's last pick. */
export const WHERE_PICK_KEY = "ca-home-where-pick";

/** A stored pick, or undefined when absent, unreadable or stale. */
export const parseWherePick = (
  raw: string | null | undefined,
  now: number,
): WherePick | undefined => {
  if (raw == null || raw === "") return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const pick = value as Record<string, unknown>;
  if (typeof pick.id !== "string" || pick.id === "") return undefined;
  if (typeof pick.at !== "number" || !Number.isFinite(pick.at)) {
    return undefined;
  }
  if (pick.at > now || now - pick.at > PICK_TTL_MS) return undefined;
  if (pick.kind === "cellar") {
    return { kind: "cellar", id: pick.id, at: pick.at };
  }
  if (pick.kind === "place" && typeof pick.name === "string") {
    return { kind: "place", id: pick.id, name: pick.name, at: pick.at };
  }
  return undefined;
};

/** The viewer's cellars A to Z, as the sheet lists them. */
export const cellarsAtoZ = (cellars: readonly WhereCellar[]): WhereCellar[] =>
  [...cellars].sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
  );

/** "Where are you?"'s one-tap guess: the cellar holding the most. */
const biggestCellar = (cellars: readonly WhereCellar[]): WhereCellar | null =>
  cellars.reduce<WhereCellar | null>(
    (best, cellar) =>
      best === null || cellar.itemCount > best.itemCount ? cellar : best,
    null,
  );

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
  return { kind: "unknown", fallback: biggestCellar(cellars) };
};

/** A cellar's line in the sheet: "27 items", "1 item", "Empty". */
export const cellarCountLine = (itemCount: number): string =>
  itemCount <= 0
    ? "Empty"
    : `${itemCount} ${itemCount === 1 ? "item" : "items"}`;

/** A place's distance in the sheet: "35 m", "1.2 km". */
export const distanceLine = (metres: number): string =>
  metres < 1000
    ? `${Math.max(0, Math.round(metres))} m`
    : `${(metres / 1000).toFixed(1)} km`;

/** Add's href for "Rate a drink here" and "Scan menu" at a place. */
export const placeAddHref = (placeId: string, mode: "bottle" | "menu") =>
  `/add?${new URLSearchParams({ mode, place: placeId }).toString()}`;
