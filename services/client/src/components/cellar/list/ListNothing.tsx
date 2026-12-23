"use client";

import type { ReactNode } from "react";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { AllEmpty, EmptyShelf } from "./EmptyShelf";
import { NoMatch } from "./ListBody";
import { type ListFilter, noFilteredTitle, noMatchTitle } from "./model";

/** The list with nothing to show: a search, a filter, or all finished. */
export function ListNothing({
  cellar,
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
  /** The cellar the list is of; null for All bottles. */
  cellar: { id: string; name: string } | null;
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
  if (search.trim() !== "") {
    // All bottles has no other cellar to look in, and no one cellar for
    // "Add it" to add to.
    if (cellar === null)
      return (
        <NoMatch
          title={noMatchTitle(search)}
          action="Clear search"
          onAction={onClearSearch}
        />
      );
    return (
      // CEL-39: a match in another cellar leads; the no-match block shows
      // only when nothing matches anywhere.
      <div
        data-slot="cellar-search-none"
        className="group/none flex flex-col gap-4 has-[[data-slot=cellar-search-elsewhere]]:[&_[data-slot=cellar-no-match]]:hidden"
      >
        {/* FRESH-4: said before another cellar's matches. */}
        <p
          data-slot="cellar-search-none-here"
          className="t-body m-0 hidden text-ink-2 group-has-[[data-slot=cellar-search-elsewhere]]/none:block"
        >
          Nothing in {cellar.name} matches “{search.trim()}”
        </p>
        {elsewhere}
        <NoMatch
          title={noMatchTitle(search, kinds)}
          description={canEdit ? "Check the spelling, or add it." : undefined}
          addTo={canEdit ? cellar.id : undefined}
          name={search.trim()}
          action="Clear search"
          onAction={onClearSearch}
        />
      </div>
    );
  }
  if (filtered)
    return (
      <NoMatch
        title={noFilteredTitle(filter)}
        action="Clear filters"
        onAction={onClearFilter}
      />
    );
  // CELLAR-15: everything in it is finished.
  return cellar === null ? (
    <AllEmpty finished={finished} onShowFinished={onShowFinished} />
  ) : (
    <EmptyShelf
      cellarId={cellar.id}
      cellarName={cellar.name}
      canAdd={canEdit}
      finished={finished}
      onShowFinished={onShowFinished}
    />
  );
}
