"use client";

/**
 * The photo picked for a check-in that is not sent yet (R-86, R-87). It lives
 * with the page, not the sheet: an upload goes on after the sheet closes, and
 * the photo, or why there is none, is there when it opens again.
 *
 * Held per person and form, by the kept draft's own key, so it only ever comes
 * back to who picked it, on the drink it was picked for. A reload drops it:
 * its picture is a blob URL that does not outlive the page.
 *
 * Dropped (sent, cleared, removed, signed out), an upload still on its way
 * changes nothing when it ends (R-40, R-42).
 */
import { useSyncExternalStore } from "react";
import { onForgetKeptDrafts } from "@/lib/drafts/use-kept-draft";

export type CheckInPhoto =
  | { readonly status: "uploading" }
  | { readonly status: "failed"; readonly words: string }
  | { readonly status: "added"; readonly fileId: string; readonly url: string };

type Held = { photo: CheckInPhoto };
const photos = new Map<string, Held>();
const listeners = new Set<() => void>();
const say = (): void => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const release = (held: Held | undefined): void => {
  if (held?.photo.status === "added") URL.revokeObjectURL(held.photo.url);
};

export const dropPhoto = (key: string): void => {
  release(photos.get(key));
  if (photos.delete(key)) say();
};

/** A failure is said once: closing the sheet that showed it drops it. */
export const dropFailedPhoto = (key: string): void => {
  if (photos.get(key)?.photo.status === "failed") dropPhoto(key);
};

/** What was picked before the session said whose it is. */
export const movePhoto = (from: string, to: string): void => {
  const held = photos.get(from);
  if (held === undefined) return;
  release(photos.get(to));
  photos.delete(from);
  photos.set(to, held);
  say();
};

/** Sends `file` for `key`; `upload` answers with the file's id. */
export const addPhoto = async (
  key: string,
  file: File,
  upload: (file: File) => Promise<string>,
): Promise<void> => {
  const held: Held = { photo: { status: "uploading" } };
  release(photos.get(key));
  photos.set(key, held);
  say();
  let photo: CheckInPhoto;
  try {
    const fileId = await upload(file);
    if (!Array.from(photos.values()).includes(held)) return;
    photo = { status: "added", fileId, url: URL.createObjectURL(file) };
  } catch (cause) {
    photo = {
      status: "failed",
      words:
        cause instanceof Error
          ? cause.message
          : "The photo wasn’t added. Add it again in a moment.",
    };
  }
  held.photo = photo;
  say();
};

export const useCheckInPhoto = (key: string): CheckInPhoto | null =>
  useSyncExternalStore(
    subscribe,
    () => photos.get(key)?.photo ?? null,
    () => null,
  );

onForgetKeptDrafts(() => {
  for (const key of Array.from(photos.keys())) dropPhoto(key);
});
