"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import { type ReactNode, useRef, useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import {
  Close,
  Lock,
  PhotoLibrary,
  Public,
  Warning,
} from "@/components/app/icons";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { useReturnFocus } from "@/components/app/useReturnFocus";
import {
  CaptureCamera,
  type LibraryWords,
} from "@/components/capture/CaptureCamera";
import {
  CaptureHeader,
  CaptureScope,
} from "@/components/capture/CaptureChrome";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { describeUploadBlockers } from "@/lib/api/files";
import { feedback } from "@/lib/feedback";
import { dataUrlToFile } from "@/lib/items/data-url";
import { type PhotoDraft, pickedPhoto } from "./photo-file";
import { photoSaveWords } from "./save-words";

/**
 * Who sees the photo (Cellars-Bottles camera pill): the display photo is the
 * item's public picture, "Photo of this bottle" a private one.
 */
export type PhotoAudience = "everyone" | "you";

/** The pill's words for each audience. */
export const AUDIENCE_WORDS: Record<PhotoAudience, string> = {
  everyone: "Everyone sees it",
  you: "Only you see it",
};

/**
 * H5-114 / RSH-12 (Cellars-Bottles `photo-denied`): with the camera off,
 * Add photo leads with the library in the permission sheet's own words.
 */
export const ADD_PHOTO_LIBRARY_WORDS: LibraryWords = {
  word: "From photos",
  body: "Choose one from your photos.",
};

export type AddPhotoProps = {
  open: boolean;
  onClose: () => void;
  /** Saves the photo; a throw is the camera's "Couldn’t save it". */
  onCapture: (image: File) => Promise<void>;
  /** The camera's title: "Photo of this bottle" by default. */
  title?: string;
  /**
   * Who will see it, for the pill over the picture. "you" by default: a
   * caller that saves a public photo says so.
   */
  audience?: PhotoAudience;
};

/**
 * Add photo (Cellars-Bottles `photo`, `photo-denied`, `photo-failed`; FI2-1):
 * the full-screen camera, not a sheet. It is the capture camera's own parts
 * (`CaptureScope`, `CaptureHeader`, `CaptureCamera`) under a title bar of
 * close, title and the library, so the stream, the light, the first ask and
 * the camera-off frame with "How to turn it on" are the ones /add has.
 * Mounted only while open: a closed camera holds no stream.
 */
