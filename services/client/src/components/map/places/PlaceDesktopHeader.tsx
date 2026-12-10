"use client";

import { useRef } from "react";
import type { AppBarOverflowItem } from "@/components/app/AppBar";
import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft, ICON_STROKE, More } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import type { HeaderSearchConfig } from "@/components/search/HeaderSearch";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { useScrolledPast } from "@/components/shell/scrolled-past";
import { Button } from "@/components/ui/button";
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
  // The chosen item runs once the menu has handed focus back to "…", so a
  // dialog it opens returns focus there (as AppBar's menu does).
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };
  return (
    <DesktopHeaderContent
      // Map-desktop `page`: the header searches places from a place.
      search={PLACE_SEARCH}
      back={
        <Button variant="ghost" asChild className="-ml-2 gap-1 px-2">
          <Link href={backHref} aria-label={`Back to ${backLabel}`}>
            <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
            <span className="t-body">{backLabel}</span>
          </Link>
        </Button>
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
      actions={
        overflow.length > 0 && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <IconButton aria-label={overflowLabel}>
                <More aria-hidden strokeWidth={ICON_STROKE} />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={() => queueMicrotask(runPending)}
            >
              {overflow.map((item) => (
                <DropdownMenuItem
                  key={item.label}
                  variant={item.destructive ? "destructive" : "default"}
                  onSelect={() => {
                    pending.current = item.onSelect;
                  }}
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
    />
  );
}
