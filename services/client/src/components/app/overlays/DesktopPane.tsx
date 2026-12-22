"use client";

import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { distance, tween } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { IconButton } from "../IconButton";
import { ChevronLeft, ChevronRight, Close, Expand } from "../icons";
import { GlassDisc } from "./GlassDisc";
import { useOverlayLayer } from "./layers";

export type DesktopPaneProps = {
  open: boolean;
  onClose: () => void;
  /** Its name, for the region's label. */
  title: string;
  /**
   * The 320 photo the discs sit on. Leave it out for the slim head (FR-8):
   * no photo and no glass discs, the title and 44 outlined controls in one
   * 68 row (Lists-desktop `.paneh`). `null` still draws the photo head.
   */
  photo?: ReactNode;
  /**
   * Where a stepping pane is in its list, "1 of 27" (F-256, Cellars-desktop
   * `shelf-pane`): the slim head's words in place of the title, a glass
   * count beside Next over a photo. Optional; absent, no count.
   */
  position?: string;
  onPrevious?: () => void;
  onNext?: () => void;
  /** Expand to the full page. */
  onExpand?: () => void;
  /**
   * Words beside the expand glyph ("Open page", F-274), as the map and list
   * panes draw it: a glass pill over a photo, an outlined button in the slim
   * head. Absent, the glyph alone.
   */
  expandLabel?: string;
  /**
   * The ⋯ control: a `GlassDisc` over a photo; in the slim head, a 44
   * outlined `IconButton`.
   */
  more?: ReactNode;
  /**
   * The bar head (F-146, the search board's quick look): with a `photo`,
   * a bar above it holding a ghost link with these words ("Item page ›",
   * which runs `onExpand`) and an outlined ×; the photo below carries no
   * discs. Previous and next stay on J and K.
   */
  pageLink?: string;
  className?: string;
  children: ReactNode;
};

/**
 * The desktop pane (KIT § 3; kit-desktop): 440 wide beside the grid,
 * replacing the quick look from `md` up. A 320 photo with glass discs (close,
 * previous, next (left, right) on the left; expand, more on the right), then the owner's body.
 * With no `photo`, the slim head instead (FR-8): the title, then previous and
 * next (when the owner steps), expand, more and close.
 * Esc or back closes it when it is on top, and focus goes back to the tile
 * it opened from. The owner places it in its row (C1, P1).
 */
export function DesktopPane({
  open,
  onClose,
  title,
  photo,
  position,
  onPrevious,
  onNext,
  onExpand,
  expandLabel,
  more,
  pageLink,
  className,
  children,
}: DesktopPaneProps) {
  const reducedMotion = useReducedMotion() ?? false;
  useOverlayLayer(open, onClose, { escape: true });

  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);
  useEffect(() => {
    if (open) return;
    const element = opener.current;
    opener.current = null;
    if (element?.isConnected) element.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;

  return (
    <motion.aside
      data-slot="desktop-pane"
      aria-label={title}
      initial={
        reducedMotion ? { opacity: 0 } : { opacity: 0, x: distance.list * 3 }
      }
      animate={{ opacity: 1, x: 0 }}
      transition={tween("short", "enter")}
      className={cn(
        "flex h-full w-110 shrink-0 flex-col overflow-y-auto border-l border-hair bg-surface-1 text-ink",
        className,
      )}
    >
      {photo === undefined ? (
        <div
          data-slot="pane-head"
          className="flex h-17 shrink-0 items-center gap-1 border-b border-hair pr-3.5 pl-6"
        >
          {position !== undefined ? (
            <span
              data-slot="pane-position"
              className="t-cap tabular min-w-0 flex-1 truncate text-ink-2"
            >
              {position}
            </span>
          ) : (
            <span className="t-head min-w-0 flex-1 truncate text-ink-2">
              {title}
            </span>
          )}
          {(onPrevious !== undefined || onNext !== undefined) && (
            <>
              <IconButton
                variant="outline"
                aria-label="Previous"
                className="text-ink-2"
                disabled={onPrevious === undefined}
                onClick={onPrevious}
              >
                <ChevronLeft aria-hidden />
              </IconButton>
              <IconButton
                variant="outline"
                aria-label="Next"
                className="text-ink-2"
                disabled={onNext === undefined}
                onClick={onNext}
              >
                <ChevronRight aria-hidden />
              </IconButton>
            </>
          )}
          {onExpand !== undefined &&
            (expandLabel !== undefined ? (
              <Button
                variant="outline"
                aria-label="Open page"
                onClick={onExpand}
              >
                <Expand aria-hidden />
                {expandLabel}
              </Button>
            ) : (
              <IconButton
                variant="outline"
                aria-label="Open page"
                className="text-ink-2"
                onClick={onExpand}
              >
                <Expand aria-hidden />
              </IconButton>
            ))}
          {more}
          <IconButton
            variant="outline"
            aria-label="Close"
            className="text-ink-2"
            onClick={onClose}
          >
            <Close aria-hidden />
          </IconButton>
        </div>
      ) : pageLink !== undefined ? (
        <>
          <div
            data-slot="pane-bar"
            className="flex h-14 shrink-0 items-center gap-2 border-b border-hair pr-3.5 pl-3"
          >
            {onExpand !== undefined && (
              <Button variant="ghost" onClick={onExpand}>
                {pageLink}
                <ChevronRight aria-hidden />
              </Button>
            )}
            <span className="flex-1" />
            {more}
            <IconButton
              variant="outline"
              aria-label="Close"
              className="text-ink-2"
              onClick={onClose}
            >
              <Close aria-hidden />
            </IconButton>
          </div>
          <div className="relative h-80 shrink-0 overflow-hidden bg-raised">
            {photo}
          </div>
        </>
      ) : (
        <div className="relative h-80 shrink-0 overflow-hidden bg-raised">
          {photo}
          <div
            data-slot="pane-discs"
            className={cn(
              "absolute inset-x-3 top-3 flex items-center",
              // H-31: with a count and "Open page" the row is full; at the
              // wider gap a count such as "113 of 335" pushed ⋯ off the edge.
              position === undefined ? "gap-2" : "gap-1",
            )}
          >
            <GlassDisc aria-label="Close" onClick={onClose}>
              <Close aria-hidden />
            </GlassDisc>
            <GlassDisc
              aria-label="Previous"
              disabled={onPrevious === undefined}
              onClick={onPrevious}
            >
              <ChevronLeft aria-hidden />
            </GlassDisc>
            <GlassDisc
              aria-label="Next"
              disabled={onNext === undefined}
              onClick={onNext}
            >
              <ChevronRight aria-hidden />
            </GlassDisc>
            {position !== undefined && (
              <span
                data-slot="pane-position"
                className="t-cap tabular whitespace-nowrap rounded-disc bg-glass px-2 py-1.5 text-on-glass backdrop-blur-md"
              >
                {position}
              </span>
            )}
            <span className="flex-1" />
            {onExpand !== undefined && (
              <GlassDisc
                aria-label="Open page"
                onClick={onExpand}
                className={
                  expandLabel !== undefined
                    ? // `has-[>svg]` too: the disc's own `has-[>svg]:p-0` wins
                      // over a plain padding (DESK-25).
                      "t-cap h-11 w-auto gap-1.5 px-3.5 has-[>svg]:px-3.5"
                    : undefined
                }
              >
                <Expand aria-hidden />
                {expandLabel}
              </GlassDisc>
            )}
            {more}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-3 p-5">{children}</div>
    </motion.aside>
  );
}