export const AddPhotoModal = ({
  open,
  onClose,
  onCapture,
  title = "Photo of this bottle",
  audience = "you",
}: AddPhotoProps) => {
  // Back closes it; Radix answers its own Escape.
  useOverlayLayer(open, onClose);
  const returnFocus = useReturnFocus(open);
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-slot="add-photo"
          aria-describedby={undefined}
          onCloseAutoFocus={returnFocus}
          className="fixed inset-0 z-50 overflow-y-auto bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none"
        >
          {open && (
            <AddPhotoCamera
              title={
                <DialogPrimitive.Title asChild>
                  <span className="truncate">{title}</span>
                </DialogPrimitive.Title>
              }
              audience={audience}
              onClose={onClose}
              onCapture={onCapture}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

/** Where the save stands: nothing yet, saving, or refused with its words. */
type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "failed"; title: string; message: string };

/**
 * The camera itself, apart from the dialog around it, so a static render
 * reaches it. A shot or a picked photo is shown before it is saved
 * (CAPTURE-23): Use photo saves it, Retake goes back to the camera. One
 * library control, in the title bar (ITM-22: no second "Choose a photo"
 * under the picture); a refused save says "Couldn’t save it" with Try again,
 * which sends the same photo again.
 */
export const AddPhotoCamera = ({
  title,
  audience,
  onClose,
  onCapture,
}: {
  title: ReactNode;
  audience: PhotoAudience;
  onClose: () => void;
  onCapture: (image: File) => Promise<void>;
}) => {
  const input = useRef<HTMLInputElement | null>(null);
  const [photo, setPhoto] = useState<PhotoDraft | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const blockers = describeUploadBlockers();
  const blocked = blockers.length > 0;
  const busy = save.kind === "saving";

  const refuse = (title: string, message: string) => {
    feedback("refuse");
    setSave({ kind: "failed", title, message });
  };

  const upload = async (file: File) => {
    if (busy || blocked) return;
    setSave({ kind: "saving" });
    try {
      await onCapture(file);
      setSave({ kind: "idle" });
    } catch (cause) {
      refuse("Couldn’t save it", photoSaveWords(cause));
    }
  };

  const show = (next: PhotoDraft) => {
    setSave({ kind: "idle" });
    setPhoto(next);
  };

  const onShot = (dataUrl: string) => {
    const file = dataUrlToFile(dataUrl, `photo-${Date.now()}.jpg`);
    if (file === null) {
      refuse("No picture", "The camera returned no picture. Try again.");
      return;
    }
    show({ file, url: dataUrl });
  };

  const onPick = async (file: File) => {
    const picked = await pickedPhoto(file);
    if (typeof picked === "string") {
      setPhoto(null);
      refuse("Couldn’t use it", picked);
      return;
    }
    show(picked);
  };

  const AudienceGlyph = audience === "everyone" ? Public : Lock;
  const stage = blocked ? (
    <div
      data-slot="photo-stage"
      className="flex flex-col gap-1 rounded-lg bg-card p-3"
    >
      {blockers.map((blocker) => (
        <p key={blocker} className="t-cap flex items-start gap-1.5 text-ink-2">
          <Warning aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {blocker}
        </p>
      ))}
    </div>
  ) : save.kind === "saving" ? (
    <div
      data-slot="photo-stage"
      role="status"
      className="flex items-center gap-2 rounded-lg bg-card p-3"
    >
      <Spinner aria-hidden className="size-4 text-ink-2" />
      <span className="t-cap text-ink">Saving</span>
    </div>
  ) : save.kind === "failed" ? (
    <div
      data-slot="photo-stage"
      role="alert"
      className="flex items-center gap-3 rounded-lg bg-card p-3"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-cap flex items-center gap-1.5 text-danger">
          <Warning aria-hidden className="size-3.5 shrink-0" />
          {save.title}
        </span>
        <span className="t-cap text-ink-2">{save.message}</span>
      </div>
      {photo !== null && (
        <Button variant="outline" onClick={() => void upload(photo.file)}>
          Try again
        </Button>
      )}
    </div>
  ) : undefined;

  const pill = (
    <p
      data-slot="photo-audience"
      className="inline-flex h-7 items-center gap-1.5 self-center rounded-full bg-glass px-3 t-cap font-semibold text-on-glass"
    >
      <AudienceGlyph aria-hidden className="size-4" />
      {AUDIENCE_WORDS[audience]}
    </p>
  );

  return (
    <CaptureScope slot="add-photo-camera" className="flex min-h-full flex-col">
      <CaptureHeader
        leading={
          <IconButton
            aria-label="Close the camera"
            variant="ghost"
            className="-ml-2 shrink-0"
            onClick={onClose}
          >
            <Close />
          </IconButton>
        }
        title={title}
        trailing={
          <IconButton
            aria-label="Choose from your photos"
            variant="ghost"
            className="-mr-2 shrink-0"
            aria-disabled={busy || blocked || undefined}
            onClick={() => {
              if (!busy && !blocked) input.current?.click();
            }}
          >
            <PhotoLibrary />
          </IconButton>
        }
      />
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) void onPick(file);
        }}
      />
      {/* A refused pick is said above the picture: under it, the card would
          cover the camera's own "Hold steady" choices on the next shot. */}
      {photo === null && !blocked && stage !== undefined && (
        <div className="mx-auto w-full max-w-[600px] px-3 pb-3">{stage}</div>
      )}
      {photo === null ? (
        <CaptureCamera
          onCapture={onShot}
          library={false}
          libraryWords={ADD_PHOTO_LIBRARY_WORDS}
          shutterLabel="Take the photo"
          dimShutter={busy || blocked}
          overlay={pill}
          footer={blocked ? stage : undefined}
          className="mx-auto w-full max-w-[600px]"
        />
      ) : (
        <div
          data-slot="photo-preview"
          className="mx-auto flex w-full max-w-[600px] flex-col"
        >
          <div className="relative aspect-[3/4] max-h-[64dvh] w-full overflow-hidden bg-raised md:rounded-lg">
            {/* biome-ignore lint/performance/noImgElement: a photo still on
                the phone, not one next/image can fetch. */}
            <img
              src={photo.url}
              alt="The one you’re adding"
              className="absolute inset-0 size-full object-contain"
            />
            <div className="absolute inset-x-0 top-3 flex justify-center">
              {pill}
            </div>
          </div>
          <div className="flex flex-col gap-3 p-4">
            {stage}
            <div className="flex gap-3">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  feedback("press");
                  setSave({ kind: "idle" });
                  setPhoto(null);
                }}
              >
                Retake
              </Button>
              <Button
                className="min-w-0 flex-1"
                disabled={busy || blocked}
                onClick={() => {
                  feedback("primary");
                  void upload(photo.file);
                }}
              >
                Use photo
              </Button>
            </div>
          </div>
        </div>
      )}
    </CaptureScope>
  );
};
