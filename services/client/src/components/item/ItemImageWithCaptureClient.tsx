"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useCallback } from "react";
import { useClient, useMutation } from "urql";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { UploadRejectedError, uploadFile } from "@/lib/api/files";
import { readFragment } from "@/lib/api/graphql";
import { AttachItemImageMutation, ItemImageFragment } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { SetCellarItemDisplayImageMutation } from "./fragments";
import { ItemImage } from "./ItemImage";

interface ItemImageWithCaptureClientProps {
  url?: string | null;
  placeholder?: string | null;
  /**
   * What shows with no photo, or one that failed to load. `null` (or none):
   * the board's no-photo plate, the type's glyph over "Add photo" (W2-4).
   */
  fallback?: ReactNode;
  itemId: string;
  itemType: ApiItemType;
  /**
   * Your bottle the photo also becomes the display photo of. Null (the
   * `none` page: you hold none of it, F-106): the photo is the item's
   * public picture alone.
   */
  cellarId: string | null;
  cellarItemId: string | null;
  /** Passed to `ItemImage`: the tile's shape. */
  className?: string;
  /** Passed to `ItemImage`: open the camera on mount (`?photo=1`). */
  startOpen?: boolean;
  /** Passed to `ItemImage`: the page's big photo. */
  hero?: boolean;
}

/**
 * The no-photo plate for your own bottle (Cellars-Bottles page top): the
 * type's glyph over "Add photo". It fills whatever tile it is in, so a hero
 * whose photo failed to load (W2-4) draws the same plate as one with none,
 * and the tap that opens the camera is the one the words promise.
 */
export function AddPhotoPlate({ type }: { type: ApiItemType }) {
  return (
    <span
      data-slot="add-photo-plate"
      className="flex size-full flex-col items-center justify-center gap-1.5 bg-raised"
    >
      <TypeGlyph type={type} className="size-7 text-glyph" />
      <span className="t-micro text-act-ink">Add photo</span>
    </span>
  );
}

/**
 * `82450ad1:src/components/item/ItemImageWithCaptureClient.tsx`, restored.
 *
 * Old: `item_image_upload(image: base64)` then
 * `update_cellar_items_by_pk(display_image_id)`. New, in the same order:
 * `uploadFile` (presigned PUT + `verifyUpload`), `attachItemImage` (a public
 * image of the item), then `updateCellarItem(displayImageId)` — G15's
 * `CellarItem.displayImage` reads it back. Any step's refusal is thrown, and
 * `AddPhotoModal` shows it; the old version dropped the second step's error.
 */
export function ItemImageWithCaptureClient({
  url,
  placeholder,
  fallback,
  itemId,
  itemType,
  cellarId,
  cellarItemId,
  className,
  startOpen = false,
  hero = false,
}: ItemImageWithCaptureClientProps) {
  const client = useClient();
  const router = useRouter();
  const [, attachImage] = useMutation(AttachItemImageMutation);
  const [, setDisplayImage] = useMutation(SetCellarItemDisplayImageMutation);

  const handleCaptureImage = useCallback(
    async (image: File) => {
      let fileId: string;
      try {
        fileId = await uploadFile(client, image, "item-image");
      } catch (cause) {
        if (cause instanceof UploadRejectedError) {
          throw new Error(cause.failure.message);
        }
        throw cause;
      }
      const attached = unwrapResult(
        (
          await attachImage({
            itemId,
            type: itemType,
            input: { fileId, isPublic: true },
          })
        ).data?.attachItemImage,
        "ItemImage",
      );
      if (!attached.ok) throw new Error(attached.error.message);
      if (cellarId === null || cellarItemId === null) {
        router.refresh();
        return;
      }

      const updated = unwrapResult(
        (
          await setDisplayImage({
            cellarId,
            cellarItemId,
            displayImageId: readFragment(ItemImageFragment, attached.data).id,
          })
        ).data?.updateCellarItem,
        "CellarItem",
      );
      if (!updated.ok) throw new Error(updated.error.message);
      router.refresh();
    },
    [
      attachImage,
      cellarId,
      cellarItemId,
      client,
      itemId,
      itemType,
      router,
      setDisplayImage,
    ],
  );

  return (
    <ItemImage
      url={url}
      placeholder={placeholder}
      fallback={fallback ?? <AddPhotoPlate type={itemType} />}
      onCaptureImage={handleCaptureImage}
      className={className}
      hero={hero}
      startOpen={startOpen}
    />
  );
}
