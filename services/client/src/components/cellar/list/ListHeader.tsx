"use client";

import type { ReactNode, RefObject } from "react";
import { AppBar } from "@/components/app/AppBar";
import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft, Search } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import type { HeaderSearchConfig } from "@/components/search/HeaderSearch";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { cn } from "@/lib/utils";

/**
 * Cellars-desktop `shelf` (DSA-72): back, name and count in the shell's
 * header, the actions outlined beside its search.
 */
export function ListDeskHeader({
  title,
  meta,
  search,
  actions,
}: {
  title: string;
  meta?: string;
  search: HeaderSearchConfig;
  actions?: ReactNode;
}) {
  return (
    <DesktopHeaderContent
      back={
        <Link
          href="/cellars"
          aria-label="Cellars"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
      }
      // CELLAR-38: one line here, so the pointer reads the rest.
      title={<span title={title}>{title}</span>}
      meta={meta}
      // F-73 (MC-header): the header search keeps the Cellars scope; F-211:
      // it is the list's one field and searches this list, as the board draws.
      search={search}
      actions={actions}
    />
  );
}

/**
 * The phone's title row: back, the name over its count, and one control at
 * the right corner.
 */
export function ListTitle({
  titleRef,
  title,
  long,
  meta,
  action,
}: {
  titleRef: RefObject<HTMLDivElement | null>;
  title: string;
  /** Too long to sit beside the action, which goes below it (V3-25). */
  long: boolean;
  meta: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      ref={titleRef}
      className="flex min-h-11 flex-wrap items-center gap-2 md:hidden"
    >
      {/* F-49: AppBar's Back and title, as every pushed page. */}
      <div className={cn("flex min-w-0 flex-1 flex-col", long && "basis-full")}>
        <AppBar
          parent="/cellars"
          backLabel="Back to Cellars"
          // CELLAR-38: a long name takes two lines, or three
          // with Edit on the line below (V3-25).
          title={
            <h1
              className={cn(
                "t-screen m-0 ml-1 text-ink",
                long ? "line-clamp-3" : "line-clamp-2",
              )}
            >
              {title}
            </h1>
          }
        />
        {!long && meta}
      </div>
      {long && <div className="flex min-w-0 flex-1 flex-col">{meta}</div>}
      {action}
    </div>
  );
}

/**
 * The shelf's compact bar (Add-bottle `cellar-scrolled`): back, the name and
 * the count on one line, pinned once the header has scrolled away. The name
 * goes to the top and the glass to the search (CELLAR-26). Inert while
 * hidden, so it is never tabbed to or read twice.
 */
export function CompactBar({
  show,
  cellarName,
  countLine,
  onTop,
  onSearch,
}: {
  show: boolean;
  cellarName: string;
  countLine: string | null;
  onTop: () => void;
  onSearch?: () => void;
}) {
  return (
    <div className="sticky -top-4 z-20 -mx-4 -mt-4 -mb-4 h-0">
      <div
        data-slot="cellar-list-compact"
        data-show={show ? "" : undefined}
        inert={!show}
        className={cn(
          "flex h-14 items-center gap-2 border-hair border-b bg-background px-4 transition-[opacity,visibility] duration-(--ca-dur-short) ease-standard",
          // H-79: hidden, not only clear: its Back lies over the page's own.
          show ? "opacity-100" : "pointer-events-none invisible opacity-0",
        )}
      >
        <Link
          href="/cellars"
          aria-label="Cellars"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
        <button
          type="button"
          aria-label={`${cellarName}, back to the top`}
          onClick={onTop}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <span className="t-head min-w-24 flex-1 truncate text-ink">
            {cellarName}
          </span>
          {countLine !== null && (
            <span className="t-cap tabular min-w-0 truncate text-ink-2">
              {countLine}
            </span>
          )}
        </button>
        {onSearch !== undefined && (
          <IconButton
            aria-label="Search this cellar"
            className="-mr-2 shrink-0 text-ink"
            onClick={onSearch}
          >
            <Search aria-hidden />
          </IconButton>
        )}
      </div>
    </div>
  );
}
