"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { ADD_KEYS, CAPTURE_HREF, TABS } from "../nav";
import { closeTopOnEscape, openLayers } from "./layers";

/**
 * The desktop keys (KIT § 3 Desktop), handled on the app element — never the
 * document (KIT amendments) — so a key typed into a field, a sheet or a
 * dialog never reaches them.
 *
 * The shell owns the global ones (RA-20, WALK-33): Esc (close what is on
 * top), `/` (the header search), `?` (the keys), N (Add) and the `G` chords
 * (G H Home, G C Cellars, G L Lists, G M Map, G P Me). M is not Map: the
 * single letters are the screens' (L5-22). A screen adds its own (J/K,
 * Enter, 1–5, ⌫, T, F, O on the cellar grid) with `useAppKey`, live while it
 * is mounted, and lists them in the keys dialog with `usePageKeys`. A
 * screen's single key wins over the shell's, but never over a `G` chord: G
 * arms the chord whatever the screen holds, and for one second the next key
 * is the chord's (Q-39: H stays Favorite on a page, G H still goes Home). A
 * handler that returns `false` declines the key (a desktop key on a phone,
 * say), and it goes on to the shell's keys and then the browser, whose
 * default is kept.
 */
export type AppKeyHandler = (event: KeyboardEvent | AppKeyEvent) => unknown;

/** The parts of a keyboard event the handlers read (React's or the DOM's). */
export type AppKeyEvent = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
  /** Set when a sheet or popover already handled the key (H5-203). */
  defaultPrevented?: boolean;
};

const screenKeys = new Map<string, AppKeyHandler[]>();

/** Registers a screen's key while the calling component is mounted. */
export function useAppKey(key: string, handler: AppKeyHandler): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const wrapped: AppKeyHandler = (event) => ref.current(event);
    const list = screenKeys.get(key) ?? [];
    list.push(wrapped);
    screenKeys.set(key, list);
    return () => {
      const now = screenKeys.get(key) ?? [];
      const index = now.indexOf(wrapped);
      if (index !== -1) now.splice(index, 1);
      if (now.length === 0) screenKeys.delete(key);
    };
  }, [key]);
}

/** The newest screen handler for `key`; whether it took the key. */
const runScreenKey = (
  key: string,
  event: KeyboardEvent | AppKeyEvent,
): boolean => {
  const own = screenKeys.get(key);
  return own !== undefined && own.length > 0 && own.at(-1)?.(event) !== false;
};

/** What Add opens with (MC-add): dropped files, or a mode to start in. */
export type OpenAddOptions = {
  files?: File[];
  mode?: "photo" | "type" | "import";
};
export type OpenAdd = (options?: OpenAddOptions) => void;

/**
 * MC-add's hook point. N and the rail's Add call the shell's `openAdd` when
 * one is provided (the desktop Add dialog, L22), and go to `/add` when not
 * (a phone, or a shell that has none yet).
 */
let addAction: OpenAdd | null = null;
const addListeners = new Set<() => void>();

/** Provides `openAdd` while the caller is mounted; `null` provides none. */
export function useProvideAddAction(openAdd: OpenAdd | null): void {
  const ref = useRef(openAdd);
  ref.current = openAdd;
  const provided = openAdd !== null;
  useEffect(() => {
    if (!provided) return;
    const action: OpenAdd = (options) => ref.current?.(options);
    addAction = action;
    addListeners.forEach((listener) => {
      listener();
    });
    return () => {
      if (addAction === action) addAction = null;
      addListeners.forEach((listener) => {
        listener();
      });
    };
  }, [provided]);
}

/** The provided `openAdd`, or `null` when Add is still the `/add` route. */
export function useOpenAdd(): OpenAdd | null {
  return useSyncExternalStore(
    (listener) => {
      addListeners.add(listener);
      return () => addListeners.delete(listener);
    },
    () => addAction,
    () => null,
  );
}

/** Opens Add: the provided dialog, else `navigate("/add")`. */
export function openAddOr(
  navigate: (href: string) => void,
  options?: OpenAddOptions,
): void {
  if (addAction !== null) addAction(options);
  else navigate(CAPTURE_HREF);
}

