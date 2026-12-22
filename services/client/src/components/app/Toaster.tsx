"use client";

import { type CSSProperties, useEffect, useState } from "react";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { SHEET_INSET_PROPERTY, SHEET_OPEN_ATTRIBUTE } from "./BottomSheet";
import { TOASTER_CLASS, watchBottomBars } from "./toastLayer";

/**
 * Where a toast sits (KIT § 2 "Toast with Undo" and the fix-round
 * amendments):
 *
 * - Phone: 16 from the sides, 12 above the tab bar (76 from the bottom with
 *   the kit's 64 bar), plus the home-indicator inset.
 * - Over an open sheet: 12 above the sheet's top edge — or 12 from the top
 *   of the screen when the sheet is taller than 70 % of it. BottomSheet
 *   publishes `--sheet-inset` on `<html>` (ux-c M5): px from the viewport
 *   bottom to the topmost sheet's top edge, unset with no sheet.
 * - Over a bottom bar (`ActionBar`, an edit bar; `data-bottom-bar`): 12
 *   above the bar's top edge, so its buttons stay tappable while the toast
 *   is up (LST-44, WALK-18). `watchBottomBars` publishes
 *   `--bottom-bar-inset` on `<html>`.
 * - Desktop (`md` up): centred over the content column (beside the 88 rail),
 *   460 wide, 24 from the bottom, or 12 above a bottom bar (L5, RA-20).
 * - Its action (Undo, Try again) is an acting verb, so it is outlined (O-4).
 *
 * One at a time (`visibleToasts={1}`). Mounted once, in
 * `AppClientProviders`; raise one with `notify()`. Its toasts stay tappable
 * over an open sheet (`toastLayer.ts`).
 */
const TABBAR = "var(--ca-tabbar-h) + env(safe-area-inset-bottom)";

/**
 * `tab bar + 12`, or `sheet top + 12` / `bottom bar top + 12` when a sheet or
 * a bottom bar rises above the tab bar, whichever is higher.
 */
export const TOAST_OFFSET = `calc(${TABBAR} + 12px + max(0px, var(--sheet-inset, 0px) - (${TABBAR}), var(--bottom-bar-inset, 0px) - (${TABBAR})))`;

/** Desktop: 24 from the bottom, or 12 above a bottom bar. */
export const DESKTOP_TOAST_OFFSET =
  "max(24px, calc(var(--bottom-bar-inset, 0px) + 12px))";

/**
 * The action's outline (O-4): 1 px in the toast's act ink, which holds 3:1
 * on the toast fill in both themes. The rest is ui/sonner's own action look,
 * restated because a `classNames.actionButton` replaces it whole.
 */
export const TOAST_ACTION_CLASS =
  "t-head !h-11 !min-w-11 !rounded-sm !border !border-toast-act !bg-transparent !px-3 !text-toast-act";

/**
 * The second line, in the toast's own ink (H-37): the toast is dark in both
 * themes, so the page's `ink-2` was dark grey on it in the light one.
 */
export const TOAST_DESCRIPTION_CLASS = "t-cap !text-toast-ink";

/**
 * Desktop: 460 wide, and shifted right by half the 88 rail (`w-22`), so it
 * centres on the content column as `ui/dialog` does (W-17). Inline, because
 * sonner's own unlayered `[data-sonner-toaster] { margin: 0 }` beats any
 * Tailwind utility (`md:ml-11` lost to it, and the toast centred on the
 * viewport).
 */
export const DESKTOP_TOASTER_STYLE = {
  "--width": "460px",
  marginLeft: "2.75rem",
} as CSSProperties;

/** A sheet taller than this share of the screen sends the toast to the top. */
export const TALL_SHEET = 0.7;

/** Whether an open sheet is tall enough that the toast goes to the top. */
export function tallSheetOpen(
  root: HTMLElement = document.documentElement,
  viewport: number = window.innerHeight,
): boolean {
  if (!root.hasAttribute(SHEET_OPEN_ATTRIBUTE)) return false;
  const inset = Number.parseFloat(
    root.style.getPropertyValue(SHEET_INSET_PROPERTY),
  );
  // A sheet that is open but not measured yet (its transition is running)
  // could be any height: the toast goes to the top rather than over its rows.
  if (!Number.isFinite(inset)) return true;
  return inset > viewport * TALL_SHEET;
}

function useTallSheet(): boolean {
  const [tall, setTall] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setTall(tallSheetOpen(root));
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["style", SHEET_OPEN_ATTRIBUTE],
    });
    window.addEventListener("resize", read);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", read);
    };
  }, []);
  return tall;
}

export function Toaster() {
  const desktop = useMediaQuery(breakpointUp("md"));
  const tall = useTallSheet();
  useEffect(watchBottomBars, []);

  const position = !desktop && tall ? "top-center" : "bottom-center";
  const offset = desktop
    ? { bottom: DESKTOP_TOAST_OFFSET, left: "16px", right: "16px" }
    : tall
      ? {
          top: "calc(12px + env(safe-area-inset-top))",
          left: "16px",
          right: "16px",
        }
      : { bottom: TOAST_OFFSET, left: "16px", right: "16px" };

  return (
    <SonnerToaster
      // ui/sonner's own classes, plus the one that lets a toast be tapped
      // while a modal holds `body` at `pointer-events: none`. From `md` the
      // toaster is shifted by half the rail, so it centres on the content.
      className={`toaster group ${TOASTER_CLASS}`}
      position={position}
      offset={offset}
      mobileOffset={offset}
      visibleToasts={1}
      gap={8}
      toastOptions={{
        classNames: {
          actionButton: TOAST_ACTION_CLASS,
          description: TOAST_DESCRIPTION_CLASS,
        },
      }}
      style={desktop ? DESKTOP_TOASTER_STYLE : undefined}
    />
  );
}
