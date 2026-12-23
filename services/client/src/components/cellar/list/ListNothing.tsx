"use client";

import type { ReactNode } from "react";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { EmptyShelf } from "./EmptyShelf";
import { NoMatch } from "./ListBody";
import { type ListFilter, noMatchTitle } from "./model";

/** The list with nothing to show: a search, a filter, or all finished. */
export function ListNothing({
  cellarId,
  cellarName,
  canEdit,
  search,
  kinds,
  filter,
  filtered,
  finished,
  elsewhere,
  onClearSearch,
  onClearFilter,
  onShowFinished,
}: {
  cellarId: string;
  cellarName: string;
  canEdit: boolean;
  search: string;
  kinds: readonly ApiItemType[];
  filter: ListFilter;
  filtered: boolean;
  finished: number;
  elsewhere?: ReactNode;
  onClearSearch: () => void;
  onClearFilter: () => void;
  onShowFinished: () => void;
}) {
  if (search.trim() !== "")
    return (
      // CEL-39: a match in another cellar leads; the no-match block
      // shows only when nothing matches anywhere.
      <div
        data-slot="cellar-search-none"
        className="group/none flex flex-col gap-4 has-[[data-slot=cellar-search-elsewhere]]:[&_[data-slot=cellar-no-match]]:hidden"
      >
        {/* FRESH-4: said before another cellar's matches. */}
        <p
          data-slot="cellar-search-none-here"
          className="t-body m-0 hidden text-ink-2 group-has-[[data-slot=cellar-search-elsewhere]]/none:block"
        >
          Nothing in {cellarName} matches “{search.trim()}”
        </p>
        {elsewhere}
        <NoMatch
          title={noMatchTitle(search, kinds)}
          description={canEdit ? "Check the spelling, or add it." : undefined}
          addTo={canEdit ? cellarId : undefined}
          name={search.trim()}
          action="Clear search"
          onAction={onClearSearch}
        />
      </div>
    );
  if (filtered)
    return (
      <NoMatch
        title={
          filter.open && filter.type === null
            ? "Nothing open"
            : "No bottle here"
        }
        action="Show all"
        onAction={onClearFilter}
      />
    );
  return (
    // CELLAR-15: everything in it is finished.
    <EmptyShelf
      cellarId={cellarId}
      cellarName={cellarName}
      canAdd={canEdit}
      finished={finished}
      onShowFinished={onShowFinished}
    />
  );
}
