"use client";

import { useRef } from "react";
import type { AppBarOverflowItem } from "@/components/app/AppBar";
import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft, ICON_STROKE, More } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { HEADER_CONTROL, ItemMoreButton } from "@/components/item/ItemAppBar";
import type { HeaderSearchConfig } from "@/components/search/HeaderSearch";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { useScrolledPast } from "@/components/shell/scrolled-past";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** The place's name block on the page: the header names it once scrolled past. */
export const PLACE_HEAD_ID = "place-head";

const PLACE_SEARCH = {
  scope: "places",
  placeholder: "Search places",
} as const satisfies HeaderSearchConfig;

/**
 * The place's "…" menu, on the desktop page's header and in the map's pane
 * (F-246). The chosen item runs once the menu has handed focus back to "…",
 * so a dialog it opens returns focus there (as AppBar's menu does).
 */
export function PlaceOverflowMenu({
  items,
  label,
  glyph = false,
}: {
  items: readonly AppBarOverflowItem[];
  label: string;
  /**
   * The map pane's slim head (F-246): the "…" disc, outlined like its
   * Previous and Next, so the position keeps its room.
   */
  glyph?: boolean;
}) {
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };
  if (items.length === 0) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {glyph ? (
          <IconButton variant="outline" aria-label={label} aria-haspopup="menu">
            <More aria-hidden strokeWidth={ICON_STROKE} />
          </IconButton>
        ) : (
          <ItemMoreButton aria-label={label} />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={() => queueMicrotask(runPending)}
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            variant={item.destructive ? "destructive" : "default"}
            onSelect={() => {
              pending.current = item.onSelect;
            }}
          >
            {item.icon && <item.icon aria-hidden strokeWidth={ICON_STROKE} />}
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Map-desktop `page`, `page-more` (DSB-31, L5): the place page's part of the
 * desktop header. Back says where it goes ("Map", or the list it came from),
 * never a breadcrumb trail; once the name has scrolled away the header names
 * the place (`page-more`); "…" holds the page's other actions.
 */
export function PlaceDesktopHeader({
  name,
  backHref,
  backLabel,
  overflow,
  overflowLabel,
}: {
  name: string;
  backHref: string;
  backLabel: string;
  overflow: readonly AppBarOverflowItem[];
  overflowLabel: string;
}) {
  const scrolled = useScrolledPast(PLACE_HEAD_ID);
  return (
    <DesktopHeaderContent
      // Map-desktop `page`: the header searches places from a place.
      search={PLACE_SEARCH}
      back={
        // F-168 (F-128): the item page's outlined, worded "‹ Back" pill,
        // worded for where it goes ("‹ Map").
        <Link
          href={backHref}
          aria-label={`Back to ${backLabel}`}
          className={cn(HEADER_CONTROL, "-ml-1 gap-1 pr-3 pl-2")}
        >
          <ChevronLeft aria-hidden className="size-5" />
          {backLabel}
        </Link>
      }
      title={
        // The page's own heading is the name under the hero; this is its
        // echo while that has scrolled away, so it is not read twice.
        <span
          aria-hidden
          data-slot="place-header-title"
          className={cn(
            "transition-opacity duration-(--ca-dur-short) ease-standard",
            scrolled ? "opacity-100" : "opacity-0",
          )}
        >
          {name}
        </span>
      }
      actions={<PlaceOverflowMenu items={overflow} label={overflowLabel} />}
    />
  );
}
