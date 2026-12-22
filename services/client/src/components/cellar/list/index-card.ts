import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import type { LabelPlateData } from "@/lib/items/label-plate";
import { canAddToCellar, cellarGroupCell } from "../adapter";
import { CellarCardFragment, type CellarIndexCardFragment } from "../fragments";
import type { CellarAccessProps } from "./CellarAccess";
import { formatCount, KIND_ORDER } from "./model";

/** One square of a card's mosaic: the bottle's photo, else its plate. */
export type MosaicCell = {
  key: string;
  type: ApiItemType;
  name: string;
  photoUrl: string | null;
  /** The photo's stored placeholder, blurred while it loads. */
  photoPlaceholder: string | null;
  plate: LabelPlateData | null;
};

/** A card of the cellars index (lot-cellars-shelves-01). */
export type IndexCard = {
  id: string;
  name: string;
  /** The viewer may edit it: the creator or a co-owner. */
  mine: boolean;
  /** Whose it is, on a friend's card; null on the viewer's own. */
  owner: { name: string; avatarUrl: string | null } | null;
  /**
   * On a card of the viewer's own: the other people who keep it with them
   * (the creator and co-owners, less the viewer), for "With Maya Chen".
   */
  sharedWith: string[];
  /** CELLAR-21: who may see it, on a card of the viewer's own; else null. */
  privacy: CellarAccessProps["privacy"];
  /** Where it is; null when unset, or not the viewer's to see. */
  place: string | null;
  bottles: number;
  open: number;
  /** Finished bottles, for "Nothing left in …" (V3-22). */
  finished: number;
  /** Kinds in the owner's order, none hidden as zero. */
  kinds: { type: ApiItemType; label: string; count: number }[];
  mosaic: MosaicCell[];
};

const COUNT_KEYS = {
  BEER: "beer",
  WINE: "wine",
  SPIRIT: "spirit",
  COFFEE: "coffee",
  TEA: "tea",
  SAKE: "sake",
} as const satisfies Record<ApiItemType, string>;

/** A `CellarIndexCard` node → the card. */
export const indexCardFromNode = (
  data: FragmentOf<typeof CellarIndexCardFragment>,
  viewerId: string,
): IndexCard => {
  // `open` and `recent` are the index's own reads; a node without them (an
  // older cache entry) is a card with no mosaic and nothing open.
  const node = data as unknown as {
    finishedCount?: number | null;
    open?: { bottleCount: number } | null;
    recent?: {
      edges: readonly {
        node: Parameters<typeof cellarGroupCell>[0];
      }[];
    } | null;
  };
  const cellar = readFragment(CellarCardFragment, data as never);
  const counts = cellar.itemCounts;
  const mine = canAddToCellar(cellar, viewerId);
  const creator = cellar.createdBy;
  const keepers = [
    ...(creator === null || creator === undefined
      ? []
      : [{ id: creator.id, name: creator.displayName }]),
    ...(cellar.coOwners?.edges ?? []).map(({ node: person }) => ({
      id: person.id,
      name: person.displayName,
    })),
  ];
  const sharedWith = mine
    ? keepers
        .filter((person) => person.id !== viewerId)
        .map((person) => person.name)
        .filter((name, index, names) => names.indexOf(name) === index)
    : [];
  return {
    id: cellar.id,
    name: cellar.name,
    mine,
    owner:
      mine || creator === null || creator === undefined
        ? null
        : { name: creator.displayName, avatarUrl: creator.avatarUrl ?? null },
    sharedWith,
    privacy: mine ? cellar.privacy : null,
    place: cellar.place?.displayName ?? cellar.place?.name ?? null,
    bottles: counts?.total ?? 0,
    open: node.open?.bottleCount ?? 0,
    finished: node.finishedCount ?? 0,
    kinds: KIND_ORDER.map((type) => ({
      type,
      label: itemTypeLabel(type),
      count: counts?.[COUNT_KEYS[type]] ?? 0,
    })).filter((kind) => kind.count > 0),
    mosaic: (node.recent?.edges ?? []).map(({ node: group }) => {
      const cell = cellarGroupCell(group);
      return {
        key: cell.item.id,
        type: cell.type,
        name: cell.item.name,
        photoUrl: cell.item.displayImageUrl ?? null,
        photoPlaceholder: cell.item.placeholder ?? null,
        plate: cell.item.plate ?? null,
      };
    }),
  };
};

