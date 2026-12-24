"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, Cellar, Home } from "@/components/app/icons";
import { openAddOr } from "@/components/app/overlays/app-keys";
import { useNavigate } from "@/components/app/useNavigate";
import { RetryButton } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { AddHereLink } from "./AddHereLink";
import { useEmptyTitle } from "./held-before";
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
  const yet = useEmptyTitle(" yet");
  return (
    <div data-slot="cellar-empty">
      <EmptyState
        illustration={<GlyphDisc glyph={Home} />}
        title={
          finished > 0
            ? `Nothing left in ${cellarName}`
            : `Nothing in ${cellarName}${yet}`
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
 * All bottles with nothing in any cellar (All-bottles `empty`): the cellar
 * glyph and one solid "Add an item", which names no cellar.
 */
export function AllEmpty({
  finished = 0,
  onShowFinished,
}: {
  /** Finished bottles, when everything you had is finished. */
  finished?: number;
  onShowFinished?: () => void;
}) {
  const navigate = useNavigate();
  const none = useEmptyTitle("No bottles yet");
  return (
    <div data-slot="cellar-empty">
      <EmptyState
        illustration={<GlyphDisc glyph={Cellar} />}
        title={finished > 0 ? "No bottles left" : none}
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              onClick={() => openAddOr((href) => navigate.push(href))}
            >
              <Add aria-hidden className="size-5" />
              Add an item
            </Button>
            {finished > 0 && onShowFinished !== undefined && (
              <Button variant="outline" onClick={onShowFinished}>
                Show {formatCount(finished)} finished
              </Button>
            )}
          </div>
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
