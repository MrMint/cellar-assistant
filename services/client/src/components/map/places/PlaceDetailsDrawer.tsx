"use client";

/**
 * `82450ad1:src/components/map/places/PlaceDetailsDrawer.tsx`, restored.
 * `GET_PLACE_DETAILS` + `usePlaceEnrichment` → `usePlaceDetails`. A map
 * marker (`MapPlace`) carries no address or contact block, so the drawer's
 * place is the marker merged with the detail read, which is where the old
 * adaptive-cluster rows had them.
 */

import { AnimatePresence, motion } from "motion/react";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Spinner } from "@/components/ui/spinner";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { gesture, spring, tween } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { usePlaceDetails } from "../hooks/usePlaceDetails";
import type { ViewportInsets } from "../hooks/useViewportInsets";
import { MOBILE_NAV_HEIGHT, SIDEBAR_WIDTH } from "../utils/layout";
import type { DrawerState, Place } from "./PlaceDetailsContent";
import { PlaceDetailsContent } from "./PlaceDetailsContent";

// Pure function — no component state dependencies
function resolveNextState(
  dragDistance: number,
  velocity: number,
  current: DrawerState,
): DrawerState | "close" {
  if (velocity > 0.5) {
    if (dragDistance > 0) {
      return current === "full"
        ? "half"
        : current === "half"
          ? "collapsed"
          : "close";
    }
    return current === "collapsed"
      ? "half"
      : current === "half"
        ? "full"
        : "full";
  }

  if (dragDistance > 80) {
    return current === "full"
      ? "half"
      : current === "half"
        ? "collapsed"
        : "close";
  }
  if (dragDistance < -80) {
    return current === "collapsed"
      ? "half"
      : current === "half"
        ? "full"
        : "full";
  }
  return current;
}

export interface PlaceDetailsDrawerRef {
  collapse: () => void;
  setMiddle: () => void;
}

interface PlaceDetailsDrawerProps {
  place: Place | null;
  open: boolean;
  onClose: () => void;
  userId: string;
  /**
   * The map's distance from the viewport's left and bottom edges (the side
   * rail, the tab bar); measured by `MapLibreRenderer`. Until it is, the old
   * shell's 56 px rail and 50 px bar.
   */
  insets?: ViewportInsets | null;
}

export const PlaceDetailsDrawer = forwardRef<
  PlaceDetailsDrawerRef,
  PlaceDetailsDrawerProps
