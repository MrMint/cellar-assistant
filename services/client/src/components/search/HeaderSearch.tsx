"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { FilterChip } from "@/components/app/FilterChip";
import {
  Barcode,
  ChevronRight,
  Close,
  ICON_STROKE,
  Photo,
  Search,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Kbd } from "@/components/app/overlays/Kbd";
import { useNavigate } from "@/components/app/useNavigate";
import { textSearchHref } from "@/components/search/search-navigation";
import type { SearchSection } from "@/components/search/universal-search";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSearchRecents } from "./SearchRecents";
import { Plate } from "./sections/ResultRow";

/** The header field's name and placeholder (Home-desktop § Accessibility). */
export const HEADER_SEARCH_LABEL = "Search items, places, lists";

/** A `/search?in=` scope the header can start in (null is All). */
export type SearchScope = SearchSection | null;

/**
 * A screen's header search (MC-header): the scope the popover opens on and
 * the field's placeholder ("Search lists" on Lists, DSB-44).
 */
export type HeaderSearchConfig = {
  scope?: SearchScope;
  placeholder?: string;
};

/**
 * The search popover's kinds in A96's order (F-28, L4), as `/search?in=`
 * values (null is All): All, Items, Places, Lists, Recipes, Makers,
 * Cellars. Lists searches /search's Lists section (`SearchListsSectionQuery`).
 */
export const HEADER_SEARCH_SCOPES: readonly {
  label: string;
  scope: SearchScope;
}[] = [
  { label: "All", scope: null },
  { label: "Items", scope: "items" },
  { label: "Places", scope: "places" },
  { label: "Lists", scope: "lists" },
  { label: "Recipes", scope: "recipes" },
  { label: "Makers", scope: "brands" },
  { label: "Cellars", scope: "cellars" },
];


/*
 * The old query-string recents (`ca:recent-searches`). The popover now lists
 * what you opened from a search (Home-desktop search-pop, `search-recents.ts`),
 * so nothing writes these; they stay exported only because
 * `shell/DesktopHeader.tsx` re-exports them (hand-off H5C-search-2).
 */
const RECENTS_KEY = "ca:recent-searches";
const RECENTS_MAX = 5;

/** @deprecated The query-string recents; the popover no longer keeps them. */
export function readRecents(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((q): q is string => typeof q === "string")
      : [];
  } catch {
    return [];
  }
}

/** @deprecated `query` first, without a repeat, capped at five. */
export const withRecent = (
  recents: readonly string[],
  query: string,
): string[] =>
  [query, ...recents.filter((q) => q !== query)].slice(0, RECENTS_MAX);

/**
 * The header field (WALK-33; Home-desktop search-pop): focus, a click or `/`
 * opens the search popover. Before a query it holds Recent (what you last
 * opened from a search, with Clear) and the Photo and Scan foot, and no kind
 * chips; with words in the field the "Search in" chips appear (A96's kinds).
 * ↑ ↓ move through Recent and Return opens the one picked, else Return goes
 * to /search?q= in the chosen scope. Esc closes the popover, then blurs the
 * field; × clears it. On /search it holds the query. `scope` and
 * `placeholder` are the mounted screen's (MC-header).
 */
