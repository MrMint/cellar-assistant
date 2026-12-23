"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AddDialog } from "@/components/capture/AddDialog";
import {
  coldAdd,
  coldAddLeave,
  importStartOf,
  phoneAddHeld,
  takeAddReturn,
} from "@/components/capture/add/cold-add";
import {
  ImportDialog,
  type ImportStart,
} from "@/components/capture/import/ImportDialog";
import { UnsavedPhotoNotice } from "@/components/capture/UnsavedPhotoNotice";
import {
  DesktopHeader,
  DesktopHeaderProvider,
} from "@/components/shell/DesktopHeader";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { mainContentProps } from "./main-content";
import { isCaptureRoute } from "./nav";
import { canGoBack, useNavHistoryTracker } from "./nav-history";
import { type OpenAddOptions, useProvideAddAction } from "./overlays/app-keys";
import { useEdgeSwipeBack, usePullToRefresh } from "./overlays/gestures";
import { KeysDialog, useShellKeys } from "./overlays/KeysDialog";
import { afterHistorySettles } from "./overlays/layers";
import { OfflineStrip } from "./overlays/OfflineStrip";
import { PullIndicator } from "./overlays/PullIndicator";
import { usePointerDownPrefetch } from "./prefetch";
import { RouteTransition } from "./RouteTransition";
import { SideRail } from "./SideRail";
import { useShellScrollRestore } from "./scroll-restore";
import { TabBar } from "./TabBar";
import { useNavigate } from "./useNavigate";

const MAKE_MODE = /^\/recipes\/[^/]+\/make\/?$/;

/**
 * Routes that take the whole screen (no tab bar, no padding, no pull or edge
 * swipe): Make mode (L08 "full-screen", CR-5) and the recap deck (L04/L43),
 * whose overlay otherwise sits over chrome that Tab still reaches (CR-14).
 * Each draws its own Close, which goes back (`components/make/leave.ts`).
 */
export const isFullScreenRoute = (pathname: string): boolean =>
  MAKE_MODE.test(pathname) || pathname === "/recap";

/**
 * Whether the rail (and the header) step aside from `md` up as well. Only Make
 * mode: on a desktop the recap is an ordinary page of columns, so it keeps
 * the rail and the search like every other (DESK-29).
 */
const hidesDesktopChrome = (pathname: string): boolean =>
  MAKE_MODE.test(pathname);

/**
 * How the content area treats a route (what `ConditionalPaddingWrapper` did):
 * the map canvas (`/map`) lays itself out edge to edge, and so does
 * `/map/create-place`, whose page draws its own gutter; every other `/map/*`
 * page (a scan's lines) gets the shell's 16 px gutter like any page (F-9,
 * WALK-A-4). Only the canvas clips instead of scrolling, so MapLibre fills exactly the
 * space above the tab bar and its attribution stays visible (N22). The
 * phone's tab bar steps aside on the capture surface (X06, design §2 — the
 * camera has the screen, and Close is the way out); it shows on /search.
 */
export function contentLayout(pathname: string): {
  padded: boolean;
  scrolls: boolean;
  tabBar: boolean;
} {
  const bleeds =
    pathname === "/map" || pathname.startsWith("/map/create-place");
  const fullScreen = isFullScreenRoute(pathname);
  return {
    padded: !bleeds && !fullScreen,
    scrolls: pathname !== "/map",
    // The kit's tab bar never hides on scroll (KIT § 2). It steps aside for
    // the capture surface (X06: the camera has the screen, and Close is the
    // way out) and the full-screen routes, and shows on /search, as the
    // Search boards draw it (FR-2, H-65). The rail stays from `md` up.
    tabBar: !isCaptureRoute(pathname) && !fullScreen,
  };
}

/**
 * Whether the desktop header (DSA-5) sits over the route: on every routed
 * page the rail is, but the capture surface, whose camera has the column,
 * and the map canvas, which the Map boards draw edge to edge under its own
 * controls with no header search over it (H5C-mapa-4).
 */
