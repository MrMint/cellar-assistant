/**
 * Finish many (P6): the chips, the ready panel's words and the chooser's
 * numbers. Every count starts from the server's (`ToFinishSummary`). Pure:
 * `finish-many.test.ts`.
 */

import { formatCount } from "@/components/cellar/list/model";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { typeWords } from "@/components/drink-log/type-words";
import type { ToFinishSummary } from "@/lib/api/to-finish";
import {
  type Draft,
  type DraftNeed,
  fieldsOf,
  kindSpec,
  needWords,
  sureKind,
} from "./needs";

/** The batches this page speaks for: what puts drafts in, and the import. */
export const FINISH_BATCHES = ["CONFIRM_DRAFTS", "IMPORT"] as const;

/** The panel's row holds six: five photos, and how many more. */
export const READY_PHOTOS = 6;

/** What one pick can answer for many drafts at once. */
export type PickOf = "year" | "kind" | "cellar";

export type ChipKey = Exclude<DraftNeed, "PHOTO">;

export type NeedChip = {
  readonly key: ChipKey;
  readonly word: string;
  readonly count: number;
  /** The needs it lists: a failed photo is under No name (LB15). */
  readonly needs: readonly DraftNeed[];
  /** Names, matches and no name are answered one at a time. */
  readonly pick: PickOf | null;
};

const PICKS: Partial<Record<ChipKey, PickOf>> = {
  NO_YEAR: "year",
  NO_KIND: "kind",
  NO_CELLAR: "cellar",
};
export const PICK_WORDS: Readonly<Record<PickOf, string>> = {
  year: "Year",
  kind: "Kind",
  cellar: "Cellar",
};

/** Every need there is: the list asks for all but the ready ones. */
export const ANY_NEED: readonly DraftNeed[] = [
  "PHOTO",
  "SEVERAL_MATCHES",
  "NO_NAME",
  "CHECK_NAME",
  "NO_KIND",
  "NO_YEAR",
  "NO_CELLAR",
];
/** The board's order, for equal counts. */
const ORDER: readonly ChipKey[] = [
  "SEVERAL_MATCHES",
  "NO_YEAR",
  "CHECK_NAME",
  "NO_KIND",
  "NO_NAME",
  "NO_CELLAR",
];

/**
 * One chip per reason with drafts, most first. `loaded` are the ones the page
 * holds: a chip says "One match" once it holds all of that chip's.
 */
export const chipsOf = (
  needs: ToFinishSummary["needs"],
  loaded: readonly Draft[] = [],
): NeedChip[] =>
  ORDER.map((key): NeedChip => {
    const listed: DraftNeed[] = key === "NO_NAME" ? ["PHOTO", key] : [key];
    const count = needs
      .filter(({ need }) => listed.includes(need))
      .reduce((sum, each) => sum + each.count, 0);
    const held = loaded.filter(({ need }) => need === key);
    return {
      key,
      word: needWords(key, held.length === count ? held : []),
      needs: listed,
      pick: PICKS[key] ?? null,
      count,
    };
  })
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);

export const drinks = (n: number): string =>
  `${formatCount(n)} ${n === 1 ? "drink" : "drinks"}`;
/** `kind`: what they all are, for its own word (coffee comes in bags). */
export const bottles = (n: number, kind = ""): string => {
  const { container, containers } = typeWords(kind);
  return `${formatCount(n)} ${n === 1 ? container : containers}`;
};

type Counts = {
  readonly readyDrinks: number;
  readonly newDrinks: number;
};

/** "171 new drinks", and what adding them does to the shared catalog. */
export const readyTitle = ({ readyDrinks, newDrinks }: Counts): string =>
  newDrinks === readyDrinks
    ? `${formatCount(readyDrinks)} new ${readyDrinks === 1 ? "drink" : "drinks"}`
    : drinks(readyDrinks);

export const catalogWords = ({
  readyDrinks,
  newDrinks,
}: Counts): string | null =>
  newDrinks === 0
    ? null
    : newDrinks === readyDrinks
      ? "Added to the catalog everyone shares"
      : `${formatCount(newDrinks)} new to the catalog everyone shares`;

/** The button says bottles; drafts going in no cellar have none to say. */
export const addWords = (count: {
  readonly drinks: number;
  readonly bottles: number;
  readonly kind?: ApiItemType;
}): string =>
  `Add ${count.bottles > 0 || count.drinks === 0 ? bottles(count.bottles, count.kind) : drinks(count.drinks)}`;

/** The bottles a ready draft goes in as: none, when it goes in no cellar. */
export const bottlesOf = ({ cellarId, quantity }: Draft): number =>
  cellarId === null ? 0 : (quantity ?? 1);

