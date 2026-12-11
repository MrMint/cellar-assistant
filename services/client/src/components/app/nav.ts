/**
 * The app's top-level destinations (RA-18 (1), RA-20) and the rule that
 * decides which one is lit. Shared by `TabBar` (phones) and `SideRail` (from
 * `md` up) so the two can never disagree.
 *
 * Five slots: Home · Cellars · ＋ · Lists · Map. Home is the landing (`/`);
 * Search left the bar (Home's field and `/search` stay, and light Home). Me is
 * not a slot: it is the viewer's avatar at the top right of every tab root
 * (`MeAvatar`), opening `/me` as a pushed page, and on the rail it sits at the
 * foot. More is gone (RA-18 (2)): its rows live on their own areas.
 *
 * No `"use client"`: plain data and pure functions, importable from either
 * side of the boundary.
 */
import { Add, type AppIcon, Cellar, Home, Lists, MapIcon, Me } from "./icons";

export type TabKey = "home" | "cellars" | "lists" | "map" | "me";

export type Tab = {
  key: TabKey;
  label: string;
  href: string;
  icon: AppIcon;
  /** The desktop key, shown in the rail's tooltip ("G C"; RA-20). */
  keys: string;
  /**
   * Path prefixes that belong to this tab, beyond `href` itself: the search
   * page and the queues light Home, recipes and makers light Cellars, the
   * pinned lists light Lists, places light Map, and Me's own pages light Me.
   * A page pushed from another tab keeps that tab lit instead (`nav-history`).
   */
  also: readonly string[];
  /**
   * Where a tap goes when this tab is already showing its root, scrolled to
   * the top — the one tap that would otherwise do nothing. Home at the
   * landing opens the full search (X10).
   */
  rootTap?: string;
};

/** The four bar tabs, in bar order; ＋ sits between Cellars and Lists. */
export const BAR_TABS: readonly Tab[] = [
  {
    key: "home",
    label: "Home",
    href: "/",
    icon: Home,
    keys: "G H",
    also: ["/search", "/to-finish", "/needs-details", "/activity"],
    rootTap: "/search",
  },
  {
    key: "cellars",
    label: "Cellars",
    href: "/cellars",
    icon: Cellar,
    keys: "G C",
    // Recipes is a Cellars segment (RA-18 (3)); makers are reached from it.
    also: ["/recipes", "/makers", "/brands"],
  },
  {
    key: "lists",
    label: "Lists",
    href: "/tier-lists",
    icon: Lists,
    keys: "G L",
    // Top rated, Favorites and Want to try are pinned in Lists (RA-18 (3)).
    also: ["/rankings", "/top-rated", "/favorites", "/want-to-try"],
  },
  {
    key: "map",
    label: "Map",
    href: "/map",
    icon: MapIcon,
    keys: "G M",
    // `/discoveries` went to the landing (X10) and redirects there.
    also: ["/places"],
  },
];

/** Me: the avatar, not a bar slot (RA-18 (1)); "G P" on desktop (RA-20). */
export const ME_TAB: Tab = {
  key: "me",
  label: "Me",
  href: "/me",
  icon: Me,
  keys: "G P",
  also: ["/friends", "/users", "/taste-profile", "/recap"],
};

/** Every destination with a key: the bar's four, then Me. */
export const TABS: readonly Tab[] = [...BAR_TABS, ME_TAB];

/** The bar tabs before ＋ (Home, Cellars) and after it (Lists, Map). */
export const LEADING_TABS = BAR_TABS.slice(0, 2);
export const TRAILING_TABS = BAR_TABS.slice(2);

/** Add's key on desktop. */
export const ADD_KEYS = "N";

/** Whether `pathname` is `prefix` or below it (`/map` matches `/map/scans`, not `/mapx`). */
export const isUnder = (pathname: string, prefix: string): boolean =>
  prefix === "/"
    ? pathname === "/"
    : pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The tab a route belongs to, or `undefined` for routes outside the tabs. */
export function activeTab(pathname: string): TabKey | undefined {
  return TABS.find(
    (tab) =>
      isUnder(pathname, tab.href) ||
      tab.also.some((prefix) => isUnder(pathname, prefix)),
  )?.key;
}

/**
 * Whether `pathname` is one of the bar tabs' own roots (`/`, `/cellars`,
 * `/tier-lists`, `/map`). `/me` is not: Me is a pushed page (RA-18 (1)).
 */
export const isTabRoot = (pathname: string): boolean =>
  BAR_TABS.some((tab) => tab.href === pathname);

/**
 * Whether the route is a list drawn on the map (`/map?list=<id>`, DSB-21).
 * The bare `/map`, or an empty `list=`, is Map's root.
 */
export const isListMap = (pathname: string, search: string): boolean =>
  pathname === "/map" && (new URLSearchParams(search).get("list") ?? "") !== "";

/**
 * The tab drawn current for `pathname` from the route alone: a tab's root
 * lights that tab, anything else the tab it belongs to (`activeTab`). A page
 * pushed from another tab keeps that one lit instead (WALK-2, RA-19 (8)):
 * `litTabFor` in `nav-history.ts` adds the origin. `search` is the query
 * (`location.search`): a list's map (`/map?list=`) is the list's page, so
 * it lights Lists, not Map (DSB-21).
 */
export function litTab(
  pathname: string,
  search: string = "",
): TabKey | undefined {
  if (isListMap(pathname, search)) return "lists";
  return (
    activeTab(pathname) ??
    (ITEM_ROUTES.some((prefix) => isUnder(pathname, prefix))
      ? "cellars"
      : undefined)
  );
}

/**
 * An item's page (`/wines/<id>`): a bottle in a cellar, so it lights Cellars
 * (FI2-27) when opened cold or from a page of no tab. It belongs to no tab
 * for breadcrumbs and Back (`activeTab`): a cold Back still goes Home (D7).
 */
const ITEM_ROUTES = [
  "/beers",
  "/wines",
  "/spirits",
  "/coffees",
  "/teas",
  "/sakes",
] as const;

/**
 * The phone bar's lit tab for a lit `key` (FI-3): the bar has no Me, so a
 * `/me` opened cold lights Home, where its Back goes. Pushed from a tab, Me
 * keeps that tab (`originTab`), and the desktop rail lights Me itself.
 */
export function barTabFor(key: TabKey | undefined): TabKey | undefined {
  return key === "me" ? "home" : key;
}

/**
 * Where ＋ goes (X06): the full-screen capture surface — the camera, with the
 * mode row Bottle · Menu · Recipe opening on the last mode used. It replaced
 * X01's chooser sheet; a place is added from the map.
 */
export const CAPTURE_HREF = "/add";

/** The per-type cellar add routes' segments (`/cellars/[id]/wines/add`). */
const CAPTURE_TYPE_SEGMENTS = "items|wines|beers|spirits|coffees|sakes|teas";
const CELLAR_CAPTURE = new RegExp(
  `^/cellars/[^/]+/(?:${CAPTURE_TYPE_SEGMENTS})/add/?$`,
);

/**
 * Routes that are the capture surface, where the tab bar steps aside
 * (design §2: "It hides only in capture"): `/add` and below, and a cellar's
 * own add pages. Not `/cellars/add` (a form for a new cellar) or
 * `/tier-lists/add`.
 */
export const isCaptureRoute = (pathname: string): boolean =>
  isUnder(pathname, CAPTURE_HREF) || CELLAR_CAPTURE.test(pathname);

/** The capture button's own glyph. */
export const CaptureIcon = Add;