/** Coffee and tea come in bags; everything else the index counts is a bottle. */
const BAGGED: readonly ApiItemType[] = ["COFFEE", "TEA"];

/**
 * The card's count (D18, L7: a cellar counts bottles): "27 bottles", "1
 * bottle", or "24 bags" when everything in it comes in bags (coffee, tea);
 * "Empty" for none.
 */
export const cardCountNoun = (
  card: Pick<IndexCard, "bottles" | "kinds">,
): string => {
  if (card.bottles === 0) return "Empty";
  const bagged =
    card.kinds.length > 0 &&
    card.kinds.every((kind) => BAGGED.includes(kind.type));
  const [one, many] = bagged ? ["bag", "bags"] : ["bottle", "bottles"];
  return `${formatCount(card.bottles)} ${card.bottles === 1 ? one : many}`;
};

/** "27 bottles · 5 open"; "Empty" for none; no "0 open" (D18). */
export const cardCountLine = (
  card: Pick<IndexCard, "bottles" | "open" | "kinds">,
) => {
  const count = cardCountNoun(card);
  return card.bottles > 0 && card.open > 0
    ? `${count} · ${formatCount(card.open)} open`
    : count;
};

/** "With Maya Chen", "With Maya Chen and Sam", "With Maya Chen and 2 others". */
export const sharedWithLabel = (names: readonly string[]): string | null => {
  const [first, ...rest] = names;
  if (first === undefined) return null;
  if (rest.length === 0) return `With ${first}`;
  if (rest.length === 1) return `With ${first} and ${rest[0]}`;
  return `With ${first} and ${rest.length} others`;
};

const PLURAL: Record<ApiItemType, [string, string]> = {
  BEER: ["beer", "beers"],
  WINE: ["wine", "wines"],
  SPIRIT: ["spirit", "spirits"],
  COFFEE: ["coffee", "coffees"],
  TEA: ["tea", "teas"],
  SAKE: ["sake", "sakes"],
};

/**
 * The card's second line (Cellars-Shelves card, line 2): the kinds in the
 * owner's order, "3 beers · 21 wines · 1 tea"; a single kind is its name
 * alone, "Wine"; nothing for an empty cellar.
 */
export const cardKindsLine = (card: Pick<IndexCard, "kinds">): string => {
  const [only, ...more] = card.kinds;
  if (only === undefined) return "";
  if (more.length === 0) return only.label;
  return card.kinds
    .map(({ type, count }) => {
      const [one, many] = PLURAL[type];
      return `${formatCount(count)} ${count === 1 ? one : many}`;
    })
    .join(" · ");
};

/**
 * The index's order (Cellars-Shelves note: "empty cellars sort last",
 * STATES-11): the server's (yours first, then recent activity, D13), with
 * the empty cellars moved after the rest, in the same order among themselves.
 */
export const emptyCellarsLast = <T extends Pick<IndexCard, "bottles">>(
  cards: readonly T[],
): T[] => [
  ...cards.filter((card) => card.bottles > 0),
  ...cards.filter((card) => card.bottles === 0),
];

/**
 * The index's section heads, "Drink soon", "Yours", "From friends"
 * (Cellars-Shelves: 22/26 at 300), shared by the page, its loading shell
 * and the Drink soon panel.
 */
export const CELLARS_SECTION_HEAD = "t-section m-0 min-w-0 text-ink";
