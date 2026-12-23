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
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { cn } from "@/lib/utils";
import { useSearchRecents } from "./SearchRecents";
import { Plate } from "./sections/ResultRow";

/** The header field's name and placeholder (Home-desktop § Accessibility). */
export const HEADER_SEARCH_LABEL = "Search items, places, lists";

/** A `/search?in=` scope the header can start in (null is All). */
export type SearchScope = SearchSection | null;

/**
 * A screen's header search (MC-header): the scope the popover opens on and
 * the field's placeholder ("Search lists" on Lists, DSB-44). With `onQuery`
 * the screen searches itself (F-137, "Search this list" on a list page):
 * each keystroke goes to it, and the field opens no popover.
 */
export type HeaderSearchConfig = {
  scope?: SearchScope;
  placeholder?: string;
  onQuery?: (query: string) => void;
  /**
   * With `onQuery`, the screen's current words (F-235): the field opens
   * showing them, and a change the screen makes itself (its Clear search)
   * shows in the field. Absent, the screen's `?search=` stands in.
   */
  query?: string;
};

/** Whitespace alone is no words: the screen drops it as it drops "". */
const wordsOf = (text: string) => (text.trim() === "" ? "" : text);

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

/**
 * The header field (WALK-33; Home-desktop search-pop): focus, a click or `/`
 * opens the search popover. Before a query it holds Recent (what you last
 * opened from a search, with Clear) and the Photo and Scan foot, and no kind
 * chips; with words in the field the "Search in" chips appear (A96's kinds).
 * Return goes to /search?q= in the chosen scope and leaves the field, so J
 * and K are the results' (F-50). Esc closes the popover, then blurs the
 * field; × clears it. On /search it holds the query. `scope`, `placeholder`
 * and `onQuery` are the mounted screen's (MC-header).
 *
 * It is a combobox (FR-4): the popover adds no Tab stops, so Tab goes from
 * the field to the page (F-47) and focus leaving the search closes the
 * popover (F-48). ↑ ↓ move through what the popover offers, in the order
 * drawn: Recent (or the kind chips once there are words), Photo, Scan, then
 * Clear last, so a stray Return never clears; Return takes the one picked.
 *
 * With `onQuery` the screen claims the field (F-137): no popover, each
 * keystroke goes to `onQuery`, and Return and Esc stay on the page. The
 * field shows the screen's words, `query` or its `?search=` (F-235).
 */
