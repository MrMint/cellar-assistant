"use client";

import {
  Delete,
  ICON_STROKE,
  Info,
  MapIcon,
  More,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type ListMenuProps = {
  /** "View on the map": `/map?list=<id>`; absent for a list with no places. */
  mapHref?: string | null;
  /**
   * Whether the viewer owns the list. Details and Delete list are the
   * owner's: for anyone else the menu holds only what reads the list.
   */
  isOwner: boolean;
  /** Details: the 560 form dialog (rename, description, privacy). */
  onDetails: () => void;
  /** Delete list: the page opens its 440 confirm; this never deletes. */
  onDelete: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

const ITEM =
  "t-body min-h-11 gap-3 rounded-md px-3 text-ink focus:bg-sel focus:text-ink [&_svg:not([class*='size-'])]:size-5";
const DANGER_ITEM =
  "t-body min-h-11 gap-3 rounded-md px-3 text-danger focus:bg-sel focus:text-danger [&_svg:not([class*='size-'])]:size-5";

/**
 * DSB-62, Lists-desktop `list-menu`: the header's More and its 280 menu:
 * View on the map, Details, a rule, Delete list (danger text, never solid;
 * it opens the confirm). Radix gives the menu its roles, arrow keys,
 * type-ahead and Esc, and returns focus to More.
 */
export function ListMenu({
  mapHref,
  isOwner,
  onDetails,
  onDelete,
  open,
  onOpenChange,
}: ListMenuProps) {
  const hasMap = mapHref !== undefined && mapHref !== null;
  if (!hasMap && !isOwner) return null;
  return (
    <DropdownMenu
      {...(open === undefined ? {} : { open })}
      onOpenChange={onOpenChange}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="More for this list">
          <More aria-hidden strokeWidth={ICON_STROKE} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        aria-label="More for this list"
        className="w-70 rounded-lg border-edge-2 bg-raised p-1.5"
      >
        {hasMap && (
          <DropdownMenuItem asChild className={ITEM}>
            <Link href={mapHref}>
              <MapIcon aria-hidden strokeWidth={ICON_STROKE} />
              View on the map
            </Link>
          </DropdownMenuItem>
        )}
        {isOwner && (
          <>
            <DropdownMenuItem
              className={ITEM}
              aria-haspopup="dialog"
              onSelect={onDetails}
            >
              <Info aria-hidden strokeWidth={ICON_STROKE} />
              Details
            </DropdownMenuItem>
            <DropdownMenuSeparator className="mx-1.5 my-1.5 bg-edge-2" />
            <DropdownMenuItem
              variant="destructive"
              className={DANGER_ITEM}
              aria-haspopup="dialog"
              onSelect={onDelete}
            >
              <Delete aria-hidden strokeWidth={ICON_STROKE} />
              Delete list
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
