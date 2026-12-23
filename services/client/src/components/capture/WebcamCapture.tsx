"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { CaptureScope } from "./CaptureChrome";

/** The webcam's ask: a label is close and level, so the camera's own best. */
export const WEBCAM_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
};

/** JPEG at the quality the library path uses (`lib/camera/library-image`). */
const SHOT_QUALITY = 0.92;

type Status = "starting" | "live" | "blocked";

/**
 * A83 · Add-desktop `add-webcam`: the laptop's webcam inside the Add dialog,
 * kept dark (the capture scope), with "Drop photos instead" and the shutter.
 * One shot becomes a JPEG data URL, the same thing a chosen photo becomes,
 * and goes into the same label read. The stream stops when it unmounts.
 *
 * Not drawn on the board, so drawn plainly: a webcam that is blocked or
 * missing says so, and "Drop photos instead" is still the way back.
 */
export function WebcamCapture({
  onShot,
  onCancel,
}: {
  onShot: (photo: string) => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<Status>("starting");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    const media = globalThis.navigator?.mediaDevices;
    if (media?.getUserMedia === undefined) {
      setStatus("blocked");
      return;
    }
    media
      .getUserMedia(WEBCAM_CONSTRAINTS)
      .then((s) => {
        if (gone) {
          for (const track of s.getTracks()) track.stop();
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (video !== null) {
          video.srcObject = s;
          void video.play().catch(() => {});
        }
        setStatus("live");
      })
      .catch(() => {
        if (!gone) setStatus("blocked");
      });
    return () => {
      gone = true;
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, []);

  const shoot = () => {
    const video = videoRef.current;
    if (video === null || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    feedback("primary");
    onShot(canvas.toDataURL("image/jpeg", SHOT_QUALITY));
  };

  return (
    <CaptureScope slot="webcam" className="flex flex-col gap-3 rounded-lg p-3">
      {/* biome-ignore lint/a11y/useSemanticElements: the board names this region "Webcam" (Add-desktop § Accessibility). */}
      <div
        role="region"
        aria-label="Webcam"
        className="relative aspect-video w-full overflow-hidden rounded-md bg-surface-1"
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className={cn(
            "size-full object-cover",
            status !== "live" && "invisible",
          )}
        />
        {status === "blocked" && (
          <p
            role="status"
            className="t-body absolute inset-0 flex items-center justify-center p-6 text-center text-ink-2"
          >
            The webcam isn’t available. Allow it in the browser, or drop photos
            instead.
          </p>
        )}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <Button
          variant="ghost"
          // R-495: as narrow as its words allow, clear of the shutter.
          className="gap-1 justify-self-start has-[>svg]:px-2 [&_svg]:size-4"
          onClick={onCancel}
        >
          <ChevronLeft aria-hidden />
          Drop photos instead
        </Button>
        <button
          type="button"
          aria-label="Take the photo"
          disabled={status !== "live"}
          onClick={shoot}
          className="relative flex size-16 items-center justify-center rounded-full ring-4 ring-ink ring-inset outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 disabled:opacity-40"
        >
          <span aria-hidden className="size-12 rounded-full bg-ink" />
          <HapticOverlay />
        </button>
        <span aria-hidden />
      </div>
    </CaptureScope>
  );
}
