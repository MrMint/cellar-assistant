"use client";

import { useMachine } from "@xstate/react";
import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { useClient } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { Keyboard } from "@/components/app/icons";
import { DockSlot } from "@/components/capture/add/DockSlot";
import { printedBarcode } from "@/components/capture/add/printed-barcode";
import { CaptureCamera } from "@/components/capture/CaptureCamera";
import { BarcodeCard } from "@/components/capture/which-one/BarcodeCard";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Barcode } from "@/constants";
import { now } from "@/lib/clock";
import { addressBarcode } from "./address-barcode";
import { MatchList } from "./MatchList";
import { pictureOnboardingMachine } from "./machines";

export type OnboardingResult = {
  barcode?: Barcode;
  frontLabelDataUrl?: string;
  /** C11: when the shutter fired; absent for a photo from the library. */
  photoTakenAt?: string;
  /** For a chosen existing item: its optional photo. A new one's is the front. */
  displayImageDataUrl?: string;
  existingItemId?: string;
  existingItemType?: ApiItemType;
  existingItemName?: string;
  /** Matches the person passed over in the chooser ("None of these"). */
  declinedItemIds?: readonly string[];
  /** Filed from the viewfinder's barcode card (ADD-45): the strip says so. */
  fromCard?: boolean;
};

export type OnboardingWizardProps = {
  onComplete: (result: OnboardingResult) => void;
  /** The type being added. */
  itemType?: ApiItemType;
  /** In a cellar a known item is "+1 bottle"; elsewhere "Use this". */
  inCellar?: boolean;
  /** Right under the camera: the capture surface's mode row (X06). */
  belowCamera?: ReactNode;
  /** Right of the shutter: the tray of bottles added this visit ("Done"). */
  tray?: ReactNode;
  /**
   * On the picture's bottom edge: the capture strip (Capture-Camera `.qbar`),
   * from the first photo on.
   */
  strip?: ReactNode;
  /** ADD-60: the read behind the shutter is not set up; the shutter works. */
  readingOff?: string;
  /**
   * H-78: `?barcode=`, a code Search didn't know, taken as if the camera had
   * just read it. Only while the address still says so: once a drink has
   * taken it, it leaves the address, and the next one doesn't inherit it.
   */
  barcodeInHand?: string;
};

/**
 * The capture step, snap-once (X05; N21's order barcode → front → optional
 * back, without the steps): **one live camera**. While you frame the front
 * label it reads any barcode in the picture; a code the catalogue knows asks
 * "Is it one of these?" in a sheet over the camera, and a code it does not
 * just rides along with the photo. The shutter photographs the front label
 * and the step ends — the read starts at the shutter, and the same photo is
 * the display photo (N21) and the photo-search query (D12). The back label is
 * the draft card's optional "Add back label". "Type it in instead" skips the
 * photo.
 */
export const OnboardingWizard = ({
  onComplete,
  itemType,
  inCellar = false,
  belowCamera,
  tray,
  strip,
  readingOff,
  barcodeInHand,
}: OnboardingWizardProps) => {
  const urqlClient = useClient();
  const takenAt = useRef<string | null>(null);
  // A picked file says nothing sure of when it was taken.
  const fromLibrary = useRef(false);

  const [state, send] = useMachine(
    pictureOnboardingMachine.provide({
      actions: {
        handleDone: ({
          context: {
            barcode,
            frontLabelDataUrl,
            displayImageDataUrl,
            chosen,
            declinedItemIds,
            card,
          },
        }) =>
          onComplete({
            barcode,
            frontLabelDataUrl,
            ...(takenAt.current === null
              ? {}
              : { photoTakenAt: takenAt.current }),
            displayImageDataUrl,
            existingItemId: chosen?.item.itemId,
            existingItemType: chosen?.type,
            existingItemName: chosen?.item.name,
            declinedItemIds,
            ...(card !== undefined && chosen === card
              ? { fromCard: true }
              : {}),
          }),
      },
    }),
    { input: { urqlClient, itemType } },
  );

  const { barcode, chosen, existingItems, card, replaced, unknown } =
    state.context;
  const framing = state.matches("framing") || state.matches("searching");
  const onBarcode = useCallback(
    (code: Barcode) => send({ type: "BARCODE", barcode: code }),
    [send],
  );

  useEffect(() => {
    if (barcodeInHand === undefined || addressBarcode() !== barcodeInHand)
      return;
    onBarcode({ text: barcodeInHand });
  }, [barcodeInHand, onBarcode]);

  return (
    <div
      data-slot="capture-step"
      className="flex flex-col gap-3"
      onChange={(event) => {
        fromLibrary.current =
          (event.target as HTMLInputElement).type === "file";
      }}
    >
      <CaptureCamera
        onCapture={(image) => {
          takenAt.current = fromLibrary.current
            ? null
            : new Date(now()).toISOString();
          fromLibrary.current = false;
          send({ type: "CAPTURED", image });
        }}
        // The reader runs only while framing; a known code stops it.
        onBarcode={framing ? onBarcode : undefined}
        barcode={barcode}
        shutterLabel={
          state.matches("photo") ? "Take a photo of it" : "Take photo"
        }
        overlay={
          state.matches("searching") ? (
            <p
              role="status"
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-glass px-3 t-cap font-semibold text-on-glass"
            >
              <Spinner aria-hidden className="size-3.5" />
              Looking it up
            </p>
          ) : unknown === true && state.matches("framing") ? (
            <p
              role="status"
              data-slot="barcode-unknown"
              className="max-w-80 rounded-lg bg-glass px-3 py-2 t-cap font-semibold text-on-glass"
            >
              Not in the catalog yet. Snap the label or type it in; the barcode
              is saved with it.
            </p>
          ) : undefined
        }
        modeRow={belowCamera}
        rightAction={tray}
        footer={
          card === undefined || !framing ? (
            strip
          ) : (
            <div className="flex flex-col gap-2">
              <BarcodeCard
                card={card}
                replaced={replaced}
                onAdd={() => send({ type: "ADD" })}
              />
              {strip}
            </div>
          )
        }
        readingOff={readingOff}
        // `first-ask`'s Not now: the typed draft, without the camera.
        onNotNow={() => send({ type: "MANUAL" })}
        dimShutter={state.matches("chooseExisting")}
        leftAction={
          state.matches("photo") ? undefined : (
            <DockSlot
              glyph={<Keyboard />}
              word="Type it"
              onClick={() => send({ type: "MANUAL" })}
            />
          )
        }
      />

      {state.matches("photo") && chosen !== undefined && (
        <div className="flex flex-col gap-2 px-4">
          <p className="t-cap text-ink-2">
            <span className="text-ink">{chosen.item.name}</span> · snap it for
            its photo, or skip.
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => send({ type: "BACK" })}>
              Back
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => send({ type: "SKIP" })}
            >
              Skip the photo
            </Button>
          </div>
        </div>
      )}

      <BottomSheet
        open={state.matches("chooseExisting")}
        onOpenChange={(open) => {
          if (!open && state.matches("chooseExisting")) send({ type: "SKIP" });
        }}
        title="Is it one of these?"
        description={
          barcode === undefined
            ? undefined
            : `Barcode ${printedBarcode(barcode)}`
        }
        footer={
          <Button variant="outline" onClick={() => send({ type: "SKIP" })}>
            None of these · snap the label
          </Button>
        }
      >
        {existingItems !== undefined && (
          <MatchList
            matches={existingItems}
            inCellar={inCellar}
            onChoose={(item) => send({ type: "CHOOSE_ITEM", item })}
          />
        )}
      </BottomSheet>
    </div>
  );
};
