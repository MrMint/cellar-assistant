import type {
  TierListItemsResult,
  TierListPick,
} from "@/components/tier-list/actions";
import type { TierListOptionNode } from "@/components/tier-list/useAllMyTierLists";

/** A place list of the viewer's that picks can go on. */
export type PickList = { id: string; name: string };

/**
 * The viewer's own place lists, by name: the pick bar's list picker
 * (Map-desktop `plan-select`, F-113), the lists the map's Mine chip reads.
 */
export function ownPlaceLists(
  lists: readonly TierListOptionNode[],
  viewerId: string | null,
): PickList[] {
  if (viewerId === null) return [];
  return lists
    .filter(
      (list) => list.listType === "place" && list.createdById === viewerId,
    )
    .map((list) => ({ id: list.id, name: list.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type AddPicksOutcome =
  | { ok: true; words: string; undoSeq: number | null }
  | { ok: false; words: string };

/**
 * F-113 (H5C-mapb-1): Add to a list puts the picks on one of your place
 * lists, unbanded and in pick order (as Save as list does), and says what
 * happened: how many went on, and how many were on it already.
 */
export async function addPicksToList(
  picks: readonly string[],
  list: PickList,
  addItems: (
    listId: string,
    picks: readonly TierListPick[],
  ) => Promise<TierListItemsResult>,
): Promise<AddPicksOutcome> {
  if (picks.length === 0) return { ok: false, words: "Pick a place first." };
  const result = await addItems(
    list.id,
    picks.map((id) => ({ id, entityType: "place", band: 0 })),
  );
  if (!result.success) return { ok: false, words: result.error };
  const name = list.name || "the list";
  const added =
    result.added === 0
      ? `Already on ${name}`
      : `Added ${result.added} to ${name}`;
  const skipped =
    result.added > 0 && result.skipped > 0
      ? ` · ${result.skipped} already on it`
      : "";
  return {
    ok: true,
    words: `${added}${skipped}`,
    undoSeq: result.added > 0 ? result.editSeq : null,
  };
}
