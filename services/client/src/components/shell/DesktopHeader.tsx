"use client";

import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { FilterChip } from "@/components/app/FilterChip";
import { Barcode, ICON_STROKE, Photo, Search } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { Kbd } from "@/components/app/overlays/Kbd";
import { useNavigate } from "@/components/app/useNavigate";
import { textSearchHref } from "@/components/search/search-navigation";
import type { SearchSection } from "@/components/search/universal-search";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * The desktop header (KIT § 3 Desktop, every desktop board; DSA-5, DSB-1):
 * 76 tall over the content column, beside the rail. On the left the page's
 * back, title (28/32 300) and meta line; on the right the page's actions,
 * then the 320 search field, always last, with its "/" keycap. Scrolled, it
 * gains the bar shadow (`.hdr.sh`).
 *
 * The shell draws it on every routed desktop page; a page fills the left and
 * the actions with `DesktopHeaderContent`, which portals into it. A page that
 * does not yet has a header with the search alone (each screen's own header
 * is its stream's, 5B).
 */

/** Where `DesktopHeaderContent` portals to: the header's lead and actions. */
type HeaderSlots = {
  lead: HTMLElement | null;
  actions: HTMLElement | null;
};

const NO_SLOTS: HeaderSlots = { lead: null, actions: null };
const HeaderSlotsContext = createContext<HeaderSlots>(NO_SLOTS);
const HeaderSlotsSetter = createContext<(slots: HeaderSlots) => void>(() => {});

/**
 * A page's part of the desktop header: its back control, title, meta line
 * and actions. Renders nothing below `md` (the header is hidden there) or
 * outside the shell.
 */
export function DesktopHeaderContent({
  back,
  title,
  meta,
  actions,
}: {
  back?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  const slots = useContext(HeaderSlotsContext);
  return (
    <>
      {slots.lead !== null &&
        createPortal(
          <>
            {back}
            <div className="flex min-w-0 flex-col gap-0.5">
              <h1 className="t-screen truncate text-ink">{title}</h1>
              {meta !== undefined && (
                <p className="t-cap truncate text-ink-2">{meta}</p>
              )}
            </div>
          </>,
          slots.lead,
        )}
      {slots.actions !== null &&
        actions !== undefined &&
        createPortal(actions, slots.actions)}
    </>
  );
}

/** Gives the pages under the shell the header's slots. */
export function DesktopHeaderProvider({ children }: { children: ReactNode }) {
  const [slots, setSlots] = useState<HeaderSlots>(NO_SLOTS);
  return (
    <HeaderSlotsSetter.Provider value={setSlots}>
      <HeaderSlotsContext.Provider value={slots}>
        {children}
      </HeaderSlotsContext.Provider>
    </HeaderSlotsSetter.Provider>
  );
}

/** The header field's name and placeholder (Home-desktop § Accessibility). */
export const HEADER_SEARCH_LABEL = "Search items, places, lists";

/**
 * The search popover's kinds in A96's order (F-28), as `/search?in=` values
 * (null is All). A96 also sets Lists, between Places and Recipes; /search
 * has no Lists section yet, so the chip waits for one rather than offering
 * a scope that searches everything.
 */
export const HEADER_SEARCH_SCOPES: readonly {
  label: string;
  scope: SearchSection | null;
}[] = [
  { label: "All", scope: null },
  { label: "Items", scope: "items" },
  { label: "Places", scope: "places" },
  { label: "Recipes", scope: "recipes" },
  { label: "Makers", scope: "brands" },
  { label: "Cellars", scope: "bottles" },
];

const RECENTS_KEY = "ca:recent-searches";
const RECENTS_MAX = 5;

/** The recent searches, newest first (this browser only). */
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

function writeRecents(recents: readonly string[]): void {
  try {
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(recents));
  } catch {
    // Private mode or a full store: recents are a convenience.
  }
}

/** `query` first, without a repeat, capped at five. */
export const withRecent = (
  recents: readonly string[],
  query: string,
): string[] =>
  [query, ...recents.filter((q) => q !== query)].slice(0, RECENTS_MAX);

/**
 * The header field (WALK-33): focus, a click or `/` opens the search
 * popover; Return goes to /search?q= in the chosen scope; Esc closes the
 * popover, then blurs the field. On /search it holds the query.
 */
function HeaderSearch() {
  const navigate = useNavigate();
  const pathname = usePathname() ?? "/";
  const params = useSearchParams();
  const urlQuery = pathname === "/search" ? (params?.get("q") ?? "") : "";
  const [value, setValue] = useState(urlQuery);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<SearchSection | null>(null);
  const [recents, setRecents] = useState<string[]>([]);
  const wrap = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popoverId = useId();

  useEffect(() => setValue(urlQuery), [urlQuery]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a route change closes the popover.
  useEffect(() => setOpen(false), [pathname]);

  const show = useCallback(() => {
    setRecents(readRecents());
    setOpen(true);
  }, []);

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
    const trimmed = query.trim();
    if (trimmed !== "") writeRecents(withRecent(readRecents(), trimmed));
    setOpen(false);
    navigate.push(textSearchHref(trimmed, scope));
  };

  const clear = () => {
    const before = recents;
    writeRecents([]);
    setRecents([]);
    notify("Cleared recent searches", {
      undo: () => {
        writeRecents(before);
        setRecents(before);
      },
    });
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
      <div className="flex h-11 items-center gap-2 rounded-md border border-edge-2 bg-surface-1 pr-2 pl-3 text-ink-3 focus-within:border-act-ink focus-within:ring-1 focus-within:ring-act-ink focus-within:ring-inset">
        <Search
          aria-hidden
          className="size-5 shrink-0"
          strokeWidth={ICON_STROKE}
        />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label={HEADER_SEARCH_LABEL}
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-autocomplete="none"
          placeholder={HEADER_SEARCH_LABEL}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onFocus={show}
          onClick={() => {
            if (!open) show();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              run(value);
            }
          }}
          className="t-body h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {value === "" && !open && <Kbd keys="/" />}
      </div>
      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Search"
          data-slot="header-search-popover"
          className="absolute top-full right-0 z-50 mt-1.5 flex w-110 flex-col rounded-md border border-edge bg-surface-1 py-2 shadow-pop"
        >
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
          {recents.length > 0 && (
            <section aria-label="Recent" className="mt-4 flex flex-col">
              <div className="flex items-center justify-between px-4">
                <h2 className="t-cap text-ink-2">Recent</h2>
                <Button variant="quiet" size="sm" onClick={clear}>
                  Clear
                </Button>
              </div>
              <ul className="flex flex-col">
                {recents.map((query) => (
                  <li key={query}>
                    <Link
                      href={textSearchHref(query, scope)}
                      underline="none"
                      onClick={() => {
                        writeRecents(withRecent(readRecents(), query));
                        setOpen(false);
                      }}
                      className="t-body flex min-h-11 items-center gap-3 px-4 text-ink outline-none hover:bg-raised focus-visible:bg-raised"
                    >
                      <Search
                        aria-hidden
                        className="size-5 shrink-0 text-ink-3"
                        strokeWidth={ICON_STROKE}
                      />
                      <span className="truncate">{query}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="mt-2 flex items-center gap-2 border-edge border-t px-3 pt-3">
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
function HeaderSearchFrame() {
  return (
    <div
      aria-hidden
      className="h-11 w-80 shrink-0 rounded-md border border-edge-2 bg-surface-1"
    />
  );
}

/**
 * The header. `scrollerRef` is the shell's inner scroller: once it has
 * scrolled, the header gains the bar shadow.
 */
export function DesktopHeader({
  scrollerRef,
  className,
}: {
  scrollerRef: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const setSlots = useContext(HeaderSlotsSetter);
  const lead = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setSlots({ lead: lead.current, actions: actions.current });
    return () => setSlots(NO_SLOTS);
  }, [setSlots]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (el === null) return;
    const onScroll = () => setScrolled(el.scrollTop > 0);
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollerRef]);

  return (
    <header
      data-slot="desktop-header"
      data-scrolled={scrolled ? "" : undefined}
      className={cn(
        "relative z-20 h-19 shrink-0 items-center gap-3 bg-background px-8",
        scrolled && "shadow-bar",
        className,
      )}
    >
      <div ref={lead} className="flex min-w-0 flex-1 items-center gap-3" />
      <div ref={actions} className="flex shrink-0 items-center gap-3" />
      <Suspense fallback={<HeaderSearchFrame />}>
        <HeaderSearch />
      </Suspense>
    </header>
  );
}
