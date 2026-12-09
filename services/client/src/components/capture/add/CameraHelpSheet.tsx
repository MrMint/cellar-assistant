"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { CAMERA_HELP_STEPS } from "./camera-words";

/**
 * `blocked-help` (Capture-Camera R8, L2-05): "How to turn it on" opens these
 * three steps, because a web app cannot open the phone's Settings. `Done`
 * closes it. Exported so every surface that meets a refused camera
 * (Cellars-Bottles `photo-denied-help`, RSH-12) shows the same steps.
 */
export function CameraHelpSheet({
  open,
  onOpenChange,
  steps = CAMERA_HELP_STEPS,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The surface's own board's steps (F-202: Add photo's are Bottles'). */
  steps?: readonly string[];
}) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Turn on the camera"
      footer={
        <Button
          className="w-full"
          onClick={() => {
            feedback("primary");
            onOpenChange(false);
          }}
        >
          Done
        </Button>
      }
    >
      <ol data-slot="camera-help-steps" className="flex flex-col gap-3 py-2">
        {steps.map((step, index) => (
          <li key={step} className="flex items-center gap-3">
            <span
              aria-hidden
              className="t-head tabular flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-ink"
            >
              {index + 1}
            </span>
            <span className="t-body text-ink">{step}</span>
          </li>
        ))}
      </ol>
    </BottomSheet>
  );
}
