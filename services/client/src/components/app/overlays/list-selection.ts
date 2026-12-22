"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type KeyGroup, useAppKey, usePageKeys } from "./app-keys";
import { openLayers } from "./layers";

/**
 * A desktop list with a selection and the 440 pane (MC-sel, L2): J and K
 * move the selection (and the pane, when it is open) and keep the row in
 * view; Enter opens the pane on the selection, and a second Enter opens the
 * page; O opens the page. With `enter: "page"` (FR-2, the shelf and the list
 * page) Enter opens the page and Space the pane. Escape closes the pane (it is an overlay layer,
 * so `closeTopOnEscape` has it), then a second Escape clears the selection
 * (the page fallback in `app-keys.ts`, G-19).
 *
 * The keys are off while typing and inside a dialog (`handleAppKey`), while
 * an overlay above the pane is open, and when `enabled` is false (a phone).
 * The pane itself is the caller's `DesktopPane`, given `paneOpen`,
 * `closePane` and `previous`/`next` for its discs.
 */
export type ListSelectionOptions<T> = {
  items: readonly T[];
  getId: (item: T) => string;
  /** False turns the keys off (a phone, or the list is not showing). */
  enabled?: boolean;
  /** The pane opened on `item`, or moved to it while open. */
  onOpen?: (item: T) => void;
  /**
   * Open `item`'s own page (O; Enter with the pane already on it, or always
   * under `enter: "page"`).
   */
  onOpenPage?: (item: T) => void;
  /**
   * What Enter opens. `"pane"` (the default): the pane, then the page.
   * `"page"` (FR-2): the page, and Space opens the pane.
   */
  enter?: "pane" | "page";
  /**
   * The group the keys dialog lists for these keys. Left out, the one that
   * matches `enter`; `null` when the screen lists its own (To finish).
   */
  keys?: KeyGroup | null;
  /**
   * A row's element when the caller can't hand it a `rowProps(id).ref` (the
   * cellar shelf's tiles, F-277): the hook finds focus and the row through it.
   */
  rowElement?: (id: string) => HTMLElement | null;
};

export type ListRowProps = {
  "aria-selected": boolean;
  "data-selected"?: "";
  onClick: () => void;
  ref: (element: HTMLElement | null) => void;
};

export type ListSelection<T> = {
  selectedId: string | null;
  /** The selected item, while it is still in `items`. */
  selected: T | undefined;
  select: (id: string | null) => void;
  paneOpen: boolean;
  openPane: (id?: string) => void;
  closePane: () => void;
  next: () => void;
  previous: () => void;
  /** On a grid: the row below (1) or above (-1), nearest across (DESK-40). */
  stepRow: (step: 1 | -1) => void;
  rowProps: (id: string) => ListRowProps;
};

/** The rows the keys dialog lists while a selectable list is mounted. */
export const LIST_SELECTION_KEYS: KeyGroup = {
  title: "In the list",
  rows: [
    { keys: "J K", does: "Next, previous" },
    { keys: "Enter", does: "Open in the pane" },
    { keys: "O", does: "Open the page" },
    { keys: "Esc", does: "Close the pane, then clear the selection" },
  ],
};

