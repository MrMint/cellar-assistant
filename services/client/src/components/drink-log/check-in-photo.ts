"use client";

/**
 * The photo picked for a check-in that is not sent yet (R-86, R-87). It lives
 * with the page, not the sheet: an upload goes on after the sheet closes, and
 * the photo, or why there is none, is there when it opens again.
 *
 * Held per person and form, by the kept draft's own key, so it only ever comes
 * back to who picked it, on the drink it was picked for. A reload drops it:
 * its picture is a blob URL that does not outlive the page. A mark in the
 * tab's store does, so the form can say the photo wasn't kept (VJ-2).
 *
 * Dropped (sent, cleared, removed, signed out), an upload still on its way is
 * stopped (VJ-3) and changes nothing when it ends (R-40, R-42).
 */
import { useSyncExternalStore } from "react";
import { onForgetKeptDrafts } from "@/lib/drafts/use-kept-draft";

export type CheckInPhoto =
  | { readonly status: "uploading" }
  | { readonly status: "failed"; readonly words: string }
  | { readonly status: "added"; readonly fileId: string; readonly url: string };

type Held = { photo: CheckInPhoto; readonly upload: AbortController };
const photos = new Map<string, Held>();
const listeners = new Set<() => void>();
const say = (): void => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const markKey = (key: string): string => `${key}:photo`;
const mark = (key: string, on: boolean): void => {
  try {
    if (on) window.sessionStorage.setItem(markKey(key), "1");
    else window.sessionStorage.removeItem(markKey(key));
  } catch {
    // A full or refused store: a reload drops the photo without a word.
  }
};
const marked = (key: string): boolean => {
  try {
    return window.sessionStorage.getItem(markKey(key)) !== null;
  } catch {
    return false;
  }
};

const release = (held: Held | undefined): void => {
  held?.upload.abort();
  if (held?.photo.status === "added") URL.revokeObjectURL(held.photo.url);
};

export const dropPhoto = (key: string): void => {
  release(photos.get(key));
  mark(key, false);
  if (photos.delete(key)) say();
};

/** The photo held for `key` now, outside a render. */
export const heldPhoto = (key: string): CheckInPhoto | null =>
  photos.get(key)?.photo ?? null;

/** VJ-2: a photo this tab had before a reload is gone, and is said to be. */
export const recallPhoto = (key: string): void => {
  if (photos.has(key) || !marked(key)) return;
  photos.set(key, {
    photo: {
      status: "failed",
      words: "Your photo wasn’t kept. Add it again.",
    },
    upload: new AbortController(),
  });
  say();
};

/** A failure is said once: closing the sheet that showed it drops it. */
export const dropFailedPhoto = (key: string): void => {
  if (photos.get(key)?.photo.status === "failed") dropPhoto(key);
};

/** Holds `from`'s photo under `to`: its owner is known now, or it is set aside. */
export const movePhoto = (from: string, to: string): void => {
  const held = photos.get(from);
  if (held === undefined) return;
  release(photos.get(to));
  photos.delete(from);
  mark(from, false);
  photos.set(to, held);
  mark(to, true);
  say();
};

/** Sends `file` for `key`; `upload` answers with the file's id. */
export const addPhoto = async (
  key: string,
  file: File,
  upload: (file: File, signal: AbortSignal) => Promise<string>,
): Promise<void> => {
  const stop = new AbortController();
  const held: Held = { photo: { status: "uploading" }, upload: stop };
  release(photos.get(key));
  photos.set(key, held);
  mark(key, true);
  say();
  let photo: CheckInPhoto;
  try {
    const fileId = await upload(file, stop.signal);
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
