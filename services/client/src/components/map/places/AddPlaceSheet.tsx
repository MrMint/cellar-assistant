"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import { Close } from "@/components/app/icons";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { openingFocus } from "@/components/app/ResponsiveDialog";
import { useReturnFocus } from "@/components/app/useReturnFocus";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { AddPlaceMapStrip, type StripPoint } from "./AddPlaceMapStrip";
import { CreatePlaceForm, type KeptPlace } from "./CreatePlaceForm";

interface AddPlaceSheetProps {
  /** The map's centre, where the pin stands (settled after each drag). */
  latitude: number;
  longitude: number;
  /** N22: the searched name "Add it here" carried in. */
  initialName: string;
  /** From md: a panel at the map's left edge; below md, over its foot. */
  desktop: boolean;
  onCancel: () => void;
  /** A created place, or the existing one the duplicate check offered. */
  onOpenPlace: (placeId: string) => void;
  /** The sheet's size along the map's axis it covers, for the map's padding. */
  onSize?: (px: number) => void;
}

/**
 * FS-1 / H-140 (Map board 24–26): Add a place as a sheet over the live map.
 * The person drags the map under the centre pin; the sheet holds the name,
 * the kind chips and "Add here" — B24B's `CreatePlaceForm`, with its
 * duplicate check and create path, hosted rather than on a page of its own.
 *
 * VQ-4: the sheet's pin is the live map's, so at a desktop width it has to
 * become the dialog, with what was typed carried over. The dialog has its own
 * map, so once it is the dialog it stays one until it closes.
 */
export function AddPlaceSheet({
  latitude,
  longitude,
  initialName,
  desktop: wide,
  onCancel,
  onOpenPlace,
  onSize,
}: AddPlaceSheetProps) {
  const [desktop, setDesktop] = useState(wide);
  if (wide && !desktop) setDesktop(true);
  const kept = useRef<KeptPlace | null>(null);
  const [element, setElement] = useState<HTMLElement | null>(null);
  // KIT § 4: Esc and Back close what is on top — this sheet, while it is up.
  // From md the dialog is Radix's, which owns Esc and the focus trap.
  useOverlayLayer(true, onCancel, { escape: !desktop });

  useEffect(() => {
    if (!element || !onSize) return;
    const report = () =>
      onSize(desktop ? element.offsetWidth + 12 : element.offsetHeight);
    report();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, onSize, desktop]);

  if (desktop) {
    return (
      <AddPlaceDialog
        latitude={latitude}
        longitude={longitude}
        initialName={initialName}
        onCancel={onCancel}
        onOpenPlace={onOpenPlace}
        kept={kept}
      />
    );
  }

  return (
    <section
      ref={setElement}
      data-slot="add-place-sheet"
      aria-labelledby="add-place-sheet-title"
      className={cn(
        "absolute z-[13] flex flex-col bg-surface-1",
        desktop
          ? "top-3 left-3 max-h-[calc(100%-24px)] w-[380px] rounded-lg border border-edge shadow-dock"
          : "inset-x-0 bottom-0 max-h-[62%] rounded-t-lg border-edge border-t shadow-dock",
      )}
    >
      {!desktop && (
        <div className="flex h-6 shrink-0 items-end justify-center">
          <span aria-hidden className="h-1 w-9 rounded-grabber bg-edge-2" />
        </div>
      )}
      <div className="flex shrink-0 flex-col gap-1 px-4 pt-3 pb-3">
        <div className="flex items-center gap-2">
          <h2
            id="add-place-sheet-title"
            // F-71 (FI1-26): the title is regular weight, as the board's.
            className="t-title m-0 min-w-0 flex-1 font-normal text-ink"
          >
            Add a place
          </h2>
          <IconButton
            aria-label="Cancel"
            onClick={() => {
              feedback("tick");
              onCancel();
            }}
          >
            <Close />
          </IconButton>
        </div>
        <p className="t-cap m-0 text-ink-2">Drag the map to set the spot</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
        <CreatePlaceForm
          latitude={latitude}
          longitude={longitude}
          initialName={initialName}
          sheet={{ onCancel, onOpenPlace, kept }}
        />
      </div>
    </section>
  );
}

/**
 * Map-desktop `add`, `add-found`, `add-busy` (DSB-40..43): from md, Add a
 * place is a 560 dialog over the map with its own map strip; the pin is the
 * strip's, so the big map behind stays as it was. The form is the phone's,
 * with its duplicate check ("Already on the map?") and its busy state.
 */
function AddPlaceDialog({
  latitude,
  longitude,
  initialName,
  onCancel,
  onOpenPlace,
  kept,
}: {
  latitude: number;
  longitude: number;
  initialName: string;
  onCancel: () => void;
  onOpenPlace: (placeId: string) => void;
  kept: RefObject<KeptPlace | null>;
}) {
  // Where the person dragged the pin; until then it is the big map's centre.
  const [dragged, setDragged] = useState<StripPoint | null>(null);
  const spot = dragged ?? { latitude, longitude };
  // F-251 (FR-24): a raw ui/dialog, so the shared return is wired here; Esc
  // or Cancel hands focus back to what opened it (Map options).
  const returnFocus = useReturnFocus(true);
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        data-slot="add-place-dialog"
        showCloseButton={false}
        onCloseAutoFocus={returnFocus}
        // F-248 (F-233's rule): focus opens on the body's first control,
        // the Name field, never on Close.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const dialog = event.currentTarget;
          if (dialog instanceof HTMLElement) {
            openingFocus(dialog).focus({ preventScroll: true });
          }
        }}
        className="flex max-h-[calc(100%-48px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-140"
      >
        <div className="flex shrink-0 items-center gap-2 px-5 pt-4 pb-3">
          <DialogTitle className="t-title m-0 min-w-0 flex-1 font-normal text-ink">
            Add a place
          </DialogTitle>
          <IconButton
            // F-248: Close, not a second "Cancel" beside the footer's.
            aria-label="Close"
            onClick={() => {
              feedback("tick");
              onCancel();
            }}
          >
            <Close />
          </IconButton>
        </div>
        <DialogDescription className="sr-only">
          Drag the map to move the pin, then name the place and pick its kind.
        </DialogDescription>
        <AddPlaceMapStrip start={spot} onMove={setDragged} />
        {/* F-248: the body scrolls; the form pins its foot to the bottom. */}
        <div
          data-slot="dialog-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4"
        >
          <CreatePlaceForm
            latitude={spot.latitude}
            longitude={spot.longitude}
            initialName={initialName}
            sheet={{ onCancel, onOpenPlace, kept }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
