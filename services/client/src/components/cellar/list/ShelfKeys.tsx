"use client";

import { useEffect, useRef } from "react";
import {
  isTyping,
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { openLayers } from "@/components/app/overlays/layers";
import { feedback } from "@/lib/feedback";

/**
 * The shelf's own rows in the keys dialog (Cellars-desktop `keys`), beside
 * MC-sel's J K / Enter / O / Esc. A friend's shelf has no Select or Edit.
 */
export const SHELF_KEYS: KeyGroup = {
  title: "On this page",
  rows: [
    { keys: "← →", does: "Previous, next" },
    { keys: "↑ ↓", does: "A row up or down" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Peek in the pane" },
    { keys: "⌘ Enter", does: "In a new tab" },
    { keys: "X", does: "Select" },
    { keys: "⌘ A", does: "Select all" },
    { keys: "T", does: "Tiles or table" },
    { keys: "S", does: "Arrange" },
    { keys: "E", does: "Edit the cellar" },
    { keys: "H", does: "Favorite" },
  ],
};
/** All bottles: no one cellar to edit. */
export const ALL_SHELF_KEYS: KeyGroup = {
  title: "On this page",
  rows: SHELF_KEYS.rows.filter((row) => !["E", "X", "⌘ A"].includes(row.keys)),
};
export const FRIEND_SHELF_KEYS: KeyGroup = {
  title: "On this page",
  rows: [
    { keys: "← →", does: "Previous, next" },
    { keys: "↑ ↓", does: "A row up or down" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Peek in the pane" },
    { keys: "⌘ Enter", does: "In a new tab" },
    { keys: "T", does: "Tiles or table" },
    { keys: "S", does: "Arrange" },
  ],
};

/**
 * The shelf's own keys beside MC-sel's (Cellars-desktop `keys`): arrows
 * follow the grid (DESK-40; J and K are next and previous), Space peeks in the pane, X ticks the selection, T switches
 * tiles and table, S opens Arrange, E edits the cellar, H favourites. ⌘A
 * and ⌘ Enter carry a modifier, which the app's dispatcher leaves to the
 * browser, so they listen on the window (never while typing or under an
 * overlay). A handler returning `false` declines the key.
 */
export function ShelfKeys({
  paneOpen,
  onNext,
  onPrevious,
  onRow,
  onSpace,
  onNewTab,
  onPick,
  onPickAll,
  onToggleView,
  onArrange,
  onEdit,
  onFavourite,
  group,
}: {
  paneOpen: boolean;
  onNext: () => void;
  onPrevious: () => void;
  /** On tiles, a row down or up; the table's rows are next and previous. */
  onRow?: (step: 1 | -1) => void;
  onSpace: () => false | undefined;
  onNewTab: () => false | undefined;
  onPick?: () => false | undefined;
  onPickAll?: () => void;
  onToggleView: () => void;
  onArrange: () => void;
  onEdit?: () => void;
  onFavourite: () => false | undefined;
  group: KeyGroup;
}) {
  // The list's keys work under its own pane, not under anything higher.
  const live = () => openLayers() <= (paneOpen ? 1 : 0);
  const walk = (step: () => void) => () => {
    if (!live()) return false;
    step();
  };
  useAppKey(
    "ArrowDown",
    walk(() => (onRow === undefined ? onNext() : onRow(1))),
  );
  useAppKey("ArrowRight", walk(onNext));
  useAppKey(
    "ArrowUp",
    walk(() => (onRow === undefined ? onPrevious() : onRow(-1))),
  );
  useAppKey("ArrowLeft", walk(onPrevious));
  useAppKey(" ", () => (live() ? onSpace() : false));
  useAppKey("x", () => (live() && onPick !== undefined ? onPick() : false));
  useAppKey("t", () => (live() ? onToggleView() : false));
  useAppKey("s", () => (live() ? onArrange() : false));
  useAppKey("e", () => (live() && onEdit !== undefined ? onEdit() : false));
  useAppKey("h", () => (live() ? onFavourite() : false));
  usePageKeys(group);

  const latest = useRef({ onNewTab, onPickAll, live });
  latest.current = { onNewTab, onPickAll, live };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.defaultPrevented || isTyping(event.target)) return;
      const now = latest.current;
      if (!now.live()) return;
      const key = event.key.toLowerCase();
      if (key === "a" && now.onPickAll !== undefined) {
        event.preventDefault();
        now.onPickAll();
      } else if (key === "enter" && now.onNewTab() !== false) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return null;
}

/** Esc while selecting clears the ticks (the newest Escape handler wins). */
export function PickEscape({ onEscape }: { onEscape: () => void }) {
  useAppKey("Escape", () => {
    if (openLayers() > 0) return false;
    feedback("tick");
    onEscape();
  });
  return null;
}
