"use client";

import { useState } from "react";
import { PHOTO_HELP_STEPS } from "@/components/capture/add/camera-words";
import { Button } from "@/components/ui/button";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  type AppIcon,
  Camera,
  CameraOff,
  LocationOff,
  MyLocation,
} from "../icons";
import { ResponsiveDialog } from "../ResponsiveDialog";
import { PRESS_CLASS, pressFeedback } from "./press";

export type PermissionKind = "camera" | "location";
/** `ask`: our words before the phone asks. `off`: the person said no. */
export type PermissionState = "ask" | "off";

type Words = {
  title: string;
  body: string;
  /** The primary (ask) or the way around it (off). */
  action: string;
  /** The quiet text button: "Not now", "How to turn it on", "Open Settings". */
  quiet: string;
  icon: AppIcon;
  /** The action's look; by default solid to ask, outlined when off. */
  look?: "solid" | "outline";
};

/**
 * The kit's words (kit-16, kit-17): ask in our words first, then the phone
 * asks; off is never a dead end — it offers the way around and the setting.
 */
export const PERMISSION_WORDS: Record<
  PermissionKind,
  Record<PermissionState, Words>
> = {
  camera: {
    ask: {
      title: "Scan with your camera",
      body: "For labels, menus and barcodes.",
      action: "Allow camera",
      quiet: "Not now",
      icon: Camera,
    },
    // RSH-12 (Cellars-Bottles photo-denied): the photo library leads, and
    // the quiet button opens the steps, since a web app can't open Settings.
    off: {
      title: "Camera is off",
      body: "Choose one from your photos.",
      action: "From photos",
      quiet: "How to turn it on",
      icon: CameraOff,
      look: "solid",
    },
  },
  location: {
    ask: {
      title: "Show what’s near you",
      body: "For distances and the map.",
      action: "Allow location",
      quiet: "Not now",
      icon: MyLocation,
    },
    off: {
      title: "Location is off",
      body: "Turn it on in Settings for distances.",
      action: "Pick a place instead",
      quiet: "Open Settings",
      icon: LocationOff,
    },
  },
};

/**
 * How to turn the camera back on (Cellars-Bottles photo-denied-help, L2-05):
 * steps, not a link, because a web app cannot open the phone's Settings.
 * H5-191: the request is Cellars-Bottles' photo-denied, so its steps are that
 * board's, `PHOTO_HELP_STEPS` (`capture/add/camera-words.ts`), the same list
 * Add photo's denied camera shows (F-202), not a copy of its own.
 */
export const CAMERA_HELP_TITLE = "Turn on the camera";

/** The three steps and `Done`, drawn where the camera-off request was. */
export function CameraHelpSteps({
  onDone,
  className,
  steps = PHOTO_HELP_STEPS,
}: {
  onDone: () => void;
  className?: string;
  steps?: readonly string[];
}) {
  return (
    <div
      data-slot="camera-help"
      className={cn("flex flex-col gap-4 pb-2", className)}
    >
      <p className="t-title text-ink">{CAMERA_HELP_TITLE}</p>
      <ol data-slot="camera-help-steps" className="flex flex-col gap-3">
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
      <Button
        {...pressFeedback("primary")}
        onClick={onDone}
        className={cn(
          "t-head relative h-11 w-full bg-act text-on-act hover:bg-act/90",
          PRESS_CLASS,
        )}
      >
        Done
        <HapticOverlay />
      </Button>
    </div>
  );
}

export type PermissionRequestProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: PermissionKind;
  state: PermissionState;
  /** Ask: the person agreed (now let the phone ask). Off: the way around. */
  onAction: () => void;
  /**
   * Ask: "Not now". Off: "Open Settings" (how depends on the platform). The
   * camera's off request shows its steps when this is not given.
   */
  onQuiet?: () => void;
  /** Words to use instead of the kit's, for a surface with its own reason. */
  words?: Partial<Words>;
};

/** The body of the request, drawn alone for the kit gallery. */
export function PermissionRequestBody({
  kind,
  state,
  onAction,
  onQuiet,
  words,
  className,
}: Omit<PermissionRequestProps, "open" | "onOpenChange"> & {
  className?: string;
}) {
  const w = { ...PERMISSION_WORDS[kind][state], ...words };
  const Icon = w.icon;
  const solid = (w.look ?? (state === "ask" ? "solid" : "outline")) === "solid";
  return (
    <div
      data-slot="permission-request"
      data-kind={kind}
      data-state={state}
      className={cn(
        "flex flex-col items-center gap-3 pb-2 text-center",
        className,
      )}
    >
      <span className="flex size-16 items-center justify-center rounded-full bg-raised">
        <Icon aria-hidden className="size-7 text-glyph" />
      </span>
      <p className="t-title text-ink">{w.title}</p>
      <p className="t-body text-ink-2">{w.body}</p>
      <Button
        variant={solid ? "default" : "outline"}
        {...pressFeedback(solid ? "primary" : "press")}
        onClick={() => {
          feedback("tick");
          onAction();
        }}
        className={cn(
          "t-head relative mt-1 h-11 w-full",
          solid
            ? "bg-act text-on-act hover:bg-act/90"
            : "border-edge-2 bg-transparent text-ink hover:bg-raised dark:border-edge-2 dark:bg-transparent",
          PRESS_CLASS,
        )}
      >
        {w.action}
        <HapticOverlay />
      </Button>
      {onQuiet !== undefined && (
        <Button
          variant="ghost"
          {...pressFeedback()}
          aria-haspopup={
            kind === "camera" && state === "off" ? "dialog" : undefined
          }
          onClick={onQuiet}
          className={cn(
            "t-head h-11 min-w-11 text-act-ink hover:bg-transparent hover:text-act-ink",
            PRESS_CLASS,
          )}
        >
          {w.quiet}
        </Button>
      )}
    </div>
  );
}

/**
 * Asking for the camera or location (KIT "Asking for the camera or
 * location"): a sheet on a phone, a 440 dialog on desktop, with our reason
 * before the platform prompt, and a way around when it is off.
 */
export function PermissionRequest({
  open,
  onOpenChange,
  ...body
}: PermissionRequestProps) {
  const w = { ...PERMISSION_WORDS[body.kind][body.state], ...body.words };
  const [help, setHelp] = useState(false);
  // The camera's off request answers "How to turn it on" with its steps.
  const stepsOnQuiet =
    body.kind === "camera" &&
    body.state === "off" &&
    body.onQuiet === undefined;
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setHelp(false);
        onOpenChange(next);
      }}
      title={help ? CAMERA_HELP_TITLE : w.title}
      hideTitle
    >
      {help ? (
        <CameraHelpSteps
          onDone={() => {
            setHelp(false);
            onOpenChange(false);
          }}
        />
      ) : (
        <PermissionRequestBody
          {...body}
          onQuiet={stepsOnQuiet ? () => setHelp(true) : body.onQuiet}
        />
      )}
    </ResponsiveDialog>
  );
}