/** The same, under `enter: "page"` (FR-2, F-135): Enter is the page. */
export const LIST_SELECTION_PAGE_KEYS: KeyGroup = {
  title: "In the list",
  rows: [
    { keys: "J K", does: "Next, previous" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Open in the pane" },
    { keys: "Esc", does: "Close the pane, then clear the selection" },
  ],
};

const FOCUSABLE =
  "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]";

/**
 * Where focus goes on a row (F-276, F-277): the row itself when it takes
 * focus, else its `data-row-focus` control, its link, or its first control.
 * A wrapper `li` or `div` can't hold focus, so focusing it did nothing.
 */
export function rowFocusTarget(row: HTMLElement): HTMLElement {
  if (row.matches(FOCUSABLE)) return row;
  return (
    row.querySelector<HTMLElement>("[data-row-focus]") ??
    row.querySelector<HTMLElement>("a[href]") ??
    row.querySelector<HTMLElement>(FOCUSABLE) ??
    row
  );
}

/** The selection's next index, held at the ends; the first row when none. */
export function stepIndex(
  current: number,
  length: number,
  step: 1 | -1,
): number {
  if (length === 0) return -1;
  if (current < 0) return step === 1 ? 0 : length - 1;
  return Math.min(Math.max(current + step, 0), length - 1);
}

/**
 * The index one row down (1) or up (-1) from `from`, by where the tiles are
 * drawn: the nearest row that way, then the tile closest across. `from`
 * itself past the last row.
 */
export function rowStepIndex(
  boxes: readonly (Pick<DOMRect, "top" | "left"> | undefined)[],
  from: number,
  step: 1 | -1,
): number {
  const here = boxes[from];
  if (here === undefined) return from;
  let best = from;
  let bestDown = Number.POSITIVE_INFINITY;
  let bestAcross = Number.POSITIVE_INFINITY;
  boxes.forEach((box, at) => {
    if (box === undefined) return;
    const down = Math.round((box.top - here.top) * step);
    const across = Math.abs(box.left - here.left);
    if (down < 1) return;
    if (down < bestDown || (down === bestDown && across < bestAcross)) {
      best = at;
      bestDown = down;
      bestAcross = across;
    }
  });
  return best;
}

export function useListSelection<T>({
  items,
  getId,
  enabled = true,
  onOpen,
  onOpenPage,
  enter = "pane",
  keys,
  rowElement,
}: ListSelectionOptions<T>): ListSelection<T> {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paneOpen, setPaneOpen] = useState(false);
  const rows = useRef(new Map<string, HTMLElement>());
  const latest = useRef({ items, getId, onOpen, onOpenPage, rowElement });
  latest.current = { items, getId, onOpen, onOpenPage, rowElement };

  const ids = useMemo(() => items.map(getId), [items, getId]);
  const index = selectedId === null ? -1 : ids.indexOf(selectedId);
  const selected = index === -1 ? undefined : items[index];

  // A selected row that leaves the list takes the selection and pane with it.
  useEffect(() => {
    if (selectedId !== null && index === -1) {
      setSelectedId(null);
      setPaneOpen(false);
    }
  }, [selectedId, index]);

  const itemById = (id: string): T | undefined => {
    const { items: now, getId: idOf } = latest.current;
    return now.find((item) => idOf(item) === id);
  };

  // The row helpers read refs only, so the effects below can hold them.
  const helpers = useRef({
    elementOf: (id: string): HTMLElement | null =>
      rows.current.get(id) ?? latest.current.rowElement?.(id) ?? null,
    focusRow: (id: string) => {
      const row = helpers.current.elementOf(id);
      if (row !== null) rowFocusTarget(row).focus({ preventScroll: true });
    },
    /** The id of the row holding `node`, if any. */
    rowHolding: (node: Node | null): string | null => {
      if (node === null) return null;
      for (const [id, row] of Array.from(rows.current))
        if (row.contains(node)) return id;
      const { rowElement: find, items: now, getId: idOf } = latest.current;
      if (find === undefined) return null;
      for (const item of now) {
        const id = idOf(item);
        if (find(id)?.contains(node)) return id;
      }
      return null;
    },
  });
  const { elementOf, focusRow, rowHolding } = helpers.current;

  const reveal = (id: string) => {
    elementOf(id)?.scrollIntoView?.({ block: "nearest" });
  };

  const select = useCallback((id: string | null) => setSelectedId(id), []);

  const openPane = (id?: string) => {
    const target = id ?? selectedId;
    if (target === null) return;
    const item = itemById(target);
    if (item === undefined) return;
    setSelectedId(target);
    setPaneOpen(true);
    latest.current.onOpen?.(item);
  };

  const closePane = useCallback(() => setPaneOpen(false), []);

  // F-208: a pane that closes takes the focus inside it along; when that
  // leaves focus on nothing (body), it goes back to the selected row, so
  // J/K and Tab carry on from where the list was. F-289: the pane hands
  // focus back to the row that opened it (DesktopPane, a child, so its
  // effect runs first); the row the pane last showed takes it instead.
  const wasOpen = useRef(false);
  useEffect(() => {
    const closed = wasOpen.current && !paneOpen;
    wasOpen.current = paneOpen;
    if (!closed || selectedId === null) return;
    const active = document.activeElement;
    const holder = helpers.current.rowHolding(active);
    const onOtherRow = holder !== null && holder !== selectedId;
    if (
      !onOtherRow &&
      active !== null &&
      active !== document.body &&
      active.isConnected
    )
      return;
    helpers.current.focusRow(selectedId);
  }, [paneOpen, selectedId]);

  const moveTo = (pick: (from: number) => number) => {
    // F-252, F-276: with focus on a row (tabbed to, or as F-208 leaves it),
    // that row is where J and K step from, and focus moves with the ring, or
    // Space would press the old, focused row. From body focus joins the
    // ring too; focus anywhere else (a field, the pane) stays.
    const active = document.activeElement;
    const focused = rowHolding(active);
    const onBody = active === null || active === document.body;
    const from = focused === null ? index : ids.indexOf(focused);
    const id = ids[pick(from)];
    if (id === undefined) return;
    if ((focused !== null && focused !== id) || onBody) focusRow(id);
    if (id === selectedId) return;
    setSelectedId(id);
    reveal(id);
    const item = itemById(id);
    if (paneOpen && item !== undefined) latest.current.onOpen?.(item);
  };
  const move = (step: 1 | -1) =>
    moveTo((from) => stepIndex(from, ids.length, step));
  const next = () => move(1);
  const previous = () => move(-1);
  const stepRow = (step: 1 | -1) =>
    moveTo((from) => {
      if (from < 0) return stepIndex(from, ids.length, step);
      return rowStepIndex(
        ids.map((id) => elementOf(id)?.getBoundingClientRect()),
        from,
        step,
      );
    });

  const openPage = (): boolean => {
    const { onOpenPage: open } = latest.current;
    if (selected === undefined || open === undefined) return false;
    open(selected);
    return true;
  };

  // F-276, F-277: a row you tab to is the ring's row, so the ring and focus
  // never mark two rows. With the pane open the pane keeps its row.
  const paneNow = useRef(paneOpen);
  paneNow.current = paneOpen;
  useEffect(() => {
    if (!enabled) return;
    const onFocusIn = (event: FocusEvent) => {
      if (paneNow.current) return;
      const id = helpers.current.rowHolding(event.target as Node | null);
      if (id !== null) setSelectedId(id);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [enabled]);

  // The keys are the list's only when nothing sits above it: the pane is
  // its own layer, anything more is someone else's.
  const live = () => enabled && openLayers() <= (paneOpen ? 1 : 0);

  useAppKey("j", () => {
    if (!live() || ids.length === 0) return false;
    next();
  });
  useAppKey("k", () => {
    if (!live() || ids.length === 0) return false;
    previous();
  });
  useAppKey("Enter", () => {
    if (!live() || selectedId === null) return false;
    if (paneOpen || enter === "page") return openPage();
    openPane(selectedId);
  });
  useAppKey(" ", () => {
    if (enter !== "page" || !live() || selectedId === null) return false;
    openPane(selectedId);
  });
  useAppKey("o", () => {
    if (!live()) return false;
    return openPage();
  });
  useAppKey("Escape", () => {
    if (!enabled) return false;
    if (paneOpen) {
      setPaneOpen(false);
      return;
    }
    if (selectedId === null) return false;
    setSelectedId(null);
  });
  const group =
    keys !== undefined
      ? keys
      : enter === "page"
        ? LIST_SELECTION_PAGE_KEYS
        : LIST_SELECTION_KEYS;
  usePageKeys(enabled ? group : null);

  // F-277: under `enter: "page"` a row's control is its link, and Space on a
  // focused link is the browser's (it scrolls; `pressesControl` leaves it
  // there). Space is the pane's key on this list, so it takes it.
  // F-288 (FR-2): Enter on that link is the browser's too, and the shelf's
  // link click peeks in the pane; Enter is the page's key, so it takes it.
  const onLinkKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onLinkKey.current = (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    if (event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("a[href]") === null)
      return;
    const id = rowHolding(target);
    if (id === null || !live()) return;
    if (event.key === "Enter") {
      const item = itemById(id);
      const { onOpenPage: open } = latest.current;
      if (item === undefined || open === undefined) return;
      event.preventDefault();
      setSelectedId(id);
      open(item);
      return;
    }
    event.preventDefault();
    if (paneOpen && id === selectedId) setPaneOpen(false);
    else openPane(id);
  };
  useEffect(() => {
    if (!enabled || enter !== "page") return;
    const onKeyDown = (event: KeyboardEvent) => onLinkKey.current(event);
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, enter]);

  const rowProps = (id: string): ListRowProps => ({
    "aria-selected": id === selectedId,
    "data-selected": id === selectedId ? "" : undefined,
    onClick: () => openPane(id),
    ref: (element) => {
      if (element === null) rows.current.delete(id);
      else rows.current.set(id, element);
    },
  });

  return {
    selectedId: index === -1 ? null : selectedId,
    selected,
    select,
    paneOpen: paneOpen && selected !== undefined,
    openPane,
    closePane,
    next,
    previous,
    stepRow,
    rowProps,
  };
}