export const hasDesktopHeader = (pathname: string): boolean =>
  !isCaptureRoute(pathname) &&
  !hidesDesktopChrome(pathname) &&
  pathname !== "/map";

/**
 * The signed-in chrome: `SideRail` from `md` (900, L8) up, `TabBar` below it, and
 * between them the **inner scroller** (D26) — the one element that scrolls,
 * which is what tab re-tap and (later) pull-to-refresh act on.
 *
 * Landmarks (X21): the rail and the tab bar are each a `nav` named "Main"
 * (only one is ever displayed), and the scroller is the page's one `<main>`,
 * the root layout's skip link's target.
 *
 * Layout only. The GraphQL provider, the install prompt and the viewer are
 * the caller's (`components/shell/AppShell.tsx` wraps this). It also starts a
 * route's prefetch at the pointerdown on any in-app link inside it (X24,
 * `prefetch.ts`).
 *
 * Route motion (B05): the scroller is the page-level View Transition
 * (`RouteTransition`), so a push slides it, Back slides it back and a tab
 * switch crossfades it, while the rail and the tab bar — outside it, and
 * anchored by name in `app/view-transitions.css` — stay put.
 *
 * Static shell (Cache Components). On a route with dynamic params
 * (`/wines/[itemId]`) the pathname is unknown while Next prerenders the
 * route's shell, and `usePathname` suspends there. So the frame and the
 * scroller are rendered here without reading the route, with `{children}`
 * directly inside them, and only the parts that do read it (the rail, the
 * tab bar, the gestures, scroll restore) are Suspense leaves. Two things
 * follow. A dynamic route's static shell is the frame, a stand-in rail and
 * tab bar, and the page's own `loading.tsx` skeleton. And no boundary of the
 * shell's sits above the page, so a layout that looks a row up before its
 * `loading.tsx` (`cellars/[cellarId]/items`, `places/[placeId]`,
 * `add/[itemType]`) still answers a missing row with a real 404 before
 * anything streams (D24; bundled docs 02-guides/streaming.md, "Status
 * codes"). In the browser the pathname is always known, so client
 * navigation never shows the stand-ins.
 *
 * The route's layout (padding, clipping, the tab bar's safe-area margin) is
 * CSS keyed off a marker the routed leaf renders (`data-shell-*`, read with
 * `:has()`), so the unrouted frame needs no pathname for its classes; the
 * default, with no marker yet, is the common padded, scrolling page.
 *
 * Kept pages. Next keeps the last pages visited mounted in a hidden
 * `<Activity>`, inside this element, and `:has()` finds what is in them. So a
 * rule on a marker a *page* renders (`data-offline-slot`,
 * `data-tabbar-away`) leaves out one under React's inline `display: none`;
 * without that, Home's own offline strip hid the shell's on every page
 * opened after it (R-503). The `data-shell-*` markers are the shell's own.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { onKeyDown, keysOpen, setKeysOpen } = useShellKeys();
  const scrollerRef = useRef<HTMLElement | null>(null);

  return (
    <DesktopHeaderProvider>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the app element hears the keys bubbling from inside it (KIT § 3); it is not a control. */}
      <div
        data-slot="app-shell"
        onKeyDown={onKeyDown}
        className={cn(
          "group/shell relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row",
          // Phones: reclaim the bottom safe area the root layout pads, so the
          // tab bar's glass runs under the home indicator. It has to be this
          // element: the shell clips (overflow-hidden), so a negative margin
          // on the tab bar itself was cut off at the shell's edge. Nothing
          // between the root layout and here may clip either. Without a tab
          // bar (the search sheet, X10; capture, X06) there is no glass to run
          // under it, so the root layout's padding keeps the content clear.
          "max-md:has-[[data-shell-tabbar]]:mb-[calc(-1*env(safe-area-inset-bottom))]",
        )}
      >
        <Suspense fallback={<RailFrame />}>
          <RoutedRail />
        </Suspense>
        {/* The content column: the desktop header over the scroller. */}
        <div
          data-slot="content-column"
          className="flex min-h-0 min-w-0 flex-1 flex-col"
        >
          <Suspense fallback={<HeaderFrame />}>
            <RoutedHeader scrollerRef={scrollerRef} />
          </Suspense>
          <RouteTransition>
            <main
              {...mainContentProps}
              ref={scrollerRef}
              data-app-scroller=""
              className={cn(
                "min-h-0 min-w-0 flex-1 overflow-x-hidden outline-none",
                "p-4 group-has-[[data-shell-unpadded]]/shell:p-0",
                "overflow-y-auto overscroll-y-contain",
                "group-has-[[data-shell-clip]]/shell:flex group-has-[[data-shell-clip]]/shell:flex-col group-has-[[data-shell-clip]]/shell:overflow-y-hidden",
              )}
            >
              {/* A page that places its own strip (Home, H5-96) hides this one,
                  while it is the page shown (see `AppShell`, "Kept pages"). */}
              <OfflineStrip className="group-has-[[data-offline-slot]:not([style*='display:_none']_*,[style*='display:_none'])]/shell:hidden" />
              {children}
            </main>
          </RouteTransition>
        </div>
        <Suspense fallback={<TabBarFrame />}>
          <RoutedChrome scrollerRef={scrollerRef} />
        </Suspense>
        <KeysDialog open={keysOpen} onOpenChange={setKeysOpen} />
        <Suspense fallback={null}>
          <DesktopAdd />
        </Suspense>
        <UnsavedPhotoNotice />
      </div>
    </DesktopHeaderProvider>
  );
}