export function HeaderSearch({
  scope: screenScope = null,
  placeholder = HEADER_SEARCH_LABEL,
  onQuery,
  query: screenQuery,
}: HeaderSearchConfig = {}) {
  const navigate = useNavigate();
  const pathname = usePathname() ?? "/";
  const params = useSearchParams();
  const urlQuery = pathname === "/search" ? (params?.get("q") ?? "") : "";
  const inPage = onQuery !== undefined;
  // The words the field shows: /search's query, or the claiming screen's.
  const seed = inPage ? (screenQuery ?? params?.get("search") ?? "") : urlQuery;
  const [value, setValue] = useState(seed);
  // What the field sent the screen since its last answer: the screen hands
  // each back (debounced, so late), and an echo is not a change to show.
  const sent = useRef<string[]>([]);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<SearchScope>(screenScope);
  // A screen that comes or goes brings its own scope back.
  useEffect(() => setScope(screenScope), [screenScope]);
  const { recents, reload, remember, clear } = useSearchRecents();
  // F-275 (N07/D25: hide, don't refuse): Photo only where the deployment can
  // search by image or read a label, and not until it has said which.
  const capabilities = useAiCapabilities();
  const photoOffered =
    capabilities !== null &&
    (isOffered(capabilities, "imageSearch") ||
      isOffered(capabilities, "labelRead"));
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popoverId = useId();
  const optionId = (index: number) => `${popoverId}-option-${index}`;

  // A page claiming or giving back the field brings its own words; a
  // screen's own change (its Clear search) shows (F-235), its echo of a
  // keystroke does not, or a late answer would rewind the typing.
  const owner = useRef(inPage);
  useEffect(() => {
    const handedOver = owner.current !== inPage;
    owner.current = inPage;
    const echo = handedOver ? -1 : sent.current.lastIndexOf(wordsOf(seed));
    if (echo >= 0) {
      sent.current = sent.current.slice(echo + 1);
      return;
    }
    sent.current = [];
    setValue(seed);
  }, [seed, inPage]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a route change closes the popover.
  useEffect(() => setOpen(false), [pathname]);

  const typing = value.trim() !== "";
  // Recent is the empty field's; words in the field bring the chips instead.
  const shown = typing ? [] : recents;
  const options: readonly Option[] = [
    ...(typing
      ? HEADER_SEARCH_SCOPES.map((item): Option => ({
          kind: "chip",
          scope: item.scope,
        }))
      : shown.map((_, index): Option => ({ kind: "recent", index }))),
    ...(photoOffered ? [PHOTO] : []),
    SCAN,
    ...(shown.length > 0 ? [CLEAR] : []),
  ];
  const at = (option: Option): number =>
    options.findIndex(
      (candidate) =>
        candidate.kind === option.kind &&
        (candidate.kind !== "recent" ||
          (option.kind === "recent" && candidate.index === option.index)) &&
        (candidate.kind !== "chip" ||
          (option.kind === "chip" && candidate.scope === option.scope)),
    );
  const activeProps = (option: Option) => {
    const index = at(option);
    return {
      id: optionId(index),
      tabIndex: -1,
      "data-active": index === active ? "" : undefined,
    };
  };

  // V3-17: Search with nothing asked is for typing, so its field has the
  // focus. Recent waits for a click or a word, clear of the page's own.
  const quietFocus = useRef(false);
  const searchStart =
    pathname === "/search" &&
    Array.from(params?.keys() ?? []).every((key) => key === "in");
  useEffect(() => {
    if (!searchStart || inPage) return;
    if (document.activeElement?.matches("input, textarea, select")) return;
    quietFocus.current = true;
    input.current?.focus({ preventScroll: true });
    quietFocus.current = false;
  }, [searchStart, inPage]);

  const show = () => {
    if (inPage || quietFocus.current) return;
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

  const go = (href: string) => {
    setOpen(false);
    input.current?.blur();
    navigate.push(href);
  };

  const run = (query: string) => go(textSearchHref(query.trim(), scope));

  const openRecent = (index: number) => {
    const entry = shown[index];
    if (entry === undefined) return;
    remember(entry);
    go(entry.href);
  };

  const take = (option: Option) => {
    switch (option.kind) {
      case "recent":
        openRecent(option.index);
        return;
      case "chip":
        setScope(option.scope);
        // HOME-19: the pick is made, so the next Enter searches.
        setActive(-1);
        return;
      case "photo":
        go(PHOTO_HREF);
        return;
      case "scan":
        go(SCAN_HREF);
        return;
      case "clear":
        clear();
        setActive(-1);
        return;
    }
  };

  const step = (by: 1 | -1) => {
    if (options.length === 0) return;
    setActive((index) =>
      index < 0
        ? by === 1
          ? 0
          : options.length - 1
        : Math.min(Math.max(index + by, 0), options.length - 1),
    );
  };

  const setWords = (words: string) => {
    setValue(words);
    setActive(-1);
    if (onQuery === undefined) return;
    sent.current.push(wordsOf(words));
    onQuery(words);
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
        // The search field's own Esc empties it, and the emptied field
        // would open the popover again (F-49).
        event.preventDefault();
        if (open) {
          setOpen(false);
          input.current?.focus();
        } else if (inPage && value !== "") {
          setWords("");
        } else {
          input.current?.blur();
        }
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && wrap.current?.contains(next) === true) {
          return;
        }
        setOpen(false);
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
            open && active >= 0 && active < options.length
              ? optionId(active)
              : undefined
          }
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            setWords(event.target.value);
            if (!open && !inPage) setOpen(true);
          }}
          onFocus={show}
          onClick={() => {
            if (!open) show();
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!open) return;
              event.preventDefault();
              step(event.key === "ArrowDown" ? 1 : -1);
              return;
            }
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (inPage) {
              input.current?.blur();
              return;
            }
            const picked = open ? options[active] : undefined;
            if (picked !== undefined) take(picked);
            else run(value);
          }}
          className="t-body h-full min-w-0 flex-1 text-ellipsis bg-transparent text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {value !== "" ? (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setWords("");
              input.current?.focus();
            }}
            className="flex size-9 shrink-0 items-center justify-center rounded-sm text-glyph outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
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
          // A press on the popover's own words keeps the field focused.
          onMouseDown={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("a, button") === null
            ) {
              event.preventDefault();
            }
          }}
          className="absolute top-full right-0 z-50 mt-1.5 flex w-110 flex-col rounded-md border border-edge bg-surface-1 py-2 shadow-pop"
        >
          {typing && (
            <fieldset className="flex flex-wrap gap-2 px-3 pt-1">
              <legend className="sr-only">Search in</legend>
              {HEADER_SEARCH_SCOPES.map((item) => (
                <FilterChip
                  key={item.label}
                  {...activeProps({ kind: "chip", scope: item.scope })}
                  selected={scope === item.scope}
                  onClick={() => setScope(item.scope)}
                  className={ACTIVE_RING}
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
                <Button
                  variant="quiet"
                  size="sm"
                  {...activeProps(CLEAR)}
                  onClick={clear}
                  className={ACTIVE_RING}
                >
                  Clear
                  <span className="sr-only"> recent</span>
                </Button>
              </div>
              <ul className="m-0 flex list-none flex-col p-0">
                {shown.map((entry, index) => (
                  <li key={entry.key} className="list-none">
                    <Link
                      href={entry.href}
                      underline="none"
                      {...activeProps({ kind: "recent", index })}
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
            {photoOffered && (
              <Button variant="outline" asChild className={ACTIVE_RING}>
                <Link
                  href={PHOTO_HREF}
                  underline="none"
                  {...activeProps(PHOTO)}
                  onClick={() => setOpen(false)}
                >
                  <Photo aria-hidden strokeWidth={ICON_STROKE} />
                  Photo
                </Link>
              </Button>
            )}
            <Button variant="outline" asChild className={ACTIVE_RING}>
              <Link
                href={SCAN_HREF}
                underline="none"
                {...activeProps({ kind: "scan" })}
                onClick={() => setOpen(false)}
              >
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

/** What ↑ ↓ can pick in the popover. */
type Option =
  | { kind: "recent"; index: number }
  | { kind: "chip"; scope: SearchScope }
  | { kind: "photo" }
  | { kind: "scan" }
  | { kind: "clear" };

const PHOTO_HREF = "/search?with=photo";
const SCAN_HREF = "/search?with=scan";
const PHOTO: Option = { kind: "photo" };
const SCAN: Option = { kind: "scan" };
const CLEAR: Option = { kind: "clear" };

/** The option ↑ ↓ picked: the focus ring, as the field keeps the focus. */
const ACTIVE_RING =
  "data-active:outline-solid data-active:outline-2 data-active:outline-offset-2 data-active:outline-act-ink";

/** The field at its size, while the route is unknown (Cache Components). */
export function HeaderSearchFrame() {
  return (
    <div
      aria-hidden
      className="h-11 w-80 shrink-0 rounded-md border border-edge-2 bg-surface-1"
    />
  );
}