export function HeaderSearch({
  scope: screenScope = null,
  placeholder = HEADER_SEARCH_LABEL,
}: HeaderSearchConfig = {}) {
  const navigate = useNavigate();
  const pathname = usePathname() ?? "/";
  const params = useSearchParams();
  const urlQuery = pathname === "/search" ? (params?.get("q") ?? "") : "";
  const [value, setValue] = useState(urlQuery);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<SearchScope>(screenScope);
  // A screen that comes or goes brings its own scope back.
  useEffect(() => setScope(screenScope), [screenScope]);
  const { recents, reload, remember, clear } = useSearchRecents();
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popoverId = useId();
  const rowId = (index: number) => `${popoverId}-recent-${index}`;

  useEffect(() => setValue(urlQuery), [urlQuery]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a route change closes the popover.
  useEffect(() => setOpen(false), [pathname]);

  const typing = value.trim() !== "";
  // Recent is the empty field's; words in the field bring the chips instead.
  const shown = typing ? [] : recents;

  const show = () => {
    reload();
    setActive(-1);
    setOpen(true);
  };

  // A press outside the field and its popover closes the popover.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        wrap.current?.contains(event.target) !== true
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const run = (query: string) => {
    setOpen(false);
    navigate.push(textSearchHref(query.trim(), scope));
  };

  const openRecent = (index: number) => {
    const entry = shown[index];
    if (entry === undefined) return;
    remember(entry);
    setOpen(false);
    navigate.push(entry.href);
  };

  const step = (by: 1 | -1) => {
    if (shown.length === 0) return;
    setActive((at) =>
      at < 0
        ? by === 1
          ? 0
          : shown.length - 1
        : Math.min(Math.max(at + by, 0), shown.length - 1),
    );
  };

  return (
    <search
      ref={wrap}
      aria-label={HEADER_SEARCH_LABEL}
      data-app-search=""
      data-slot="header-search"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        if (open) {
          setOpen(false);
          input.current?.focus();
        } else {
          input.current?.blur();
        }
      }}
      className="relative w-80 shrink-0"
    >
      <div className="flex h-11 items-center gap-2 rounded-md border border-edge-2 bg-surface-1 pr-1 pl-3 text-ink-3 focus-within:border-act-ink focus-within:ring-1 focus-within:ring-act-ink focus-within:ring-inset">
        <Search
          aria-hidden
          className="size-5 shrink-0"
          strokeWidth={ICON_STROKE}
        />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label={placeholder}
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-autocomplete="none"
          aria-activedescendant={
            open && active >= 0 && active < shown.length
              ? rowId(active)
              : undefined
          }
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setActive(-1);
            if (!open) setOpen(true);
          }}
          onFocus={show}
          onClick={() => {
            if (!open) show();
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!open || shown.length === 0) return;
              event.preventDefault();
              step(event.key === "ArrowDown" ? 1 : -1);
              return;
            }
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (open && active >= 0 && active < shown.length) {
              openRecent(active);
            } else {
              run(value);
            }
          }}
          className="t-body h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {value !== "" ? (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setValue("");
              setActive(-1);
              input.current?.focus();
            }}
            className="flex size-9 shrink-0 items-center justify-center rounded-sm text-glyph outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-act-ink"
          >
            <Close aria-hidden strokeWidth={ICON_STROKE} className="size-4" />
          </button>
        ) : (
          !open && <Kbd keys="/" className="mr-1" />
        )}
      </div>
      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Search"
          data-slot="header-search-popover"
          className="absolute top-full right-0 z-50 mt-1.5 flex w-110 flex-col rounded-md border border-edge bg-surface-1 py-2 shadow-pop"
        >
          {typing && (
            <fieldset className="flex flex-wrap gap-2 px-3 pt-1">
              <legend className="sr-only">Search in</legend>
              {HEADER_SEARCH_SCOPES.map((item) => (
                <FilterChip
                  key={item.label}
                  selected={scope === item.scope}
                  onClick={() => setScope(item.scope)}
                >
                  {item.label}
                </FilterChip>
              ))}
            </fieldset>
          )}
          {shown.length > 0 && (
            <section aria-label="Recent" className="flex flex-col">
              <div className="flex min-h-11 items-center justify-between pr-2 pl-4">
                <h2 className="t-cap text-ink-2">Recent</h2>
                <Button variant="quiet" size="sm" onClick={clear}>
                  Clear
                  <span className="sr-only"> recent</span>
                </Button>
              </div>
              <ul className="m-0 flex list-none flex-col p-0">
                {shown.map((entry, index) => (
                  <li key={entry.key} className="list-none">
                    <Link
                      id={rowId(index)}
                      href={entry.href}
                      underline="none"
                      data-active={index === active ? "" : undefined}
                      onClick={() => {
                        remember(entry);
                        setOpen(false);
                      }}
                      className="flex min-h-13 items-center gap-3 px-4 text-ink outline-none hover:bg-raised focus-visible:bg-raised data-active:bg-raised"
                    >
                      <Plate thumb={entry.thumb} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-2">
                        <span className="t-body truncate">{entry.title}</span>
                        <span className="t-cap truncate text-ink-2">
                          {entry.line}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden
                        strokeWidth={ICON_STROKE}
                        className="size-4 shrink-0 text-ink-3"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div
            className={cn(
              "flex items-center gap-2 px-3",
              (typing || shown.length > 0) && "mt-2 border-edge border-t pt-3",
            )}
          >
            <Button variant="outline" asChild>
              <Link href="/search?with=photo" underline="none">
                <Photo aria-hidden strokeWidth={ICON_STROKE} />
                Photo
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/search?with=scan" underline="none">
                <Barcode aria-hidden strokeWidth={ICON_STROKE} />
                Scan
              </Link>
            </Button>
            <span
              aria-hidden
              className="t-cap ml-auto flex items-center gap-1.5 text-ink-2"
            >
              <Kbd keys="↵" /> Search <Kbd keys="Esc" /> Close
            </span>
          </div>
        </div>
      )}
    </search>
  );
}

/** The field at its size, while the route is unknown (Cache Components). */
export function HeaderSearchFrame() {
  return (
    <div
      aria-hidden
      className="h-11 w-80 shrink-0 rounded-md border border-edge-2 bg-surface-1"
    />
  );
}
