"use client";

import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";

/**
 * The item page's own keys (Cellars-desktop `item`, the board's `keys`):
 * what the keys dialog lists "On this page", and C, P, B, H, R, each the
 * click of the control the board draws for it. L, A, E and "." are the
 * More menu's (`ItemMenu`), Escape the shell's Back.
 */
export const ITEM_PAGE_KEYS: KeyGroup = {
  title: "On this page",
  rows: [
    { keys: "C", does: "Check in" },
    { keys: "P", does: "Pour, or open one" },
    { keys: "B", does: "This bottle" },
    { keys: "H", does: "Favourite" },
    { keys: "R", does: "Rate it" },
    { keys: "L", does: "Add to a list" },
    { keys: "A", does: "Add another" },
    { keys: ".", does: "More" },
  ],
};

/**
 * Each key's control: the first one on the page, which is the bottle
 * block's lead (Check in, the lead row's Pour… or Open one, the lead row
 * itself), the heart, and your stars.
 */
export const ITEM_KEY_TARGETS: Record<string, string> = {
  c: '[data-item-key="c"]',
  p: '[data-item-key="p"]',
  b: '[data-slot="your-bottle"] > button:first-child',
  h: '[data-slot="item-heart"] button',
  r: "#your-review button",
};

/** Clicks the key's control; false (the key goes on) when there is none. */
export const pressItemKey = (root: ParentNode, key: string): boolean => {
  const selector = ITEM_KEY_TARGETS[key];
  if (selector === undefined) return false;
  const target = root.querySelector<HTMLElement>(selector);
  if (target === null || target.hasAttribute("disabled")) return false;
  target.click();
  return true;
};

/** Mounted by the page (never the 440 pane), from `md`. */
export function ItemPageKeys() {
  const desktop = useMediaQuery(breakpointUp("md"));
  usePageKeys(desktop ? ITEM_PAGE_KEYS : null);
  const press = (key: string) => () =>
    desktop ? pressItemKey(document, key) : false;
  useAppKey("c", press("c"));
  useAppKey("p", press("p"));
  useAppKey("b", press("b"));
  useAppKey("h", press("h"));
  useAppKey("r", press("r"));
  return null;
}
