/**
 * A Check in draft outlives its sheet (RSH-18, A12): closing the sheet keeps
 * what was written until it is sent or cleared, so a second tap on Check in
 * picks it up again.
 *
 * Kept per tab (`sessionStorage`) and keyed per account and item, so a
 * second account on the same phone never opens the first one's draft (the
 * F-57 rule `remembered-companions.ts` follows). The photo is not kept: its
 * preview is a blob URL that does not outlive the page.
 */
import { draftKey } from "@/lib/drafts/use-kept-draft";
import { EMPTY_DRAFT, type LogDraft } from "./log-draft";

export const keptDraftKey = (userId: string, itemId: string): string =>
  draftKey(userId, `check-in:${itemId}`);

/** Nothing written yet: no score, note, tag, place, companion, time or photo. */
export const isEmptyDraft = (draft: LogDraft): boolean =>
  draft.score === null &&
  draft.note.trim() === "" &&
  draft.tags.length === 0 &&
  draft.place === null &&
  draft.companionIds.length === 0 &&
  draft.photoFileId === null &&
  draft.drankAt === null;

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    // Storage can be refused (private mode, a sandboxed frame).
    return null;
  }
};

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];

const placeOf = (value: unknown): LogDraft["place"] => {
  if (typeof value !== "object" || value === null) return null;
  const { id, name } = value as Record<string, unknown>;
  return typeof id === "string" && typeof name === "string"
    ? { id, name }
    : null;
};

/** What was stored, read defensively: anything malformed is no draft. */
export const parseKeptDraft = (raw: string | null): LogDraft | null => {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const draft: LogDraft = {
    ...EMPTY_DRAFT,
    score: typeof v.score === "number" ? v.score : null,
    note: typeof v.note === "string" ? v.note : "",
    tags: strings(v.tags),
    place: placeOf(v.place),
    companionIds: strings(v.companionIds),
    drankAt: typeof v.drankAt === "string" ? v.drankAt : null,
  };
  return isEmptyDraft(draft) ? null : draft;
};

/** The kept draft for this account and item, if there is one. */
export const readKeptDraft = (
  userId: string | null,
  itemId: string,
): LogDraft | null => {
  if (userId === null) return null;
  try {
    return parseKeptDraft(
      storage()?.getItem(keptDraftKey(userId, itemId)) ?? null,
    );
  } catch {
    return null;
  }
};

/** Keep `draft` (without its photo); an empty one is forgotten instead. */
export const keepDraft = (
  userId: string | null,
  itemId: string,
  draft: LogDraft,
): void => {
  if (userId === null) return;
  const kept = { ...draft, photoFileId: null };
  try {
    if (isEmptyDraft(kept)) {
      storage()?.removeItem(keptDraftKey(userId, itemId));
      return;
    }
    storage()?.setItem(keptDraftKey(userId, itemId), JSON.stringify(kept));
  } catch {
    // A full or refused store keeps the draft for this page only.
  }
};

export const forgetDraft = (userId: string | null, itemId: string): void => {
  if (userId === null) return;
  try {
    storage()?.removeItem(keptDraftKey(userId, itemId));
  } catch {
    // Nothing to forget.
  }
};