/** The rail's surface at its size, while the route is unknown. Decorative. */
function RailFrame() {
  return (
    <div
      aria-hidden
      className="hidden w-22 shrink-0 border-hair border-r bg-surface-1 md:flex"
    />
  );
}

/** The desktop header's height, while the route is unknown. Decorative. */
function HeaderFrame() {
  return <div aria-hidden className="hidden h-19 shrink-0 md:block" />;
}

/**
 * The desktop header (DSA-5): from `md` up on every routed page but the
 * Make mode and the capture surface, which have the screen.
 */
function RoutedHeader({
  scrollerRef,
}: {
  scrollerRef: RefObject<HTMLElement | null>;
}) {
  const pathname = usePathname() ?? "/";
  return !hasDesktopHeader(pathname) ? null : (
    <DesktopHeader scrollerRef={scrollerRef} className="hidden md:flex" />
  );
}

/** The tab bar's surface at its size, while the route is unknown. Decorative. */
function TabBarFrame() {
  return (
    <div
      aria-hidden
      data-shell-tabbar=""
      className="shrink-0 border-hair border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="h-16" />
    </div>
  );
}

function RoutedRail() {
  const pathname = usePathname() ?? "/";
  return hidesDesktopChrome(pathname) ? null : (
    <SideRail className="hidden md:flex" />
  );
}

/**
 * Everything else that reads the route: the layout marker, the tab bar, the
 * installed app's gestures (standalone only; each hook checks), and scroll
 * restore.
 */
