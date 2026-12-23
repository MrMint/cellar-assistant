"use client";

import { useState } from "react";
import { notify } from "@/components/app/notify";
import { AddedToday } from "./AddedToday";
import { ListBody, type ListView as View } from "./ListBody";
import type { ListBottle, ListSection, Shelf } from "./model";
import type { PickMarks } from "./picks";
import { type ListOverlay, useBottleKeyWrites } from "./rate";
import { ShelfTable, type TableSort, useTableRatingClear } from "./ShelfTable";
import { Shelves } from "./Shelves";

/** The table; its Rating cell reads the row's own review before it writes. */
function RatedTable({
  sections,
  sort,
  onSort,
  onOpen,
  selectedKey,
  picked,
  onPick,
  onPickAll,
  canEdit,
  overlay,
}: {
  sections: ListSection[];
  sort: TableSort | null;
  onSort: (sort: TableSort | null) => void;
  onOpen: (key: string) => void;
  selectedKey: string | null;
  picked: PickMarks | null;
  onPick?: (key: string, range: boolean) => void;
  onPickAll?: (all: boolean) => void;
  canEdit: boolean;
  overlay: ListOverlay;
}) {
  const [rateTarget, setRateTarget] = useState<ListBottle | undefined>();
  const tableWrites = useBottleKeyWrites(rateTarget, overlay);
  const clearRating = useTableRatingClear(rateTarget, overlay);
  return (
    <ShelfTable
      sections={sections}
      sort={sort}
      onSort={onSort}
      onOpen={onOpen}
      selectedKey={selectedKey}
      picked={picked}
      onPick={onPick}
      onPickAll={onPickAll}
      onEdit={canEdit ? setRateTarget : undefined}
      onClear={canEdit ? clearRating : undefined}
      onRate={
        canEdit
          ? (bottle, score) => {
              if (!tableWrites.ready || rateTarget?.key !== bottle.key) {
                notify("Reading your rating, try again");
                return;
              }
              tableWrites.rate(bottle, score);
            }
          : undefined
      }
    />
  );
}

/** What the list draws its bottles as: the table, shelves, tiles or rows. */
export function ListShown({
  desktop,
  view,
  table,
  sections,
  shelves,
  addedToday,
  onSeeAll,
  onSeeNewest,
  onPeek,
  onOpen,
  selectedKey,
  picked,
  onPick,
  onPickAll,
  onJump,
  canEdit,
  overlay,
}: {
  desktop: boolean;
  view: View;
  /** The rows from `md`: their column sort. Null draws tiles or rows. */
  table: {
    sort: TableSort | null;
    onSort: (sort: TableSort | null) => void;
  } | null;
  sections: ListSection[];
  shelves: Shelf[] | null;
  addedToday: ListBottle[];
  onSeeAll: (shelf: Shelf) => void;
  /** Added today's See all: the list, newest first. */
  onSeeNewest: () => void;
  onPeek: (key: string) => void;
  onOpen: (key: string) => void;
  selectedKey: string | null;
  picked: PickMarks | null;
  onPick?: (key: string, range: boolean) => void;
  onPickAll?: (all: boolean) => void;
  onJump?: () => void;
  canEdit: boolean;
  overlay: ListOverlay;
}) {
  if (table !== null)
    return (
      <RatedTable
        sections={sections}
        sort={table.sort}
        onSort={table.onSort}
        onOpen={onOpen}
        selectedKey={selectedKey}
        picked={picked}
        onPick={onPick}
        onPickAll={onPickAll}
        canEdit={canEdit}
        overlay={overlay}
      />
    );
  if (shelves !== null)
    return (
      <Shelves
        shelves={shelves}
        onSeeAll={onSeeAll}
        onPeek={onPeek}
        onOpen={desktop ? onOpen : undefined}
        selectedKey={selectedKey}
        selectedBy="keyboard"
      />
    );
  return (
    <>
      {addedToday.length > 0 && (
        <AddedToday
          bottles={addedToday}
          view={view}
          onSeeAll={onSeeNewest}
          onPeek={onPeek}
          onOpen={desktop ? onOpen : undefined}
        />
      )}
      <ListBody
        sections={sections}
        view={view}
        onPeek={onPeek}
        onOpen={desktop ? onOpen : undefined}
        selectedKey={selectedKey}
        selectedBy="keyboard"
        onJump={onJump}
        flat={desktop}
        picked={picked}
        onPick={onPick}
      />
    </>
  );
}
