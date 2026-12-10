/**
 * The words and shapes of flavour (decisions build, part J; boards
 * Cellars-Flavour and Taste): an item's level per axis, and a person's lean
 * per type with its floor. Pure, so the item page and the Taste page draw the
 * same words from the same lexicon, and the tests read them without a DOM.
 *
 * User-facing words are US spelling ("Flavor"); identifiers keep `flavour`
 * (N23). Every word comes from `FLAVOUR_AXES` (`@cellar-assistant/contracts`),
 * never a copy.
 */
import { FLAVOUR_AXES } from "@cellar-assistant/contracts/flavour";
import { FLAVOUR_LEAN_MIN_ITEMS } from "@cellar-assistant/contracts/taste";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

export { FLAVOUR_LEAN_MIN_ITEMS };

/** The kit's kind order (Taste board): the type strip reads in it. */
export const KIT_TYPE_ORDER: readonly ApiItemType[] = [
  "BEER",
  "WINE",
  "SPIRIT",
  "COFFEE",
  "TEA",
  "SAKE",
];

const NOUN: Record<ApiItemType, { one: string; many: string }> = {
  BEER: { one: "beer", many: "beers" },
  WINE: { one: "wine", many: "wines" },
  SPIRIT: { one: "spirit", many: "spirits" },
  COFFEE: { one: "coffee", many: "coffees" },
  TEA: { one: "tea", many: "teas" },
  SAKE: { one: "sake", many: "sakes" },
};

const TYPE_WORD: Record<ApiItemType, string> = {
  BEER: "Beer",
  WINE: "Wine",
  SPIRIT: "Spirit",
  COFFEE: "Coffee",
  TEA: "Tea",
  SAKE: "Sake",
};

export const typeWord = (type: ApiItemType): string => TYPE_WORD[type];

/** The lexicon's axes for a type: id and label, in lexicon order. */
export const axesOf = (
  type: ApiItemType,
): readonly { readonly id: string; readonly label: string }[] =>
  FLAVOUR_AXES[type];

/** The lexicon's word for `level` on an axis; `null` for an unknown axis. */
export const levelWord = (
  type: ApiItemType,
  axis: string,
  level: number,
): string | null => {
  const found = FLAVOUR_AXES[type].find((a) => a.id === axis);
  if (found === undefined) return null;
  const at = Math.max(0, Math.min(4, Math.round(level)));
  return found.levels[at] ?? null;
};

// ---------------------------------------------------------------------------
// An item's flavour (board Cellars-Flavour)

export type ItemFlavourRow =
  | {
      readonly kind: "known";
      readonly axis: string;
      readonly label: string;
      readonly level: number;
      readonly word: string;
      /** How many of the four cells are lit: level k lights k (0 lights none). */
      readonly lit: number;
    }
  | { readonly kind: "unknown"; readonly axis: string; readonly label: string };

/**
 * One row per axis of the type, in lexicon order, or `null` when the section
 * is not drawn: no profile, or every axis unknown (a gap that says nothing).
 * An axis the profile does not name reads as unknown, so every item of a type
 * keeps the same shape.
 */
export const itemFlavourRows = (
  type: ApiItemType,
  axes:
    | readonly { readonly axis: string; readonly level: number | null }[]
    | null,
): ItemFlavourRow[] | null => {
  if (axes === null) return null;
  const levels = new Map(axes.map((a) => [a.axis, a.level]));
  const rows = FLAVOUR_AXES[type].map((axis): ItemFlavourRow => {
    const level = levels.get(axis.id);
    if (level === null || level === undefined) {
      return { kind: "unknown", axis: axis.id, label: axis.label };
    }
    const at = Math.max(0, Math.min(4, Math.round(level)));
    return {
      kind: "known",
      axis: axis.id,
      label: axis.label,
      level: at,
      word: axis.levels[at] ?? "",
      lit: at,
    };
  });
  return rows.some((row) => row.kind === "known") ? rows : null;
};

// ---------------------------------------------------------------------------
// A person's lean (board Taste, "Your flavor")

