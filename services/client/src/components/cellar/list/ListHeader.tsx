"use client";

import type { MouseEvent, ReactNode, RefObject } from "react";
import { AppBar } from "@/components/app/AppBar";
import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft, Search } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { canGoBack } from "@/components/app/nav-history";
import { useNavigate } from "@/components/app/useNavigate";
import type { HeaderSearchConfig } from "@/components/search/HeaderSearch";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { cn } from "@/lib/utils";

/**
 * All bottles opens from Home and from Cellars, so its Back returns to the
 * one you came from; the link's own /cellars is for a first page, a new tab.
 */
const backClick =
  (back: boolean | undefined, goBack: () => void) =>
  (event: MouseEvent<HTMLElement>) => {
    if (back !== true || !canGoBack()) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    goBack();
  };

/**
 * Cellars-desktop `shelf` (DSA-72): back, name and count in the shell's
 * header, the actions outlined beside its search.
 */
export function ListDeskHeader({
  back,
  title,
  meta,
  search,
  actions,
}: {
  /** Goes back where you came from, else to Cellars (All bottles). */
  back?: boolean;
  title: string;
  meta?: string;
  search: HeaderSearchConfig;
  actions?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <DesktopHeaderContent
      back={
        <Link
          href="/cellars"
          aria-label={back ? "Back" : "Cellars"}
          onClick={backClick(back, navigate.back)}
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
  back,
  titleRef,
  title,
  long,
  meta,
  action,
}: {
  /** Back goes where you came from (All bottles), so it names no page. */
  back?: boolean;
  titleRef?: RefObject<HTMLDivElement | null>;
  title: string;
  /** Too long to sit beside the action, which goes below it (V3-25). */
  long?: boolean;
  meta?: ReactNode;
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
          backLabel={back ? "Back" : "Back to Cellars"}
          // CELLAR-38: a long name takes two lines, or three
          // with Edit on the line below (V3-25).
          title={
            back ? (
              // All-bottles: the count sits under the name beside Back, in the
              // button's own height, so the row keeps its height without it.
              <div className="ml-1 flex min-w-0 flex-col">
                <h1 className="t-screen m-0 truncate text-ink leading-6.5">
                  {title}
                </h1>
                {meta}
              </div>
            ) : (
              <h1
                className={cn(
                  "t-screen m-0 ml-1 text-ink",
                  long ? "line-clamp-3" : "line-clamp-2",
                )}
              >
                {title}
              </h1>
            )
          }
        />
        {!long && !back && meta}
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
 * hidden, so it is never tabbed to or read twice. On All bottles the line
 * under the name says what is on show, and Arrange stays in reach.
 */
export function CompactBar({
  show,
  cellarName,
  countLine,
  arrange,
  onTop,
  onSearch,
}: {
  show: boolean;
  cellarName: string;
  countLine: string | null;
  /** All bottles: the Arrange button, and `countLine` under the name. */
  arrange?: ReactNode;
  onTop: () => void;
  onSearch?: () => void;
}) {
  const navigate = useNavigate();
  const all = arrange !== undefined;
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
          aria-label={all ? "Back" : "Cellars"}
          onClick={backClick(all, navigate.back)}
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
        <button
          type="button"
          aria-label={`${cellarName}, back to the top`}
          onClick={onTop}
          className={cn(
            "flex h-11 min-w-0 flex-1 rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink",
            all ? "flex-col justify-center" : "items-center gap-2",
          )}
        >
          <span
            className={cn(
              "t-head truncate text-ink",
              all ? "max-w-full" : "min-w-24 flex-1",
            )}
          >
            {cellarName}
          </span>
          {countLine !== null && (
            <span className="t-cap tabular min-w-0 max-w-full truncate text-ink-2">
              {countLine}
            </span>
          )}
        </button>
        {arrange}
        {onSearch !== undefined && (
          <IconButton
            aria-label={all ? "Search and filters" : "Search this cellar"}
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
