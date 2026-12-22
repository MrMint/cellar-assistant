"use client";

import Image from "next/image";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { thumbHashToApproximateAspectRatio } from "thumbhash";
import { Camera } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { AddPhotoModal } from "./AddPhoto";
import { PhotoViewer } from "./parts/PhotoViewer";

/** A photo's width over height, as its stored ThumbHash has it; else null. */
const photoRatio = (placeholder: string | null | undefined): number | null => {
  if (!placeholder?.startsWith("th:")) return null;
  try {
    const ratio = thumbHashToApproximateAspectRatio(
      Uint8Array.from(atob(placeholder.slice(3)), (c) => c.charCodeAt(0)),
    );
    return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
  } catch {
    return null;
  }
};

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
  /**
   * The camera has closed, its history entry on the way off. Called again when
   * a photo is saved after the camera closed.
   */
  onCameraClosed?: () => void;
  /**
   * The item page's big photo (OWNER-2): the whole picture, never cropped; a
   * tap opens it full screen, and "Update photo" sits under it.
   */
  hero?: boolean;
  /**
   * The item's name: what the photo shows (VD-9). Left out where the name is
   * written beside it, and the picture is then decoration.
   */
  name?: string;
};

/**
 * `82450ad1:src/components/item/ItemImage.tsx`, restored.
 *
 * The presigned read goes through `next/image` — read
 * URLs are stable per window now (`next.config.mjs`, `imagesConfig`). One
 * addition: a URL that fails to load (aged out in a long-open tab) falls back
 * to the item's LabelPlate, which replaced the type's clip art (N28).
 *
 * Editable with a photo, "Update photo" under it is the button; with
 * none, the whole tile is one "Add photo" button (the Joy card was a
 * clickable `div` a keyboard could not reach).
 */
export const ItemImage = ({
  url,
  fallback,
  placeholder,
  name = "",
  onCaptureImage,
  className,
  startOpen = false,
  onCameraClosed,
  hero = false,
}: ItemImageProps) => {
  const [open, setOpen] = useState(
    () => startOpen && onCaptureImage !== undefined,
  );
  // The URL that failed, not a flag: the next photo gets its own try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);

  const wasOpen = useRef(open);

  const handleEdit = useCallback(
    async (image: File) => {
      if (onCaptureImage !== undefined) {
        await onCaptureImage(image);
        heirIn.current = plate.current?.closest("main") ?? null;
        // Closed while it was saving (R-26): the close went by with nothing
        // saved yet, so it is told again.
        if (!wasOpen.current) onCameraClosed?.();
        setOpen(false);
      }
    },
    [onCaptureImage, onCameraClosed],
  );

  // After the commit that closed it, so the camera's layer has let go first.
  useEffect(() => {
    if (wasOpen.current && !open) onCameraClosed?.();
    wasOpen.current = open;
  }, [open, onCameraClosed]);

  const imageUrl = url == null || url === failedUrl ? undefined : url;
  const hasImage = imageUrl !== undefined;
  const canEdit = onCaptureImage !== undefined;

  const ratio = hero && hasImage ? photoRatio(placeholder) : null;

  // VD-6: the first photo replaces the plate that had focus, here or in a
  // tile of its own, so focus goes on to Update photo.
  const plate = useRef<HTMLButtonElement>(null);
  const heirIn = useRef<HTMLElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs as the plate goes, by either way.
  useEffect(
    () => () => {
      const page = heirIn.current;
      heirIn.current = null;
      if (page === null || document.activeElement !== document.body) return;
      page
        .querySelector<HTMLElement>('[data-slot="update-photo"]')
        ?.focus({ preventScroll: true });
    },
    [hasImage],
  );

  const picture = (
    <>
      {imageUrl !== undefined && (
        <Image
          src={imageUrl}
          alt={name}
          height={500}
          width={500}
          placeholder={getNextPlaceholder(placeholder)}
          onError={() => setFailedUrl(imageUrl)}
          className={cn(
            "absolute inset-0 size-full",
            hero ? "object-contain" : "object-cover",
          )}
        />
      )}
      {!hasImage && <div className="absolute inset-0">{fallback}</div>}
    </>
  );
  const tile = cn(
    "relative block aspect-square w-full overflow-hidden rounded-lg bg-surface-1",
    className,
    // A phone's hero takes a wide photo's own height, so no empty bands sit
    // above and below it, up to the half screen a tall one has.
    ratio !== null &&
      "aspect-(--photo-ratio) h-auto max-h-[50svh] md:max-h-none",
  );
  const shape =
    ratio === null
      ? undefined
      : ({ "--photo-ratio": String(ratio) } as CSSProperties);

  const shown =
    hero && imageUrl !== undefined ? (
      <>
        <button
          type="button"
          aria-label="View the photo full screen"
          aria-haspopup="dialog"
          data-slot="view-photo"
          onClick={() => setViewing(true)}
          style={shape}
          className={cn(
            tile,
            "cursor-zoom-in outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
          )}
        >
          {picture}
        </button>
        <PhotoViewer
          url={imageUrl}
          label={name}
          open={viewing}
          onOpenChange={setViewing}
        />
      </>
    ) : (
      <div className={tile}>{picture}</div>
    );

  if (!canEdit) return shown;

  // With a photo "Update photo" is a button of its own. With none, or one that
  // failed to load (W2-4), the whole tile is the "Add photo" plate (CEL-67), drawn by `fallback`:
  // it must say "Add photo", or a tap on it is a surprise.
  return (
    <>
      {hasImage ? (
        <div className="flex flex-col gap-3">
          {shown}
          <Button
            variant="outline"
            onClick={() => setOpen(true)}
            data-slot="update-photo"
            className="mr-4 self-end md:mr-0"
          >
            <Camera aria-hidden />
            Update photo
          </Button>
        </div>
      ) : (
        <button
          ref={plate}
          type="button"
          aria-label="Add photo"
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
