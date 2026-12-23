import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { TierListPick } from "@/components/tier-list/actions";
import type { TierListEntityType } from "@/components/tier-list/constants";
import { bandForScore } from "@/components/tier-list/history";
import type { DiaryEntry } from "../adapter";
import type { ListBottle } from "./model";

/** One ticked bottle, and what an action on it needs to know. */
export type Pick = {
  id: string;
  /** The cellar it is in. */
  cellarId: string | null;
  itemId: string;
  type: ApiItemType;
  /** Your rating, or null when not rated. */
  rating: number | null;
  finished: boolean;
  /** When it was finished, for a row of the diary: this finish, no other. */
  emptyAt?: string | null;
};

/** What one tick box stands for: a tile's bottles, or one diary row's. */
export type PickTile = { key: string; bottles: readonly Pick[] };

/** A tile's box: ticked, not, or some of its bottles ("mixed"). */
export type PickMark = boolean | "mixed";
export type PickMarks = ReadonlyMap<string, PickMark>;

/** A tile's bottles, each on its own: a x3 tile is three. */
export const pickTileOf = (
  tile: ListBottle,
  cellarId: string | null,
): PickTile => {
  const pick = (id: string, finished: boolean): Pick => ({
    id,
    cellarId: tile.cellar?.id ?? cellarId,
    itemId: tile.itemId,
    type: tile.type,
    rating: tile.rating,
    finished,
  });
  return {
    key: tile.key,
    bottles:
      tile.bottles !== undefined && tile.bottles.length > 0
        ? tile.bottles.map((b) => pick(b.id, b.finished === true))
        : (tile.bottleIds ?? [tile.key]).map((id) => pick(id, false)),
  };
};

/** How a tile's box is drawn. A tile of no bottles is never ticked. */
export const markOf = (
  tile: PickTile,
  ticked: ReadonlyMap<string, unknown>,
): PickMark => {
  const on = tile.bottles.filter((b) => ticked.has(b.id)).length;
  if (on === 0) return false;
  return on === tile.bottles.length ? true : "mixed";
};

export const bottlesIn = (tiles: readonly PickTile[]): Pick[] =>
  tiles.flatMap((tile) => tile.bottles);

/** What goes on a list of one kind: each rated drink once, in its band. */
export type KindPicks = {
  kind: TierListEntityType;
  /** How many bottles of it are ticked. */
  bottles: number;
  picks: TierListPick[];
  /** Drinks with no rating: a list ranks what you rated. */
  unrated: number;
};

/** The ticked bottles by kind, in the order they were ticked. */
export const listPicks = (picks: readonly Pick[]): KindPicks[] => {
  const kinds = new Map<ApiItemType, Pick[]>();
  for (const pick of picks) {
    const kept = kinds.get(pick.type);
    if (kept === undefined) kinds.set(pick.type, [pick]);
    else kept.push(pick);
  }
  return Array.from(kinds, ([type, bottles]) => {
    const kind = type.toLowerCase() as TierListEntityType;
    const items = Array.from(
      new Map(bottles.map((b) => [b.itemId, b])).values(),
    );
    const rated = items.flatMap((b) =>
      b.rating === null
        ? []
        : [{ id: b.itemId, entityType: kind, band: bandForScore(b.rating) }],
    );
    return {
      kind,
      bottles: bottles.length,
      picks: rated,
      unrated: items.length - rated.length,
    };
  });
};

/** A row of the Finished diary: one bottle. */
export const diaryTile = (
  cell: DiaryEntry["cell"],
  cellarId: string,
): PickTile => ({
  key: cell.item.id,
  bottles: [
    {
      id: cell.item.id,
      cellarId,
      itemId: cell.item.itemId,
      type: cell.type,
      rating: cell.item.myScore ?? null,
      finished: true,
      emptyAt: cell.bottle.emptyAt ?? null,
    },
  ],
});