>(function PlaceDetailsDrawer({ place, open, onClose, userId, insets }, ref) {
  // One drag at a time, from the handle, on pointer events only: a touch
  // and the mouse events synthesised after it can no longer both drive it.
  const dragRef = useRef<{
    id: number;
    startY: number;
    lastY: number;
    lastT: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const isDesktop = useMediaQuery("(min-width: 769px)");
  const hasSidebar = useMediaQuery("(min-width: 600px)");
  const [drawerState, setDrawerState] = useState<DrawerState>("half");
  const drawerRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    collapse: () => setDrawerState("collapsed"),
    setMiddle: () => setDrawerState("half"),
  }));

  // Fetch detailed place data with menu items (and lazy Google enrichment)
  const {
    place: detailedPlace,
    userInteraction,
    menuItems,
    menuItemCount,
    hasMoreMenuItems,
    loadingMoreMenuItems,
    menuLoadMoreError,
    loadMoreMenuItems,
    enrichment,
    googlePhotos,
    isEnriching,
    detailsPending,
    fetching: loadingDetails,
    failure: error,
    refetch,
    setInteraction,
  } = usePlaceDetails(open ? place?.id : undefined);
  const hasMenuItems = menuItems.length > 0;

  // ── Drawer Height & Drag Logic ──────────────────────────────────────

  const bottomInset = insets?.bottom ?? MOBILE_NAV_HEIGHT;
  const leftInset = insets?.left ?? (hasSidebar ? SIDEBAR_WIDTH : 0);

  const getDrawerHeight = (state: DrawerState) => {
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const availableHeight = vh - (isDesktop ? 0 : bottomInset);
    switch (state) {
      case "collapsed":
        return availableHeight * 0.25;
      case "half":
        return availableHeight * 0.5;
      case "full":
        return availableHeight * 0.9;
      default:
        return availableHeight * 0.5;
    }
  };

  const getDragAdjustedHeight = (
    state: DrawerState,
    dragOffset: number = 0,
  ): number => {
    const baseHeight = getDrawerHeight(state);
    if (dragOffset < 0) {
      const expansionAmount = Math.abs(dragOffset);
      const maxHeight =
        typeof window !== "undefined" ? window.innerHeight * 0.9 : 720;
      return Math.min(baseHeight + expansionAmount, maxHeight);
    }
    return baseHeight;
  };

  useEffect(() => {
    if (open) {
      setDrawerState("half");
    }
  }, [open]);

  // ── Drag handle (pointer events, captured) ──────────────────────────

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current !== null || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      id: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastT: e.timeStamp,
      velocity: 0,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.id !== e.pointerId) return;
    const offset = e.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(offset) < gesture.slopPx) return;
      drag.moved = true;
      setIsDragging(true);
    }
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.velocity = (e.clientY - drag.lastY) / dt;
    drag.lastY = e.clientY;
    drag.lastT = e.timeStamp;
    setDragOffset(offset);
  };

  const endDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const drag = dragRef.current;
    if (drag === null || drag.id !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    setDragOffset(0);
    if (cancelled) return;
    if (!drag.moved) {
      // A tap on the handle steps the drawer: half ↔ full, collapsed → half.
      setDrawerState(drawerState === "half" ? "full" : "half");
      return;
    }
    const nextState = resolveNextState(
      e.clientY - drag.startY,
      Math.abs(drag.velocity),
      drawerState,
    );
    if (nextState === "close") onClose();
    else setDrawerState(nextState);
  };

  const getDragOffset = () => (isDragging ? dragOffset : 0);

  if (!place) return null;

  // Loading state (initial)
  if (loadingDetails && !detailedPlace) {
    return (
      <div className="flex justify-center p-8">
        <Spinner className="size-8 text-ink-2" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4">
        <p
          role="alert"
          className="t-body rounded-md border border-destructive/60 px-4 py-3 text-danger"
        >
          Failed to load place details: {error.message}
        </p>
      </div>
    );
  }

  // Shared content props
  const contentProps = {
    place: {
      ...place,
      street_address: detailedPlace?.street_address ?? place.street_address,
      locality: detailedPlace?.locality ?? place.locality,
      phone: detailedPlace?.phone ?? place.phone,
      website: detailedPlace?.website ?? place.website,
      price_level: detailedPlace?.price_level ?? place.price_level,
      rating: detailedPlace?.rating ?? place.rating,
      review_status: detailedPlace?.review_status ?? place.review_status,
    },
    userInteraction,
    menuItems,
    menuItemCount,
    hasMoreMenuItems,
    loadingMoreMenuItems,
    menuLoadMoreError,
    onLoadMoreMenuItems: loadMoreMenuItems,
    loadingDetails: loadingDetails && !detailedPlace,
    hasMenuItems,
    userId,
    onClose,
    refetch,
    setInteraction,
    enrichment,
    isEnriching,
    detailsPending,
    googlePhotos,
  } as const;

  // ── Desktop Layout ──────────────────────────────────────────────────

  if (isDesktop) {
    return (
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ x: -400, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -400, opacity: 0 }}
            transition={{ ...spring.sheet, opacity: tween("short") }}
            className="fixed top-0 z-[950] h-dvh w-[400px] cursor-default overflow-y-auto overscroll-contain border-rule border-r bg-background shadow-xl"
            style={{ left: leftInset }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseMove={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
          >
            <div className="pointer-events-auto flex h-full cursor-default flex-col overflow-hidden px-6 pt-20 pb-4">
              <PlaceDetailsContent
                // One place per instance: its optimistic Save / Visited (X24)
                // and its open modal must not carry over to the next pin.
                key={place.id}
                {...contentProps}
                variant="desktop"
                drawerState="full"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  // ── Mobile Layout ───────────────────────────────────────────────────

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ y: "100%", opacity: 0 }}
          // A downward drag moves the drawer with the finger, on transform.
          // The snap heights stay a `height` spring: a full-height drawer
          // translated down to "half" would push the bottom of its scroller
          // below the tab bar, out of reach (visual audit 9).
          animate={{
            y: Math.max(0, getDragOffset()),
            opacity: 1,
            height: getDragAdjustedHeight(drawerState, getDragOffset()),
          }}
          exit={{ y: "100%", opacity: 0 }}
          transition={{
            ...spring.sheet,
            opacity: tween("short"),
            height: spring.sheet,
          }}
          className="fixed inset-x-0 z-[1100] cursor-default overflow-hidden overscroll-contain rounded-t-lg bg-background shadow-[0_-8px_32px_black] shadow-black/15"
          style={{ bottom: bottomInset }}
          onMouseDown={(e) => e.stopPropagation()}
          onMouseMove={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div
            ref={drawerRef}
            data-drawer-content
            className="pointer-events-auto flex h-full cursor-default flex-col overflow-hidden p-0"
          >
            {/* Drag handle: a pointer-only grip, hidden from assistive tech
                (the drawer's own controls do the keyboard work). */}
            <div
              aria-hidden
              data-drag-handle
              className={cn(
                "group flex h-11 w-full shrink-0 touch-none select-none items-center justify-center",
                isDragging ? "cursor-grabbing" : "cursor-grab",
              )}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => endDrag(e, false)}
              onPointerCancel={(e) => endDrag(e, true)}
            >
              <div
                className={cn(
                  "h-[5px] w-12 rounded-[3px] transition-[background-color,transform] duration-(--ca-dur-medium) ease-standard group-hover:scale-x-110 group-hover:bg-ink-2",
                  isDragging ? "bg-ink-2" : "bg-ink-3",
                )}
              />
            </div>

            {/* Content */}
            <div
              className="flex flex-1 flex-col overflow-hidden"
              style={{
                opacity: isDragging
                  ? Math.max(0.5, 1 - getDragOffset() / 200)
                  : 1,
              }}
            >
              <PlaceDetailsContent
                key={place.id}
                {...contentProps}
                variant="mobile"
                drawerState={drawerState}
              />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