/** Inputs that are pressed, not typed in (R-411). */
const PRESSED =
  "input:is([type='checkbox'], [type='radio'], [type='button'], [type='submit'], [type='reset'])";

/** Whether a key was typed somewhere text goes. */
export const isTyping = (target: EventTarget | null): boolean => {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  const field = target.closest(
    "input, textarea, select, [contenteditable='true']",
  );
  return field !== null && !field.matches(PRESSED);
};

/**
 * Enter and Space on a focused control are the control's: they press the
 * button, tick the box or follow the link (F-90), never a screen's key. So
 * are the arrows on a radio, which choose the next one.
 */
const pressesControl = (key: string, target: EventTarget | null): boolean => {
  if (typeof Element === "undefined" || !(target instanceof Element))
    return false;
  if (key === "Enter" || key === " ")
    return (
      target.closest(
        `button, a[href], summary, [role='button'], [role='link'], ${PRESSED}`,
      ) !== null
    );
  return key.startsWith("Arrow") && target.matches("input[type='radio']");
};

/** Whether the key landed inside an open dialog (a sheet, a popover). */
const inDialog = (target: EventTarget | null): boolean =>
  typeof Element !== "undefined" &&
  target instanceof Element &&
  target.closest('[role="dialog"], [role="alertdialog"]') !== null;

export type ShellKeyActions = {
  navigate: (href: string) => void;
  openKeys: () => void;
  focusSearch: () => boolean;
};

/** How long a `G` holds the chord open for its second key. */
export const CHORD_WINDOW_MS = 1000;

/** The chord state the app element keeps between keys. */
export type ChordState = { armed: boolean; at?: number };

/** The second key of a `G` chord → where it goes. */
const CHORDS: Record<string, string> = Object.fromEntries(
  TABS.filter((t) => t.keys.startsWith("G ")).map((t) => [
    t.keys.slice(2).toLowerCase(),
    t.href,
  ]),
);

/**
 * A key on the app element → the action, or nothing. Returns whether it was
 * handled (the caller then prevents the default). `chord` is the chord
 * state: `G` arms it, and a key within `CHORD_WINDOW_MS` reads it; later
 * than that the key is an ordinary key again.
 */
export function handleAppKey(
  event: AppKeyEvent,
  actions: ShellKeyActions,
  chord: ChordState,
  now: number = Date.now(),
): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.key === "Escape") {
    chord.armed = false;
    // H5-203: a sheet or popover that took this Escape has closed itself;
    // the pane beneath it stays.
    if (event.defaultPrevented === true) return false;
    if (closeTopOnEscape()) return true;
    // G-19: with nothing open, a screen's own Escape (clear the list's
    // selection) has it, unless it was typed into a field or a dialog.
    if (openLayers() > 0) return false;
    if (isTyping(event.target) || inDialog(event.target)) return false;
    return runScreenKey("Escape", event);
  }
  if (isTyping(event.target) || inDialog(event.target)) return false;
  if (pressesControl(event.key, event.target)) return false;

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (chord.armed && now - (chord.at ?? now) <= CHORD_WINDOW_MS) {
    chord.armed = false;
    const href = CHORDS[key];
    if (href !== undefined) {
      actions.navigate(href);
      return true;
    }
    return false;
  }
  chord.armed = false;

  // G is the chord's before it is any screen's, and / is the header
  // search's (WALK-33): a screen's own field is reached by clicking it.
  if (key === "g") {
    chord.armed = true;
    chord.at = now;
    return true;
  }
  if (key === "/") {
    if (!actions.focusSearch()) actions.navigate("/search");
    return true;
  }

  if (runScreenKey(key, event)) return true;

  switch (key) {
    case "?":
      actions.openKeys();
      return true;
    case ADD_KEYS.toLowerCase():
      openAddOr(actions.navigate);
      return true;
    default:
      return false;
  }
}

/** One row of the keys dialog: the keycaps, then what they do. */
export type KeyRow = { keys: string; does: string };

