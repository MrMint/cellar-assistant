"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, Home } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { RetryButton } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { GlyphDisc } from "./ListBody";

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
}: {
  cellarId: string;
  cellarName: string;
  canAdd: boolean;
}) {
  return (
    <div data-slot="cellar-empty">
      <EmptyState
        illustration={<GlyphDisc glyph={Home} />}
        title={`Nothing in ${cellarName} yet`}
        action={
          canAdd ? (
            <Button asChild>
              <Link href={`/cellars/${cellarId}/items/add`} underline="none">
                <Add aria-hidden className="size-5" />
                Add an item
              </Link>
            </Button>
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
