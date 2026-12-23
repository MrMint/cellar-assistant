"use client";

import { useCallback, useState } from "react";
import { Warning } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import {
  checkFrame,
  type FramePixels,
  type FrameProblem,
  frameHint,
  QUALITY_SAMPLE_SIDE,
} from "@/lib/camera/frame-quality";
import { feedback } from "@/lib/feedback";

/** A shutter photo held back while its hint is up. */
export type HeldShot = { image: string; problem: FrameProblem };

/**
 * The quality look at the shutter (`lib/camera/frame-quality.ts`): a photo
 * that is blurred, dark or glaring is held with a hint instead of going
 * straight to the read; a fine one goes on as before. Never a block —
 * "Send anyway" sends the held photo.
 */
export function useShutterCheck({
  sampleFrame,
  onCapture,
}: {
  sampleFrame: (maxSide: number) => FramePixels | null;
  onCapture: (image: string) => void;
}) {
  const [held, setHeld] = useState<HeldShot | null>(null);

  /** The shutter's photo: on to `onCapture`, or held with a hint. */
  const take = useCallback(
    (image: string) => {
      const pixels = sampleFrame(QUALITY_SAMPLE_SIDE);
      const problem = pixels === null ? null : checkFrame(pixels).problem;
      if (problem === null) {
        setHeld(null);
        onCapture(image);
        return;
      }
      setHeld({ image, problem });
    },
    [sampleFrame, onCapture],
  );

  const retake = useCallback(() => setHeld(null), []);
  const sendAnyway = useCallback(() => {
    if (held === null) return;
    setHeld(null);
    onCapture(held.image);
  }, [held, onCapture]);

  return { held, take, retake, sendAnyway };
}

/**
 * Over the viewfinder while a shot is held: the photo itself, still, and a
 * glass card naming what is wrong, with Retake and Send anyway.
 */
export function ShutterCheckCard({
  held,
  torch,
  subject,
  onRetake,
  onSendAnyway,
}: {
  held: HeldShot;
  /** The camera has a light: a dark shot says "try the light". */
  torch: boolean;
  subject: "bottle" | "page";
  onRetake: () => void;
  onSendAnyway: () => void;
}) {
  return (
    <div data-slot="shutter-check" className="absolute inset-0 z-10">
      {/* biome-ignore lint/performance/noImgElement: a data URL from the camera; there is nothing for next/image to optimise. */}
      <img
        src={held.image}
        alt=""
        aria-hidden
        className="absolute inset-0 size-full object-cover"
      />
      <div
        role="alert"
        className="absolute inset-x-[12px] bottom-[12px] flex flex-col gap-[12px] rounded-lg bg-glass p-[12px] text-on-glass"
      >
        <p className="flex items-center gap-2 t-head">
          <Warning aria-hidden className="size-5 shrink-0" />
          {frameHint(held.problem, { torch, subject })}
        </p>
        <div className="grid grid-cols-2 gap-[8px]">
          <Button
            variant="outline"
            className="h-[44px] px-[8px]"
            onClick={() => {
              feedback("press");
              onSendAnyway();
            }}
          >
            Send anyway
          </Button>
          <Button
            className="h-[44px] px-[8px]"
            onClick={() => {
              feedback("press");
              onRetake();
            }}
          >
            Retake
          </Button>
        </div>
      </div>
    </div>
  );
}
