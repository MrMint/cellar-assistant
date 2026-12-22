/**
 * New list's draft (LST-77, Social-Lists new-draft): what you typed in the
 * sheet is kept when you dismiss it, and the next New list opens on it with
 * "Your draft". Creating the list clears it. It lives in this tab's
 * `sessionStorage` (one person's device, never the server), and only when
 * something was typed or picked: an untouched form leaves no draft.
 */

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

export const NEW_LIST_DRAFT_KEY = "ca:new-list-draft";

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

export const readDraft = (
  storage: DraftStorage | null,
  key: string = NEW_LIST_DRAFT_KEY,
): NewListDraft | null => {
  const raw = storage?.getItem(key) ?? null;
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

/** Keep `draft` when it is worth keeping against `kind`; else forget it. */
export const keepDraft = (
  storage: DraftStorage | null,
  draft: NewListDraft,
  kind: string,
): void => {
  try {
    if (isWorthKeeping(draft, kind)) {
      storage?.setItem(NEW_LIST_DRAFT_KEY, JSON.stringify(draft));
    } else {
      storage?.removeItem(NEW_LIST_DRAFT_KEY);
    }
  } catch {
    // Storage full or blocked: the draft is a convenience, not a promise.
  }
};

export const clearDraft = (
  storage: DraftStorage | null,
  key: string = NEW_LIST_DRAFT_KEY,
): void => {
  try {
    storage?.removeItem(key);
  } catch {
    // As above.
  }
};

/** LISTS-9: List details' draft, one per list. */
export const detailsDraftKey = (id: string): string =>
  `ca:list-details-draft:${id}`;

export const readDetailsDraft = (
  storage: DraftStorage | null,
  id: string,
): NewListDraft | null => readDraft(storage, detailsDraftKey(id));

/** Whether the details form still says what is saved. */
export const sameDetails = (a: NewListDraft, b: NewListDraft): boolean =>
  a.name.trim() === b.name.trim() &&
  a.description.trim() === b.description.trim() &&
  a.privacy === b.privacy;

/** Keep the details typed for `id`; `null` forgets them. */
export const storeDetailsDraft = (
  storage: DraftStorage | null,
  id: string,
  draft: NewListDraft | null,
): void => {
  if (draft === null) {
    clearDraft(storage, detailsDraftKey(id));
    return;
  }
  try {
    storage?.setItem(detailsDraftKey(id), JSON.stringify(draft));
  } catch {
    // As above.
  }
};
