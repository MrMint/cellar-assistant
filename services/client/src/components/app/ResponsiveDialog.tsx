"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  BottomSheet,
  type BottomSheetProps,
  openingFocus,
} from "./BottomSheet";
import { IconButton } from "./IconButton";
import { Close } from "./icons";
import { useOverlayLayer } from "./overlays/layers";
import { VAUL_SETTLE_MS } from "./sheet-physics";
import { keepOpenForToasts } from "./toastLayer";
import { useReturnFocus } from "./useReturnFocus";

export type ResponsiveDialogProps = Pick<
  BottomSheetProps,
  | "open"
  | "onOpenChange"
  | "title"
  | "hideTitle"
  | "description"
  | "dismissible"
  | "footer"
  | "className"
  | "children"
> & {
  /** Assistive tech hears an alert dialog (confirms). */
  role?: "dialog" | "alertdialog";
  /**
   * From `md` up the dialog never shrinks while it is open, so a body that
   * changes (Add's Label · Menu · Recipe) does not make it jump (F-42). It
   * still grows, and still stops at 85dvh.
   */
  holdHeight?: boolean;
};

/** The desktop dialog's one column: as wide as the box, never wider. */
export const DIALOG_COLUMN_CLASS = "grid-cols-[minmax(0,1fr)]";

// The opening focus is the sheet's too (F-254): one rule, kept beside it.
export { openingFocus };

/**
 * `holdHeight`: from the first measure on, the dialog's min-height follows
 * its tallest layout height (capped at 85dvh), so it grows and never shrinks.
 * It reads `offsetHeight`, the layout box, and never `getBoundingClientRect()`:
 * the open animation scales the dialog to 95%, so a rect read mid-open is the
 * shrunken box, and the hold came out short (F-167: Add still jumped 538 to
 * 511 on Label to Menu). Returns the observer's disconnect.
 */
export function holdTallest(node: HTMLElement): (() => void) | undefined {
  if (typeof ResizeObserver === "undefined") return undefined;
  let tallest = 0;
  const observer = new ResizeObserver(() => {
    // A node with no layout box yet reports 0, which holds nothing (F-178).
    const height = node.offsetHeight;
    if (height <= tallest) return;
    tallest = height;
    node.style.minHeight = `min(${height}px, 85dvh)`;
  });
  observer.observe(node);
  return () => observer.disconnect();
}

/** The visual viewport is this much shorter than the page under a keyboard. */
const KEYBOARD_PX = 60;

/**
 * Fits an open sheet to a phone that was turned. While a field in it has the
 * focus, vaul pins the sheet's height at the first turn and keeps it after the
 * phone is turned back; and a field the shorter sheet cut off stays cut off.
 */
function useTurnedSheet(open: boolean) {
  useEffect(() => {
    if (!open) return;
    let width = window.innerWidth;
    let frame = 0;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      cancelAnimationFrame(frame);
      // After vaul, which answers the visual viewport's own resize.
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        const sheet = field?.closest<HTMLElement>("[data-vaul-drawer]");
        if (!field || !sheet) return;
        const shown = window.visualViewport?.height ?? window.innerHeight;
        // Under a keyboard the height is vaul's: it lifts the sheet clear.
        if (window.innerHeight - shown < KEYBOARD_PX) sheet.style.height = "";
        field.scrollIntoView({ block: "nearest" });
      });
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
    };
  }, [open]);
}

/**
 * Whether an overlay takes its desktop shape: from `md` up as it opens, and
 * then until it has closed, whatever the width does. The sheet and the
 * dialog are two trees, so swapping them under an open form (a large phone
 * turned on its side) mounted it anew and lost what was typed (VQ-2 to VQ-8).
 *
 * The width is unknown until the first effects have run, so one already open
 * then (a cold load) still moves from the sheet to the dialog once.
 */
export function useHeldDesktop(open: boolean): boolean {
  const desktop = useMediaQuery(breakpointUp("md"));
  const [known, setKnown] = useState(false);
  useEffect(() => setKnown(true), []);
  const [held, setHeld] = useState<{ open: boolean; desktop: boolean } | null>(
    null,
  );
  // The sets below render again at once, before anything is on the page.
  if (known && open && held?.open !== true) setHeld({ open, desktop });
  if (!open && held?.open === true) setHeld({ ...held, open });
  // Held through the close too: a sheet unmounted mid-close skips its exit.
  const closing = held !== null && !open;
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setHeld(null), VAUL_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  const shape = held?.desktop ?? desktop;
  useTurnedSheet(open && !shape);
  return shape;
}

