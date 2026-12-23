"use client";

import {
  createContext,
  type ReactNode,
  type RefObject,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  HeaderSearch,
  type HeaderSearchConfig,
  HeaderSearchFrame,
} from "@/components/search/HeaderSearch";
import { cn } from "@/lib/utils";

// The field moved to `components/search/HeaderSearch.tsx` (L4); these stay
// importable from the header for its callers and tests.
export {
  HEADER_SEARCH_LABEL,
  HEADER_SEARCH_SCOPES,
} from "@/components/search/HeaderSearch";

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
 * MC-header: the header search's scope and placeholder for the screen that
 * is mounted (DSB-44 "Search lists", G-18). The last screen to set it wins,
 * and leaving puts back the default (All, "Search items, places, lists").
 */
const NO_SEARCH: HeaderSearchConfig = {};
const HeaderSearchContext = createContext<HeaderSearchConfig | null>(NO_SEARCH);
const HeaderSearchSetter = createContext<
  (config: HeaderSearchConfig | null) => void
>(() => {});

/**
 * A page's part of the desktop header: its back control, title, what sits
 * beside the title, meta line and actions. Renders nothing below `md` (the
 * header is hidden there) or outside the shell.
 */
export function DesktopHeaderContent({
  back,
  title,
  beside,
  meta,
  actions,
  search,
  heading = true,
}: {
  back?: ReactNode;
  title: ReactNode;
  /**
   * Whether the title is the page's `<h1>` (the default). A page that draws
   * its own h1 in the content (the item page's name, F-34) passes `false`,
   * so the header's title is plain text and the page has one h1.
   */
  heading?: boolean;
  /**
   * What sits right after the title, in the lead (F-45: the Cellars and
   * Recipes segments, a cellar's own meta), rather than in `back`.
   */
  beside?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  /**
   * The header search on this screen: its default scope and placeholder,
   * or with `onQuery` the screen's own search (F-137). `null`: the page draws
   * its own field, so the header has none (Recipes, R-534).
   */
  search?: HeaderSearchConfig | null;
}) {
  const slots = useContext(HeaderSlotsContext);
  const setSearch = useContext(HeaderSearchSetter);
  const scope = search?.scope;
  const placeholder = search?.placeholder;
  const query = search?.query;
  // The screen's latest `onQuery`, behind one stable function: a new
  // closure each render must not hand the field a new config.
  const onQuery = useRef(search?.onQuery);
  onQuery.current = search?.onQuery;
  const claims = search?.onQuery !== undefined;
  const none = search === null;
  useEffect(() => {
    if (none) {
      setSearch(null);
      return () => setSearch(NO_SEARCH);
    }
    if (scope === undefined && placeholder === undefined && !claims) return;
    setSearch({
      scope,
      placeholder,
      ...(claims
        ? { onQuery: (words: string) => onQuery.current?.(words), query }
        : {}),
    });
    return () => setSearch(NO_SEARCH);
  }, [setSearch, none, scope, placeholder, claims, query]);
  return (
    <>
      {slots.lead !== null &&
        createPortal(
          <>
            {back}
            <div className="flex min-w-0 flex-col gap-0.5">
              {heading ? (
                <h1 className="t-screen truncate text-ink">{title}</h1>
              ) : (
                <p className="t-screen truncate text-ink">{title}</p>
              )}
              {meta !== undefined && (
                <p className="t-cap truncate text-ink-2">{meta}</p>
              )}
            </div>
            {beside}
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
  const [search, setSearch] = useState<HeaderSearchConfig | null>(NO_SEARCH);
  return (
    <HeaderSlotsSetter.Provider value={setSlots}>
      <HeaderSlotsContext.Provider value={slots}>
        <HeaderSearchSetter.Provider value={setSearch}>
          <HeaderSearchContext.Provider value={search}>
            {children}
          </HeaderSearchContext.Provider>
        </HeaderSearchSetter.Provider>
      </HeaderSlotsContext.Provider>
    </HeaderSlotsSetter.Provider>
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
  const search = useContext(HeaderSearchContext);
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
      <div
        ref={lead}
        data-slot="header-lead"
        className="flex min-w-0 flex-1 items-center gap-3"
      />
      <div ref={actions} className="flex shrink-0 items-center gap-3" />
      {search !== null && (
        // R-529: the field gives its room to the title in a narrow window.
        <div className="contents max-lg:*:w-56 max-[1000px]:*:w-44">
          <Suspense fallback={<HeaderSearchFrame />}>
            <HeaderSearch
              scope={search.scope}
              placeholder={search.placeholder}
              query={search.query}
              onQuery={search.onQuery}
            />
          </Suspense>
        </div>
      )}
    </header>
  );
}
