/**
 * New list's draft (LST-77, Social-Lists new-draft): what you type is kept as
 * you type it, and the next New list opens on it with "Your draft". Creating
 * the list clears it. It lives in this tab's `sessionStorage` (one person's
 * device, never the server) under that person's id (`draftKey`), and only
 * when something was typed or picked: an untouched form leaves no draft.
 */

import { layOver } from "@/lib/drafts/lay-over";
import { draftKey, dropOldDrafts } from "@/lib/drafts/use-kept-draft";
import { defaultListName } from "../TierListForm";
import { asPrivacy, type Privacy } from "./model";

export type NewListDraft = {
  name: string;
  description: string;
  privacy: Privacy;
  list_type: string;
  fromRatings: boolean;
};

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** `null` until we know who is typing: nothing is read or kept. */
export const newListDraftKey = (userId: string | null): string | null =>
  userId === null ? null : draftKey(userId, "new-list");

/** The tab's storage, or `null` on the server or where it is blocked. */
export const draftStorage = (): DraftStorage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/**
 * Whether the form holds anything worth keeping, against the blank form for
 * `kind`: a name of your own, a description, another audience or another
 * kind, or From my ratings switched on.
 */
export const isWorthKeeping = (draft: NewListDraft, kind: string): boolean => {
  const name = draft.name.trim();
  return (
    (name !== "" && name !== defaultListName(draft.list_type)) ||
    draft.description.trim() !== "" ||
    draft.privacy !== "PRIVATE" ||
    draft.list_type !== kind ||
    draft.fromRatings
  );
};

/**
 * R-43: an older draft under what was typed before we knew whose it was. A
 * name nobody typed ("My wines") is not typing, and follows the kind.
 */
export const newListOver = (
  kept: NewListDraft,
  now: NewListDraft,
  kind: string,
): NewListDraft => {
  const unnamed = ({ name, list_type }: NewListDraft) =>
    name.trim() === "" || name === defaultListName(list_type);
  const laid = layOver(kept, now, {
    name: unnamed(now) ? now.name : "",
    description: "",
    privacy: "PRIVATE",
    list_type: kind,
    fromRatings: false,
  });
  return unnamed(now) && unnamed(kept)
    ? { ...laid, name: defaultListName(laid.list_type) }
    : laid;
};

export const readDraft = (
  storage: DraftStorage | null,
  key: string | null,
): NewListDraft | null => {
  dropOldDrafts();
  const raw = key === null ? null : (storage?.getItem(key) ?? null);
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<NewListDraft> | null;
    if (
      value === null ||
      typeof value !== "object" ||
      typeof value.name !== "string" ||
      typeof value.list_type !== "string"
    ) {
      return null;
    }
    return {
      name: value.name,
      description:
        typeof value.description === "string" ? value.description : "",
      privacy: asPrivacy(value.privacy),
      list_type: value.list_type,
      fromRatings: value.fromRatings === true,
    };
  } catch {
    return null;
  }
};

/** Keep `draft` under `key`; `null` forgets it. */
export const storeDraft = (
  storage: DraftStorage | null,
  key: string | null,
  draft: object | null,
): void => {
  if (key === null) return;
  try {
    if (draft === null) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the draft is a convenience, not a promise.
  }
};

/** Keep `draft` when it is worth keeping against `kind`; else forget it. */
export const keepDraft = (
  storage: DraftStorage | null,
  key: string | null,
  draft: NewListDraft,
  kind: string,
): void => storeDraft(storage, key, isWorthKeeping(draft, kind) ? draft : null);

/** LISTS-9: List details' draft, one per person and list. */
export const detailsDraftKey = (
  userId: string | null,
  id: string,
): string | null => (userId === null ? null : draftKey(userId, `list:${id}`));

/** What List details edits. */
export type ListDetails = Pick<
  NewListDraft,
  "name" | "description" | "privacy"
>;

/**
 * L6: the details that say something else than `was`, and nothing more. It is
 * what a draft keeps and what Save sends, so neither puts back a name, a
 * description or an audience the person didn't touch.
 */
export const changedDetails = (
  now: ListDetails,
  was: ListDetails,
): Partial<ListDetails> => ({
  ...(now.name.trim() !== was.name.trim() && { name: now.name }),
  ...(now.description.trim() !== was.description.trim() && {
    description: now.description,
  }),
  ...(now.privacy !== was.privacy && { privacy: now.privacy }),
});

/** The details changed and not saved yet, or `null`. A blank name is none. */
export const readDetailsDraft = (
  storage: DraftStorage | null,
  key: string | null,
): Partial<ListDetails> | null => {
  dropOldDrafts();
  const raw = key === null ? null : (storage?.getItem(key) ?? null);
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    const { name, description, privacy } = value ?? {};
    const audience = asPrivacy(typeof privacy === "string" ? privacy : null);
    const draft: Partial<ListDetails> = {
      ...(typeof name === "string" && name.trim() !== "" && { name }),
      ...(typeof description === "string" && { description }),
      // Only an audience we know: never one guessed from a damaged draft.
      ...(audience === privacy && { privacy: audience }),
    };
    return Object.keys(draft).length === 0 ? null : draft;
  } catch {
    return null;
  }
};
