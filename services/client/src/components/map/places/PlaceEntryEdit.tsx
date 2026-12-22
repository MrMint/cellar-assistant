"use client";

import { useRef } from "react";
import { useQuery } from "urql";
import { notify } from "@/components/app/notify";
import { BandSheet } from "@/components/app/parts/BandSheet";
import { type Band, bandName } from "@/components/app/parts/Rank";
import { useTierListActions } from "@/components/tier-list/actions";
import { bandMapOf, rankOf } from "@/components/tier-list/adapter";
import { ListRanksQuery } from "@/components/tier-list/lists/queries";
import { UnratedBandSheet } from "@/components/tier-list/UnratedBandSheet";
import { useReread } from "@/hooks/useReread";
import { unwrapResult } from "@/lib/api/result";
import type { PlaceListEntry } from "./PlaceSections";
import { planBandChange, planRemove } from "./place-entry-edit";

export type PlaceEntryEditMode = "band" | null;

const asBand = (band: number): Band | null =>
  band >= 1 && band <= 5 ? (band as Band) : null;

/**
 * MAP-34: takes the entry Your rank shows (`own[0]`) off its list at once.
 * The toast's Undo takes back that very removal (its edit seq), so the entry
 * returns to its band and place.
 */
export function useRemovePlaceEntry({
  placeName,
  own,
  onChanged,
}: {
  placeName: string;
  own: readonly PlaceListEntry[];
  onChanged: () => void;
}): () => Promise<void> {
  const { removeItemFromTierListAction, undoAction } = useTierListActions();
  const busy = useRef(false);
  return async () => {
    const entry = own[0];
    const plan = entry === undefined ? null : planRemove(own, entry.id);
    if (plan === null || busy.current) return;
    busy.current = true;
    const result = await removeItemFromTierListAction(plan.id, plan.tierListId);
    busy.current = false;
    if (!result.success) {
      notify(result.error ?? "Couldn't remove it. Try again.", {
        tone: "error",
      });
      return;
    }
    const listName = entry?.tier_list?.name ?? "the list";
    const undo = async (seq: number) => {
      const undone = await undoAction(plan.tierListId, seq);
      if (!undone.success) {
        notify("Couldn’t undo that removal", {
          tone: "error",
          description: undone.error,
        });
        return;
      }
      onChanged();
    };
    const seq = result.editSeq;
    notify(`Removed from ${listName}`, {
      undo: seq == null ? undefined : () => void undo(seq),
      actionAriaLabel: `Undo removing ${placeName} from ${listName}`,
    });
    onChanged();
  };
}

/**
 * F-201: the place More sheet's "Change the band" (the band sheet) for the
 * viewer's entry the rank block shows, `own[0]`. Every write goes through
 * `planBandChange` / `planRemove`, which refuse an entry that is not on one
 * of the viewer's own lists.
 */
export function PlaceEntryEdit({
  placeName,
  own,
  mode,
  onModeChange,
  onChanged,
  onRemove,
}: {
  placeName: string;
  own: readonly PlaceListEntry[];
  mode: PlaceEntryEditMode;
  onModeChange: (mode: PlaceEntryEditMode) => void;
  onChanged: () => void;
  onRemove: () => void;
}) {
  const entry = own[0] ?? null;
  const listId = entry?.tier_list?.id ?? "";
  const listName = entry?.tier_list?.name ?? "";
  const [{ data }] = useQuery({
    query: ListRanksQuery,
    variables: { id: listId },
    pause: listId === "" || mode === null,
  });
  const reread = useReread(ListRanksQuery, { id: listId });
  const { reorderBandAction } = useTierListActions();

  if (entry === null) return null;

  const list = unwrapResult(data?.tierList, "TierList");
  const rows = list.ok ? list.data.items.edges.map((edge) => edge.node) : [];
  const counts: Partial<Record<Band, number>> = {};
  for (const row of rows) {
    const band = asBand(row.band);
    if (band !== null) counts[band] = (counts[band] ?? 0) + 1;
  }
  const rank = rankOf(bandMapOf(rows), entry.id) ?? 0;

  const choose = async (band: Band) => {
    const plan = planBandChange(own, entry.id, rows, band);
    if (plan === null) return;
    const result = await reorderBandAction(plan.call, plan.tierListId);
    if (!result.success) {
      notify(result.error ?? "Couldn't move it. Try again.", {
        tone: "error",
      });
      return;
    }
    notify(`Moved to ${bandName(band)} · #${plan.rank} · ${placeName}`);
    void reread();
    onChanged();
  };

  const sheetOpen = (open: boolean) => onModeChange(open ? "band" : null);
  const current = asBand(entry.band);

  return current !== null ? (
    <BandSheet
      open={mode === "band"}
      onOpenChange={sheetOpen}
      subject={placeName}
      rank={rank}
      band={current}
      listType="place"
      listName={listName}
      counts={counts}
      onChoose={(band) => void choose(band)}
      onRemove={onRemove}
    />
  ) : (
    <UnratedBandSheet
      open={mode === "band"}
      onOpenChange={sheetOpen}
      subject={placeName}
      rank={rank}
      listName={listName}
      counts={counts}
      onChoose={(band) => void choose(band)}
      onRemove={onRemove}
    />
  );
}
