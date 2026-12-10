import type { RowThumb, SearchKind, SearchRow } from "./universal-search";

/**
 * Search's Recent (HOM-27, Shell-Home "Search"): the things you opened from
 * a search — a place, a list, an item — newest first, kept on this device
 * **per account** (as the pour's remembered companions are, F-57): one
 * account never sees another's, and sign-out forgets them all
 * (`forgetSearchRecents`).
 *
 * Only what a row needs is kept: its name, its line, where it goes and a
 * glyph. A photo's URL is presigned and goes stale, so a recent draws the
 * kind's glyph instead.
 */
export type RecentEntry = {
  /** `<kind>:<row key>`: one entry per thing. */
  readonly key: string;
  readonly section: SearchKind;
  readonly title: string;
  /** "Place · Cocktail bar", "List · 113 places". */
  readonly line: string;
  readonly href: string;
  readonly thumb: Extract<RowThumb, { kind: "item" | "icon" }>;
};

/** How many Recent keeps. */
export const RECENTS_CAP = 8;

const PREFIX = "ca.search.recents";

/** The key one account's recents live under. */
export const recentsKey = (userId: string): string => `${PREFIX}:${userId}`;

/** The kind's word that leads a recent's line. */
export const KIND_NOUNS: Readonly<Record<SearchKind, string>> = {
  items: "Item",
  places: "Place",
  lists: "List",
  recipes: "Recipe",
  people: "Person",
  brands: "Maker",
  cellars: "Cellar",
};

const SECTION_ICONS: Readonly<
  Partial<Record<SearchKind, Extract<RowThumb, { kind: "icon" }>["icon"]>>
> = {
  places: "place",
  lists: "list",
  recipes: "recipe",
  brands: "brand",
  cellars: "cellar",
};

/**
 * A result row as a recent, or null for one that opens nothing (a person
 * you are not connected to answers in the row).
 */
export const recentFromRow = (
  section: SearchKind,
  row: SearchRow,
): RecentEntry | null => {
  if (row.href === undefined) return null;
  const line = [KIND_NOUNS[section], row.description]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");
  const icon = SECTION_ICONS[section];
  let thumb: RecentEntry["thumb"];
  if (row.thumb.kind === "item") thumb = row.thumb;
  else if (row.look?.kind === "item")
    thumb = { kind: "item", itemType: row.look.itemType };
  else thumb = { kind: "icon", icon: icon ?? "place" };
  return {
    key: `${section}:${row.key}`,
    section,
    title: row.title,
    line,
    href: row.href,
    thumb,
  };
};

/** `entry` first, any older copy of it gone, at most `RECENTS_CAP`. */
export const withRecent = (
  list: readonly RecentEntry[],
  entry: RecentEntry,
): RecentEntry[] =>
  [entry, ...list.filter((old) => old.key !== entry.key)].slice(0, RECENTS_CAP);

const isText = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

const isEntry = (value: unknown): value is RecentEntry => {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  const thumb = entry.thumb as Record<string, unknown> | null | undefined;
  return (
    isText(entry.key) &&
    isText(entry.section) &&
    entry.section in KIND_NOUNS &&
    isText(entry.title) &&
    typeof entry.line === "string" &&
    isText(entry.href) &&
    // Only the app's own paths: a stored value never sends you off-site.
    (entry.href as string).startsWith("/") &&
    !(entry.href as string).startsWith("//") &&
    typeof thumb === "object" &&
    thumb !== null &&
    ((thumb.kind === "item" && isText(thumb.itemType)) ||
      (thumb.kind === "icon" && isText(thumb.icon)))
  );
};

/** What the store holds, read defensively: a bad entry is dropped. */
export const parseRecents = (raw: string | null): RecentEntry[] => {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(isEntry).slice(0, RECENTS_CAP)
      : [];
  } catch {
    return [];
  }
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key"> & {
  readonly length: number;
};

const local = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** This account's recents; none when nobody is signed in. Never throws. */
export const readRecents = (
  userId: string | null,
  store: Store | null = local(),
): RecentEntry[] => {
  if (userId === null || store === null) return [];
  try {
    return parseRecents(store.getItem(recentsKey(userId)));
  } catch {
    return [];
  }
};

/** Keep this account's recents. Never throws. */
export const writeRecents = (
  userId: string | null,
  list: readonly RecentEntry[],
  store: Store | null = local(),
): void => {
  if (userId === null || store === null) return;
  try {
    if (list.length === 0) store.removeItem(recentsKey(userId));
    else store.setItem(recentsKey(userId), JSON.stringify(list));
  } catch {
    // Private mode or blocked storage: Recent just stays as it was.
  }
};

/**
 * The old query-string recents: one list for every account on the device.
 * Nothing writes it now; sign-out still clears it, so a previous account's
 * queries do not outlive it (C-core-9).
 */
const LEGACY_KEY = "ca:recent-searches";

/** Forget every account's recents (sign-out). Never throws. */
export const forgetSearchRecents = (store: Store | null = local()): void => {
  if (store === null) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key?.startsWith(`${PREFIX}:`) || key === LEGACY_KEY) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Nothing to do: a sign-out must not fail on storage.
  }
};
