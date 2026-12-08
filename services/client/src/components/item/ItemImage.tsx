"use client";

import Image from "next/image";
import { type ReactNode, useCallback, useState } from "react";
import { Camera } from "@/components/app/icons";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { AddPhotoModal } from "./AddPhoto";

export type ItemImageProps = {
  /** Presigned `ItemImage.file.url`. */
  url?: string | null;
  placeholder?: string | null;
  /**
   * What shows with no photo (or one that failed to load): the item's
   * `LabelPlate` (N28), filling the square tile.
   */
  fallback: ReactNode;
  /** Was a base64 data URL from `CameraCapture`; now the picked `File`. */
  onCaptureImage?: (image: File) => Promise<void>;
  /** The tile's shape (X09's hero is 4:3 on a phone); square by default. */
  className?: string;
  /**
   * Open the camera sheet on mount (`?photo=1`, H5-164): a list's "Add a
   * photo" link lands here asking for it. Only when editable.
   */
  startOpen?: boolean;
};

/**
 * `82450ad1:src/components/item/ItemImage.tsx`, restored.
 *
 * The presigned read goes through `next/image` — read
 * URLs are stable per window now (`next.config.mjs`, `imagesConfig`). One
 * addition: a URL that fails to load (aged out in a long-open tab) falls back
 * to the item's LabelPlate, which replaced the type's clip art (N28).
 *
 * Editable with a photo, the "Update photo" chip on it is the button; with
 * none, the whole tile is one "Add a photo" button (the Joy card was a
 * clickable `div` a keyboard could not reach).
 */
export const ItemImage = ({
  url,
  fallback,
  placeholder,
  onCaptureImage,
  className,
  startOpen = false,
}: ItemImageProps) => {
  const [open, setOpen] = useState(
    () => startOpen && onCaptureImage !== undefined,
  );
  const [failed, setFailed] = useState(false);

  const handleEdit = useCallback(
    async (image: File) => {
      if (onCaptureImage !== undefined) {
        await onCaptureImage(image);
        setOpen(false);
      }
    },
    [onCaptureImage],
  );

  const imageUrl = failed ? undefined : (url ?? undefined);
  const hasImage = imageUrl !== undefined;
  const canEdit = onCaptureImage !== undefined;

  const picture = (
    <>
      {imageUrl !== undefined && (
        <Image
          src={imageUrl}
          alt="A picture of a glass"
          height={500}
          width={500}
          placeholder={getNextPlaceholder(placeholder)}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      {!hasImage && <div className="absolute inset-0">{fallback}</div>}
    </>
  );
  const tile = cn(
    "relative block aspect-square w-full overflow-hidden rounded-lg bg-surface-1",
    className,
  );

  if (!canEdit) {
    return <div className={tile}>{picture}</div>;
  }

  // With a photo the tile is a picture and the chip is the control (CEL-78:
  // the board's "Update photo" on the hero), so a tap on the photo itself
  // does nothing unexpected. With none, or one that failed to load (W2-4),
  // the whole tile is the "Add photo" plate (CEL-67), drawn by `fallback`:
  // it must say "Add photo", or a tap on it is a surprise.
  return (
    <>
      {hasImage ? (
        <div className={tile}>
          {picture}
          <button
            type="button"
            onClick={() => setOpen(true)}
            data-slot="update-photo"
            className="t-cap absolute right-3 bottom-9 z-10 inline-flex h-8 items-center gap-1.5 rounded-md bg-glass px-2.5 text-on-glass outline-none backdrop-blur-md before:absolute before:-inset-1.5 before:content-[''] focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 md:bottom-3"
          >
            <Camera aria-hidden className="size-4" />
            Update photo
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-label="Add a photo"
          onClick={() => setOpen(true)}
          className={cn(
            tile,
            "cursor-pointer text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]",
          )}
        >
          {picture}
        </button>
      )}
      <AddPhotoModal
        open={open}
        onClose={() => setOpen(false)}
        onCapture={handleEdit}
        // The display photo is the item's public picture (Cellars-Bottles
        // camera, display mode): `attachItemImage(isPublic: true)`.
        title="Display photo"
        audience="everyone"
      />
    </>
  );
};
