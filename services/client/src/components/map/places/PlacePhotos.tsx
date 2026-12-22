"use client";

import type { ResultOf } from "gql.tada";
import Image from "next/image";
import { useState } from "react";
import { type OperationResult, useClient, useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { AddPhotoModal } from "@/components/item/AddPhoto";
import { uploadFile } from "@/lib/api/files";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import type { PlaceUserPhoto } from "../adapter";
import { AddPlacePhotoMutation, RemovePlacePhotoMutation } from "../queries";
import type { PlaceGooglePhoto } from "../types/places";

/** The dialog's title: the board's "Add a photo". */
export const ADD_PLACE_PHOTO_TITLE = "Add a photo";

export type PlaceHeroPhoto = {
  readonly url: string;
  /** The Google photo shown, whose attribution must show with it. */
  readonly google: PlaceGooglePhoto | null;
  /** The viewer's own photo shown, which the More sheet can remove. */
  readonly own: PlaceUserPhoto | null;
};

/**
 * F-75 (Places-Place: "A photo is the hero when the place has one"). The
 * viewer's own newest photo first, so the one they just added is the one
 * they see; then Google's first; then someone else's. A photo without a
 * readable URL is skipped. Null when there is none: no empty plate.
 */
export function placeHeroPhoto({
  googlePhotos,
  userPhotos,
}: {
  googlePhotos: readonly PlaceGooglePhoto[];
  userPhotos: readonly PlaceUserPhoto[];
}): PlaceHeroPhoto | null {
  const own = userPhotos.find((photo) => photo.mine && photo.url);
  if (own?.url) return { url: own.url, google: null, own };
  const google = googlePhotos.find((photo) => photo.url);
  if (google?.url) return { url: google.url, google, own: null };
  const theirs = userPhotos.find((photo) => photo.url);
  if (theirs?.url) return { url: theirs.url, google: null, own: null };
  return null;
}

/** One photo the place's page can show. */
export type PlaceShownPhoto = {
  readonly url: string;
  readonly google: PlaceGooglePhoto | null;
};

/**
 * MAP-23: every photo with a readable URL, in the hero's order: yours, then
 * Google's, then other people's. The first is the hero.
 */
export function placeShownPhotos({
  googlePhotos,
  userPhotos,
}: {
  googlePhotos: readonly PlaceGooglePhoto[];
  userPhotos: readonly PlaceUserPhoto[];
}): PlaceShownPhoto[] {
  const shown = (
    url: string | null | undefined,
    google: PlaceGooglePhoto | null = null,
  ): PlaceShownPhoto[] => (url ? [{ url, google }] : []);
  return [
    ...userPhotos.filter((p) => p.mine).flatMap((p) => shown(p.url)),
    ...googlePhotos.flatMap((p) => shown(p.url, p)),
    ...userPhotos.filter((p) => !p.mine).flatMap((p) => shown(p.url)),
  ];
}

/** The place's photos under its hero, when it has more than the hero's. */
export function PlacePhotoStrip({
  photos,
  onOpen,
}: {
  photos: readonly PlaceShownPhoto[];
  onOpen: (url: string) => void;
}) {
  if (photos.length < 2) return null;
  return (
    <ul
      aria-label="Photos"
      data-slot="place-photo-strip"
      className="m-0 flex list-none gap-2 overflow-x-auto p-1"
    >
      {photos.map((photo, index) => (
        <li key={photo.url} className="shrink-0">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`Open photo ${index + 1} of ${photos.length}`}
            onClick={() => onOpen(photo.url)}
            className="relative block size-18 overflow-hidden rounded-md bg-surface-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Image
              src={photo.url}
              alt=""
              fill
              sizes="72px"
              className="object-cover"
            />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The attached photo from `addPlacePhoto`'s answer, or an Error carrying the
 * server's words: the add dialog and Undo's toast read `.message` off an
 * Error, so a refusal must be one.
 */
export const attachedPhoto = (
  response: Pick<
    OperationResult<ResultOf<typeof AddPlacePhotoMutation>>,
    "data" | "error"
  >,
) => {
  if (response.error) {
    throw new Error(failureFromTransport(response.error).message);
  }
  const result = unwrapResult(response.data?.addPlacePhoto, "PlaceUserPhoto");
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
};

/**
 * Add a photo and remove your own (F-75, H5-86). Add uploads as
 * `place-photo`, verifies it, then attaches it; a failure throws, so the
 * dialog shows it and stays open. Remove toasts "Photo removed" with Undo,
 * which attaches the same upload again (it is still the viewer's own file).
 */
export function usePlacePhotos({
  placeId,
  onChanged,
}: {
  placeId: string;
  /** After the server confirmed a change: re-read the place. */
  onChanged: () => void;
}) {
  const client = useClient();
  const [, addPhoto] = useMutation(AddPlacePhotoMutation);
  const [, removePhoto] = useMutation(RemovePlacePhotoMutation);
  const [adding, setAdding] = useState(false);

  const attach = async (fileId: string) =>
    attachedPhoto(await addPhoto({ placeId, fileId }));

  const add = async (file: File) => {
    const fileId = await uploadFile(client, file, "place-photo", {
      verify: true,
    });
    try {
      await attach(fileId);
    } catch (cause) {
      throw new Error(
        cause instanceof Error ? cause.message : "Couldn’t add the photo.",
      );
    }
    setAdding(false);
    feedback("success");
    notify("Photo added");
    onChanged();
  };

  const remove = async (photo: PlaceUserPhoto) => {
    const response = await removePhoto({ placeId, photoId: photo.id });
    const result =
      response.error === undefined
        ? unwrapResult(response.data?.removePlacePhoto, "RemovedPlaceUserPhoto")
        : { ok: false as const, error: failureFromTransport(response.error) };
    if (!result.ok) {
      feedback("refuse");
      notify("Couldn’t remove the photo", {
        description: result.error.message,
        tone: "error",
      });
      return;
    }
    onChanged();
    notify("Photo removed", {
      undo: () => {
        void attach(photo.fileId).then(onChanged, (cause: unknown) =>
          notify("Couldn’t put the photo back", {
            description: cause instanceof Error ? cause.message : undefined,
            tone: "error",
          }),
        );
      },
    });
  };

  return {
    adding,
    openAdd: () => setAdding(true),
    closeAdd: () => setAdding(false),
    add,
    remove,
  };
}

/** The camera dialog behind slot 1's Add photo and the More sheet's row. */
export function PlaceAddPhotoDialog({
  open,
  onClose,
  onCapture,
}: {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => Promise<void>;
}) {
  return (
    <AddPhotoModal
      open={open}
      onClose={onClose}
      onCapture={onCapture}
      title={ADD_PLACE_PHOTO_TITLE}
    />
  );
}