function RoutedChrome({
  scrollerRef,
}: {
  scrollerRef: RefObject<HTMLElement | null>;
}) {
  const pathname = usePathname() ?? "/";
  useNavHistoryTracker();
  usePointerDownPrefetch();
  const { padded, scrolls, tabBar } = contentLayout(pathname);
  const rail = !isFullScreenRoute(pathname);

  const router = useRouter();
  const navigate = useNavigate();
  const [hasHistory, setHasHistory] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read on every route change.
  useEffect(() => setHasHistory(canGoBack()), [pathname]);
  useEdgeSwipeBack(scrollerRef, {
    enabled: hasHistory && rail,
    onBack: () => navigate.back(),
  });
  const pull = usePullToRefresh(scrollerRef, {
    enabled: scrolls && rail,
    onRefresh: () => {
      router.refresh();
      return undefined;
    },
  });
  // The pull drags the scroller, which is not this component's element.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (el === null) return;
    el.style.transform = pull.pull > 0 ? `translateY(${pull.pull}px)` : "";
  }, [scrollerRef, pull.pull]);

  return (
    <>
      <span
        hidden
        data-shell-layout=""
        data-shell-unpadded={padded ? undefined : ""}
        data-shell-clip={scrolls ? undefined : ""}
      />
      <PullIndicator state={pull} />
      {tabBar && (
        // A screen's own bar in its place (Select): it renders a
        // `data-tabbar-away` marker, and pads for the safe area itself.
        <div
          data-shell-tabbar=""
          className="contents group-has-[[data-tabbar-away]:not([style*='display:_none']_*,[style*='display:_none'])]/shell:hidden"
        >
          <TabBar className="md:hidden" />
        </div>
      )}
      {/* A push starts at the top; Back and Forward restore (perf audit 7). */}
      <Suspense fallback={null}>
        <ScrollRestore scrollerRef={scrollerRef} pathname={pathname} />
      </Suspense>
    </>
  );
}

/** Back and Forward put the scroller where that page was (perf audit 7). */
function ScrollRestore({
  scrollerRef,
  pathname,
}: {
  scrollerRef: RefObject<HTMLElement | null>;
  pathname: string;
}) {
  const search = useSearchParams()?.toString() ?? "";
  useShellScrollRestore(
    scrollerRef,
    pathname,
    search === "" ? "" : `?${search}`,
  );
  return null;
}

/** `/add` itself, not `/add/import` or `/add/wine` (L22's cold load). */
export const isAddIndexRoute = (pathname: string): boolean =>
  pathname === "/add" || pathname === "/add/";

/** `?mode=` on a cold `/add`, as MC-add's options. */
export const addModeOf = (
  mode: string | null | undefined,
): OpenAddOptions["mode"] =>
  mode === "type" || mode === "import" ? mode : undefined;

type AddState = {
  open: boolean;
  start?: OpenAddOptions;
  /** `?cellar=` from a cold `/add` (To finish's "Add an item", F-10). */
  cellar?: string;
  path: string | null;
};

/** Imports' dialog over a page (F-205), and the page it belongs to. */
type ImportState = { start: ImportStart; path: string } | null;

/** `/add/import` itself (imports' route, a dialog over a page from md). */
const isImportRoute = (pathname: string): boolean =>
  pathname === "/add/import" || pathname === "/add/import/";

/**
 * L22 · MC-add: from `md` up, Add is the 560 `AddDialog` over the page you
 * are on, opened by state (N, the rail's Add, `openAdd`), and the URL does
 * not change. A cold load of `/add` at that width steps back to the page
 * behind it (Home on a cold open) and opens the same dialog there once it
 * has landed, so the dialog's own history entry sits on that page instead of
 * racing the step back (F-12). An `/add` carrying work (a draft, a retake, a
 * retry, a photo) is the capture surface at every width, and
 * `?mode=type|import` is imports' screen (`coldAdd`, F-10). The dialog
 * belongs to the page it opened over: leaving that page closes it. Phones
 * keep the `/add` route (no provider, so N and ＋ navigate).
 *
 * Imports' screen (Type it, Import a spreadsheet) is held the same way from
 * `md` up (F-205): Add's links open it over the same page, and a cold
 * `/add?mode=` or `/add/import` steps off the URL as `/add` does and opens it
 * there, so a real page is always behind it. Back to Add closes it and opens
 * Add again over that page (F-206).
 */
