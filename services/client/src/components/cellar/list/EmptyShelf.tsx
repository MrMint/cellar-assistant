"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, Home } from "@/components/app/icons";
import { RetryButton } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { AddHereLink } from "./AddHereLink";
import { GlyphDisc } from "./ListBody";
import { formatCount } from "./model";

/**
 * A cellar with nothing in it (Cellars-Shelves `shelf-empty`, Cellar-flow
 * `empty`; CEL-38, CEL-64, STATES-5): the §4 frame, the house glyph in a
 * 96 disc, "Nothing in X yet" and a solid "Add an item". The shelf draws no
 * count, search, sort, toggle or strip over it. A friend's empty cellar gets
 * the frame without the action.
 */
export function EmptyShelf({
  cellarId,
  cellarName,
  canAdd,
  finished = 0,
  onShowFinished,
}: {
  cellarId: string;
  cellarName: string;
  canAdd: boolean;
  /** Its finished bottles, when everything in it is finished (CELLAR-15). */
  finished?: number;
  onShowFinished?: () => void;
}) {
  return (
    <div data-slot="cellar-empty">
      <EmptyState
        illustration={<GlyphDisc glyph={Home} />}
        title={
          finished > 0
            ? `Nothing left in ${cellarName}`
            : `Nothing in ${cellarName} yet`
        }
        action={
          canAdd || finished > 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canAdd && (
                <Button asChild>
                  <AddHereLink cellarId={cellarId}>
                    <Add aria-hidden className="size-5" />
                    Add an item
                  </AddHereLink>
                </Button>
              )}
              {finished > 0 && (
                <Button variant="outline" onClick={onShowFinished}>
                  Show {formatCount(finished)} finished
                </Button>
              )}
            </div>
          ) : undefined
        }
        className="py-16"
      />
    </div>
  );
}

/**
 * Cellars-desktop `shelf-error`: the shelf's own "Try again", outlined,
 * refreshing the route in place.
 */
export function ShelfRetry() {
  const router = useRouter();
  return <RetryButton onRetry={() => router.refresh()} />;
}