export type TypeLean = {
  readonly type: ApiItemType;
  /** Rated items of the type with a flavour profile. */
  readonly items: number;
  /** Rated items of the type. */
  readonly rated: number;
  readonly axes: readonly {
    readonly axis: string;
    readonly label: string;
    readonly lean: number;
  }[];
};

export type LeanRow = {
  readonly axis: string;
  readonly label: string;
  /** The lexicon's level word nearest the mean: round((lean + 1) × 2). */
  readonly word: string;
  /** The fill, as percentages of the track: from the centre toward an end. */
  readonly left: number;
  readonly width: number;
};

export type LeanPanel =
  | {
      readonly kind: "lean";
      readonly type: ApiItemType;
      /** "Your 79 rated beers with a flavor read lean" */
      readonly from: string;
      readonly rows: readonly LeanRow[];
    }
  | {
      readonly kind: "floor";
      readonly type: ApiItemType;
      /** Lit cells of {@link FLAVOUR_LEAN_MIN_ITEMS}. */
      readonly lit: number;
      /** "6 of 8 rated", shown only when the type is short of ratings. */
      readonly count: string | null;
      readonly cellsLabel: string;
      readonly line: string;
    };

const clampLean = (lean: number): number => Math.max(-1, Math.min(1, lean));

export const leanRow = (
  type: ApiItemType,
  axis: {
    readonly axis: string;
    readonly label: string;
    readonly lean: number;
  },
): LeanRow | null => {
  const lean = clampLean(axis.lean);
  const word = levelWord(type, axis.axis, (lean + 1) * 2);
  if (word === null) return null;
  return {
    axis: axis.axis,
    label: axis.label,
    word,
    left: lean < 0 ? 50 + lean * 50 : 50,
    width: Math.abs(lean) * 50,
  };
};

/** Whether a type's lean can be drawn: past the floor with an axis to show. */
export const leanReady = (lean: TypeLean): boolean =>
  lean.items >= FLAVOUR_LEAN_MIN_ITEMS &&
  lean.axes.some((axis) => leanRow(lean.type, axis) !== null);

/**
 * The panel for one type: its lean rows, or the floor card. The floor has two
 * causes and each its own words (L12, L48, critic B2): too few rated asks for
 * ratings; rated enough but too few read says how many are read and asks for
 * nothing, because more ratings would not help.
 */
export const leanPanel = (lean: TypeLean): LeanPanel => {
  const { one, many } = NOUN[lean.type];
  const min = FLAVOUR_LEAN_MIN_ITEMS;
  if (leanReady(lean)) {
    return {
      kind: "lean",
      type: lean.type,
      from: `Your ${lean.items} rated ${lean.items === 1 ? one : many} with a flavor read lean`,
      rows: lean.axes.flatMap((axis) => leanRow(lean.type, axis) ?? []),
    };
  }
  if (lean.rated < min) {
    const more = min - lean.rated;
    return {
      kind: "floor",
      type: lean.type,
      lit: lean.rated,
      count: `${lean.rated} of ${min} rated`,
      cellsLabel: `${lean.rated} of ${min} rated`,
      line: `Rate ${more} more ${more === 1 ? one : many} to see your ${one} lean`,
    };
  }
  if (lean.items < min) {
    return {
      kind: "floor",
      type: lean.type,
      lit: lean.items,
      count: null,
      cellsLabel: `${lean.items} of ${min} with a flavor read`,
      line: `${lean.items} of your ${lean.rated} ${many} have a flavor read · ${min} needed`,
    };
  }
  // Read enough items, but no axis is known on 8 of them (L48's sparse-axis
  // rule): the "not read yet" case, still asking for nothing.
  return {
    kind: "floor",
    type: lean.type,
    lit: min,
    count: null,
    cellsLabel: `${lean.items} with a flavor read`,
    line: `Your ${many} don’t have enough of a flavor read yet`,
  };
};

/** The types the strip shows, in the kit's order. */
export const leanTypes = (byType: readonly TypeLean[]): TypeLean[] =>
  KIT_TYPE_ORDER.flatMap((type) => byType.find((t) => t.type === type) ?? []);