function DesktopAdd() {
  const desktop = useMediaQuery(breakpointUp("md"));
  const pathname = usePathname() ?? "/";
  const query = useSearchParams()?.toString() ?? "";
  const navigate = useNavigate();
  const nav = useRef(navigate);
  nav.current = navigate;
  const [state, setState] = useState<AddState>({ open: false, path: null });
  const [imports, setImports] = useState<ImportState>(null);
  // A cold /add's dialog (or imports'), waiting for the page behind it.
  const waiting = useRef<{ cellar?: string; imports?: ImportStart } | null>(
    null,
  );
  const wide = useRef(desktop);
  wide.current = desktop;
  // Where this document was before the URL it shows now (`null` until a
  // client navigation): a cold /add steps back only onto such a page
  // (F-207).
  const location = pathname + (query === "" ? "" : `?${query}`);
  const shown = useRef<{ now: string; previous: string | null }>({
    now: location,
    previous: null,
  });
  if (shown.current.now !== location) {
    shown.current = { now: location, previous: shown.current.now };
  }

  const here = useRef(pathname);
  here.current = pathname;
  const openAdd = useCallback(
    (start?: OpenAddOptions) =>
      setState({ open: true, start, path: here.current }),
    [],
  );
  useProvideAddAction(desktop ? openAdd : null);

  useEffect(() => {
    const index = isAddIndexRoute(pathname);
    if (!desktop || !(index || isImportRoute(pathname))) return;
    if (index && phoneAddHeld()) return;
    const search = new URLSearchParams(query);
    const read = (name: string) => search.get(name);
    const cold = index ? coldAdd(read) : ({ kind: "import" } as const);
    if (cold.kind === "route") {
      // The capture surface has the column; a dialog left open goes.
      setState((s) => (s.open ? { open: false, path: null } : s));
      return;
    }
    waiting.current =
      cold.kind === "import"
        ? { imports: importStartOf(read) }
        : cold.cellar === undefined
          ? {}
          : { cellar: cold.cellar };
    const leave = coldAddLeave({
      canGoBack: canGoBack(),
      previous: shown.current.previous,
    });
    if (leave === "back") nav.current.back();
    else nav.current.replace("/");
  }, [desktop, pathname, query]);

  // The dialog adopts the page it opened over, and closes when you leave it.
  // Back to Add from imports' screen asks for the dialog the same way, on
  // the page Add was open over (F-206).
  useEffect(() => {
    if (pathname.startsWith("/add/")) return;
    const back = takeAddReturn();
    if (isAddIndexRoute(pathname)) return;
    const cold: { cellar?: string; imports?: ImportStart } | null =
      waiting.current ?? (wide.current ? back : null);
    setImports((s) => (s === null || s.path === pathname ? s : null));
    if (cold !== null) {
      waiting.current = null;
      const start = cold.imports;
      if (start !== undefined) {
        setImports({ start, path: pathname });
        return;
      }
      setState({ open: true, cellar: cold.cellar, path: pathname });
      return;
    }
    setState((s) =>
      !s.open || s.path === pathname ? s : { open: false, path: null },
    );
  }, [pathname]);

  // An Add dialog open as the window narrows stays, with what it holds (VQ-1).
  if (!desktop && !state.open) return null;
  return (
    <>
      <AddDialog
        open={state.open}
        start={state.start}
        cellar={state.cellar}
        onOpenChange={(open) =>
          setState((s) => (open ? { ...s, open } : { open: false, path: null }))
        }
        // Below md imports' screen is its own route.
        {...(desktop
          ? {
              onImport: (start: ImportStart) =>
                setImports({ start, path: here.current }),
            }
          : {})}
      />
      {desktop && imports !== null && (
        <ImportDialog
          start={imports.start}
          onLeave={(toAdd) => {
            const cellar = imports.start.cellar;
            setImports(null);
            // Add opens once the screen's own entry has come off (F-206).
            if (toAdd)
              afterHistorySettles(() =>
                setState({
                  open: true,
                  ...(cellar === undefined ? {} : { cellar }),
                  path: here.current,
                }),
              );
          }}
        />
      )}
    </>
  );
}