export type ReadyCount = {
  readonly drinks: number;
  readonly bottles: number;
  /** R-603: one of them, when all come in the same thing; none says bottles. */
  readonly kind?: ApiItemType;
};

/**
 * What goes in: the server's count, less the ones cleared. `ready` are those
 * the page holds: they say what they come in once it holds them all.
 */
export const chosenCount = (
  { readyDrinks, readyBottles }: ToFinishSummary,
  cleared: readonly Draft[],
  ready: readonly Draft[] = [],
): ReadyCount => {
  const out = new Set(cleared.map(({ id }) => id));
  const [first, ...rest] = ready.filter(({ id }) => !out.has(id));
  const words = (draft: Draft) => typeWords(draft.itemType).containers;
  const alike =
    first !== undefined &&
    ready.length === readyDrinks &&
    rest.every((draft) => words(draft) === words(first));
  return {
    drinks: Math.max(0, readyDrinks - cleared.length),
    bottles: Math.max(
      0,
      readyBottles - cleared.reduce((sum, draft) => sum + bottlesOf(draft), 0),
    ),
    ...(alike ? { kind: first.itemType } : {}),
  };
};

/** "169 of 171 drinks"; "171 drinks" while every one goes in. */
export const chosenTitle = (chosen: number, all: number): string =>
  chosen === all ? drinks(all) : `${formatCount(chosen)} of ${drinks(all)}`;

export type ReadyGroup<D extends Draft = Draft> = {
  readonly id: string | null;
  readonly name: string;
  readonly drafts: readonly D[];
};

/** The chooser's groups, by cellar, in the panel's order. */
export const groupReady = <D extends Draft>(
  drafts: readonly D[],
  cellars: readonly { readonly id: string; readonly name: string }[],
): ReadyGroup<D>[] => {
  const ids = [
    ...cellars.map(({ id }) => id),
    ...drafts.map(({ cellarId }) => cellarId),
  ].filter(
    (id, at, all): id is string => id !== null && all.indexOf(id) === at,
  );
  return [...ids, null]
    .map((id) => ({
      id,
      name:
        id === null
          ? "Just the catalog"
          : (cellars.find((cellar) => cellar.id === id)?.name ?? "A cellar"),
      drafts: drafts.filter((draft) => draft.cellarId === id),
    }))
    .filter((group) => group.drafts.length > 0);
};

const yearOf = (draft: Draft): string | null => {
  const { vintage } = fieldsOf(draft.draftFields).attributes ?? {};
  if (draft.vintageAnswer === "NON_VINTAGE") return "No vintage";
  return typeof vintage === "string" || typeof vintage === "number"
    ? (/^\d{4}/.exec(String(vintage))?.[0] ?? null)
    : null;
};

/** The chooser row's facts: "6 bottles · 2006 · Red · Bodega Norton". */
export const readyFacts = (draft: Draft): string => {
  const fields = fieldsOf(draft.draftFields);
  const { style } = kindSpec(draft.itemType);
  const value = fields.attributes?.[style.key];
  const count = bottlesOf(draft);
  return [
    count > 0 ? bottles(count, draft.itemType) : null,
    yearOf(draft),
    typeof value === "string" && value !== "" ? style.words(value) : null,
    fields.brandName ?? draft.displayMaker,
  ]
    .filter((fact) => fact !== null && fact !== "")
    .join(" · ");
};

export const readyName = (draft: Draft): string =>
  fieldsOf(draft.draftFields).name ?? draft.displayName ?? "No name";

/** This year and the 79 before it: the year sheet scrolls. */
export const yearsFrom = (year: number): number[] =>
  Array.from({ length: 80 }, (_, back) => year - back);

/** The kinds that can't go in without a style: the pick goes on to it. */
export const asksStyle = (kind: ApiItemType): boolean =>
  kindSpec(kind).styleRequired;

/** The rows a kind pick can answer: a row that has another kind keeps it (F3). */
export const takesKind = <D extends Draft>(
  drafts: readonly D[],
  kind: ApiItemType,
): D[] => drafts.filter((draft) => (sureKind(draft) ?? kind) === kind);

/** "22 set to No vintage", by what the batch says it did. */
export const setWords = (done: number, asked: number, to: string): string => {
  const left = asked - done;
  if (done === 0) {
    return asked === 1 ? "It wasn’t changed" : "None were changed";
  }
  return left > 0
    ? `${formatCount(done)} set to ${to}. ${formatCount(left)} ${left === 1 ? "wasn’t" : "weren’t"} changed.`
    : `${formatCount(done)} set to ${to}`;
};