/** A titled group of rows ("Anywhere", "On Home", "In Edit order"). */
export type KeyGroup = { title: string; rows: readonly KeyRow[] };

/**
 * The keys that work anywhere (RA-20; the keys dialog's first column, as
 * every desktop board draws it).
 */
export const ANYWHERE_KEYS: KeyGroup = {
  title: "Anywhere",
  rows: [
    ...TABS.map((tab) => ({ keys: tab.keys, does: tab.label })),
    { keys: "/", does: "Search" },
    { keys: ADD_KEYS, does: "Add" },
    { keys: "?", does: "Keys" },
    { keys: "Esc", does: "Close what is on top" },
  ],
};

/**
 * The screens' own groups, in mount order. A screen lists its keys with
 * `usePageKeys` while it is mounted; the keys dialog draws them beside
 * Anywhere ("On this page" when the group has no title of its own).
 */
let pageGroups: readonly KeyGroup[] = [];
const pageListeners = new Set<() => void>();

const emitPageGroups = (next: readonly KeyGroup[]) => {
  pageGroups = next;
  pageListeners.forEach((listener) => {
    listener();
  });
};

/** Adds a group to the keys dialog; the returned function takes it off. */
export function addPageKeys(group: KeyGroup): () => void {
  emitPageGroups([...pageGroups, group]);
  return () => emitPageGroups(pageGroups.filter((g) => g !== group));
}

/**
 * Lists a screen's keys in the keys dialog while the caller is mounted.
 * Pass a stable group (a module constant, or memoised): a new object each
 * render re-registers it.
 */
export function usePageKeys(group: KeyGroup | null): void {
  useEffect(() => (group === null ? undefined : addPageKeys(group)), [group]);
}

/** The groups the mounted screens list, for the keys dialog. */
export function usePageKeyGroups(): readonly KeyGroup[] {
  return useSyncExternalStore(
    (listener) => {
      pageListeners.add(listener);
      return () => pageListeners.delete(listener);
    },
    () => pageGroups,
    () => EMPTY_GROUPS,
  );
}

const EMPTY_GROUPS: readonly KeyGroup[] = [];

/** A screen's own group: "On Home", "On this list", or untitled ("On this page"). */
const isPageGroup = (group: KeyGroup) =>
  group.title === "" || group.title.startsWith("On ");

/**
 * The groups the keys sheet draws beside Anywhere (F-226, FR-15): the
 * screen's own groups first, then a helper's ("In the list") with only the
 * keys nothing before it lists, Anywhere included. A helper left with no
 * rows is not drawn. The first group keeps every row, its own Esc too
 * ("In Edit order": Done).
 */
export function sheetGroups(groups: readonly KeyGroup[]): readonly KeyGroup[] {
  const ordered = [
    ...groups.filter(isPageGroup),
    ...groups.filter((group) => !isPageGroup(group)),
  ];
  const listed = new Set(ANYWHERE_KEYS.rows.map((row) => row.keys));
  const out: KeyGroup[] = [];
  ordered.forEach((group, index) => {
    const rows: readonly KeyRow[] =
      index === 0
        ? group.rows
        : group.rows.filter((row) => !listed.has(row.keys));
    for (const row of group.rows) listed.add(row.keys);
    if (rows.length === 0) return;
    out.push(rows === group.rows ? group : { ...group, rows });
  });
  return out;
}

/**
 * The cellar list's own keys (KIT § 3 Desktop, `kit-desktop-09-keys`), kept
 * here until that screen lists them itself with `usePageKeys` (5B; its
 * `keys.test.ts` reads them). The keys dialog no longer draws this list:
 * it draws Anywhere and the mounted screens' groups.
 */
export const KEY_ROWS: readonly KeyRow[] = [
  { keys: "J K", does: "Next, previous" },
  { keys: "Enter", does: "Open in the pane" },
  { keys: "1 5", does: "Rate, 1 to 5" },
  { keys: "⌫", does: "Clear the selection" },
  { keys: "T", does: "Tiles or rows" },
  { keys: "F", does: "Favorite" },
  { keys: "O", does: "Open the page" },
];
