"use client";

import { type ReactNode, useRef } from "react";
import { useClient, useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { onPageEntry } from "@/components/app/overlays/layers";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { uploadFile } from "@/lib/api/files";
import { readFragment } from "@/lib/api/graphql";
import { AttachItemImageMutation, ItemImageFragment } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import {
  BottleForRestoreQuery,
  DetachItemImageMutation,
  SetCellarItemDisplayImageMutation,
} from "./fragments";
import { ItemImage } from "./ItemImage";
import { paneQuery, useRefreshAfterWrite } from "./parts/pane-refresh";
import { PhotoRefusedError, photoSaveWords } from "./save-words";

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
  /** Passed to `ItemImage`: the item's name. */
  name: string;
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
 * `AddPhotoModal` says why; once saved, a toast offers Undo (CAPTURE-23).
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
  name,
}: ItemImageWithCaptureClientProps) {
  const client = useClient();
  const refreshAfterWrite = useRefreshAfterWrite();
  const [, attachImage] = useMutation(AttachItemImageMutation);
  const [, setDisplayImage] = useMutation(SetCellarItemDisplayImageMutation);
  const [, detachImage] = useMutation(DetachItemImageMutation);
  const bottle =
    cellarId === null || cellarItemId === null
      ? null
      : { cellarId, cellarItemId };

  /** The bottle's display photo before this one; undefined when unread. */
  const displayedBefore = async (): Promise<string | null | undefined> => {
    if (bottle === null) return null;
    const data = await paneQuery(client)(BottleForRestoreQuery, {
      cellarId: bottle.cellarId,
      bottleId: bottle.cellarItemId,
    }).catch(() => null);
    const cellar = unwrapResult(data?.cellar, "Cellar");
    if (!cellar.ok || !cellar.data.item) return undefined;
    return cellar.data.item.displayImageId ?? null;
  };

  const display = async (displayImageId: string | null) =>
    bottle === null
      ? null
      : unwrapResult(
          (await setDisplayImage({ ...bottle, displayImageId })).data
            ?.updateCellarItem,
          "CellarItem",
        );

  /** The bottle shows what it showed, then the new photo comes off the item. */
  const undo = async (imageId: string, before: string | null) => {
    const back = await display(before);
    const gone =
      back === null || back.ok
        ? unwrapResult(
            (await detachImage({ imageId, itemId, type: itemType })).data
              ?.detachItemImage,
            "DetachedItemImage",
          )
        : back;
    if (!gone.ok) {
      notify("Couldn’t take the photo off", {
        tone: "error",
        description: photoSaveWords(new PhotoRefusedError(gone.error.code)),
      });
    }
    refreshAfterWrite();
  };

  const handleCaptureImage = async (image: File) => {
    const fileId = await uploadFile(client, image, "item-image");
    const before = await displayedBefore();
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
    if (!attached.ok) throw new PhotoRefusedError(attached.error.code);
    const imageId = readFragment(ItemImageFragment, attached.data).id;
    const shown = await display(imageId);
    if (shown !== null && !shown.ok) {
      throw new PhotoRefusedError(shown.error.code);
    }
    answered.current = startOpen;
    refreshAfterWrite();
    notify("Photo saved", {
      tone: "success",
      undo: before === undefined ? undefined : () => void undo(imageId, before),
    });
  };

  // The link that opened the camera is answered: with no photo again after
  // Undo, the page must not open it a second time. Only on the page's own
  // history entry: written on the camera's, or on a sheet's opened while the
  // photo was saving, it would drop that entry's mark, and Back would then do
  // nothing once.
  const answered = useRef(false);
  const onCameraClosed = () => {
    if (!answered.current) return;
    answered.current = false;
    onPageEntry(() => {
      const address = new URL(window.location.href);
      if (!address.searchParams.has("photo")) return;
      address.searchParams.delete("photo");
      // A string: Serwist hands this argument to the service worker, and a
      // URL object can't be cloned for it (V2-8).
      window.history.replaceState(null, "", address.toString());
    });
  };

  return (
    <ItemImage
      url={url}
      name={name}
      placeholder={placeholder}
      fallback={fallback ?? <AddPhotoPlate type={itemType} />}
      onCaptureImage={handleCaptureImage}
      className={className}
      hero={hero}
      startOpen={startOpen}
      onCameraClosed={onCameraClosed}
    />
  );
}