/**
 * One API for every modal (the 13 Joy `Modal` sites): a `BottomSheet` when it
 * opens below `md`, a centred `ui/dialog` when it opens from `md` up; it keeps
 * that shape until it closes (`useHeldDesktop`). Before hydration it renders
 * the sheet, which is what a phone — the first target — wants anyway.
 */
export function ResponsiveDialog({
  open,
  onOpenChange,
  title,
  hideTitle = false,
  description,
  dismissible = true,
  footer,
  className,
  children,
  role = "dialog",
  holdHeight = false,
}: ResponsiveDialogProps) {
  const desktop = useHeldDesktop(open);
  const returnFocus = useReturnFocus(open && desktop);
  // KIT § 4: back closes the dialog on top (Radix answers its own Escape).
  // Below md the BottomSheet registers itself.
  useOverlayLayer(open && desktop, () => {
    if (dismissible) onOpenChange(false);
  });

  const dialogNode = useRef<HTMLDivElement | null>(null);
  const dialogRef = useCallback(
    (node: HTMLDivElement | null) => {
      dialogNode.current = node;
      if (!holdHeight || node === null) return;
      return holdTallest(node);
    },
    [holdHeight],
  );

  if (!desktop) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        hideTitle={hideTitle}
        description={description}
        dismissible={dismissible}
        role={role}
        footer={footer}
        className={className}
      >
        {children}
      </BottomSheet>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || dismissible) onOpenChange(next);
      }}
    >
      <DialogContent
        ref={dialogRef}
        role={role}
        // Close is drawn in the head, after the title (the boards), not as
        // ui/dialog's 16 px X last in the DOM (F-41, F-42).
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          const dialog = dialogNode.current;
          if (dialog === null) return;
          e.preventDefault();
          openingFocus(dialog).focus({ preventScroll: true });
        }}
        onCloseAutoFocus={returnFocus}
        onEscapeKeyDown={(e) => {
          if (!dismissible) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (!dismissible) e.preventDefault();
        }}
        onInteractOutside={keepOpenForToasts}
        className={cn(
          // Capped and scrolling, as Joy's ModalDialog was: ui/dialog has no
          // height limit, so a long body ran off the viewport from md up.
          // KIT § 3 Desktop: centred on the content column (beside the 88
          // rail, `ui/dialog`), r16, sh-dlg; 460 wide, as the toasts are (L5).
          // `ui/dialog` is a grid with an implicit `auto` column, which grows
          // to its content's min-content width: a row that scrolls sideways
          // (New list's Kind chips) pushed the whole form, Create list with
          // it, past the 460 box (FI-1). One column that never outgrows the
          // box, and a body that may shrink in it.
          DIALOG_COLUMN_CLASS,
          "max-h-[85dvh] gap-4 p-6 sm:max-w-[460px]",
          // DESK-9: with a footer only the body scrolls, so the button that
          // commits a long list is always in view. A hidden title is out of
          // the flow, and its head takes no row.
          footer === undefined
            ? "overflow-y-auto"
            : cn(
                "overflow-hidden",
                hideTitle
                  ? "grid-rows-[minmax(0,1fr)_auto]"
                  : "grid-rows-[auto_minmax(0,1fr)_auto]",
              ),
          className,
        )}
      >
        {/* The boards' head (Add-desktop `.dh`, Lists-desktop `.dlgh`): the
            title 24/28 light, then a 44 Close (F-40, F-41). */}
        <div className={cn("flex items-start gap-2", hideTitle && "contents")}>
          <DialogHeader
            className={cn("min-w-0 flex-1", hideTitle && "sr-only")}
          >
            <DialogTitle className="t-title font-light tracking-[-0.015em] wrap-break-word text-ink">
              {title}
            </DialogTitle>
            {description !== undefined ? (
              <DialogDescription className="t-body text-ink-2">
                {description}
              </DialogDescription>
            ) : (
              <DialogDescription className="sr-only" />
            )}
          </DialogHeader>
          {dismissible && (
            <DialogClose asChild>
              <IconButton
                variant="outline"
                aria-label="Close"
                className={cn(
                  "shrink-0 text-ink-2",
                  hideTitle ? "absolute top-3 right-3" : "-mt-2 -mr-3",
                )}
              >
                <Close aria-hidden />
              </IconButton>
            </DialogClose>
          )}
        </div>
        <div
          data-slot="dialog-body"
          className={cn(
            "min-h-0 min-w-0",
            // Out to the dialog's edges, so the scroller never cuts a focus
            // ring or a row that reaches into the gutter.
            footer !== undefined && "-mx-6 -my-1 overflow-y-auto px-6 py-1",
          )}
        >
          {children}
        </div>
        {footer !== undefined && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
