/**
 * A Check in draft outlives its sheet (RSH-18, A12): closing the sheet keeps
 * what was written until it is sent or cleared, so a second tap on Check in
 * picks it up again.
 *
 * Kept per tab (`sessionStorage`) and keyed per account and item, so a
 * second account on the same phone never opens the first one's draft (the
 * F-57 rule `remembered-companions.ts` follows). A new photo is not in it:
 * `check-in-photo.ts` holds it, for as long as the page lives.
 *
 * An edit is kept the same way, under its check-in (R-89), with what was saved
 * when it was written: if that has changed since, the sheet can say so.
 */
import {
  type ApiItemType,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import { layOver } from "@/lib/drafts/lay-over";
import { draftKey } from "@/lib/drafts/use-kept-draft";
import {
  companionsChanged,
  EMPTY_DRAFT,
  type LogDraft,
  updateInput,
} from "./log-draft";

export const keptDraftKey = (userId: string, itemId: string): string =>
  draftKey(userId, `check-in:${itemId}`);

export const keptEditKey = (userId: string, entryId: string): string =>
  draftKey(userId, `check-in-edit:${entryId}`);

/** Whether saving `after` over `before` would write anything. */
export const draftChanged = (before: LogDraft, after: LogDraft): boolean =>
  Object.keys(updateInput(before, after)).length > 0 ||
  companionsChanged(before.companionIds, after.companionIds);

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

const drinkOf = (value: unknown): NonNullable<KeptSend["drink"]> | null => {
  if (typeof value !== "object" || value === null) return null;
  const { id, type } = value as Record<string, unknown>;
  const known = ITEM_TYPES.find((each) => each === type);
  return typeof id === "string" && known !== undefined
    ? { id, type: known }
    : null;
};

const parsed = (raw: string | null): Record<string, unknown> | null => {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const draftOf = (value: unknown): LogDraft | null => {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  return {
    ...EMPTY_DRAFT,
    score: typeof v.score === "number" ? v.score : null,
    note: typeof v.note === "string" ? v.note : "",
    tags: strings(v.tags),
    place: placeOf(v.place),
    companionIds: strings(v.companionIds),
    drankAt: typeof v.drankAt === "string" ? v.drankAt : null,
    photoFileId: typeof v.photoFileId === "string" ? v.photoFileId : null,
  };
};

/** What was stored, read defensively: anything malformed is no draft. */
export const parseKeptDraft = (raw: string | null): LogDraft | null => {
  const read = draftOf(parsed(raw));
  if (read === null) return null;
  const draft = { ...read, photoFileId: null };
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

/**
 * The ids a check-in is sent under, and what was sent with them. Kept beside
 * what is typed, so however often it is sent, after a reload or a second
 * opening too, it is the one check-in. `sent` is what each try said: any of
 * them may have been saved, its answer lost. `at`: the last try. `batchId` is
 * only a new drink's (C10).
 *
 * `landedAt`: it is known to be saved, and this is its time. The next one sent
 * is another (R-386). `drink`: what a new drink's check-in made with it.
 *
 * `cleared`: Clear all was pressed since. The next one sent is another here
 * too, on the drink this one made, if it did (R-560).
 */
export type KeptSend = {
  readonly batchId: string;
  readonly checkInId: string;
  readonly sent: readonly LogDraft[];
  readonly at?: number;
  readonly landedAt?: string;
  readonly drink?: { readonly id: string; readonly type: ApiItemType };
  readonly cleared?: true;
};

const sendKey = (userId: string, draftId: string): string =>
  `${keptDraftKey(userId, draftId)}:send`;

export const readKeptSend = (
  userId: string | null,
  draftId: string,
): KeptSend | null => {
  if (userId === null) return null;
  try {
    const kept = parsed(storage()?.getItem(sendKey(userId, draftId)) ?? null);
    const sent = (Array.isArray(kept?.sent) ? kept.sent : []).flatMap(
      (each) => draftOf(each) ?? [],
    );
    const drink = drinkOf(kept?.drink);
    return typeof kept?.batchId === "string" &&
      typeof kept.checkInId === "string" &&
      sent.length > 0
      ? {
          batchId: kept.batchId,
          checkInId: kept.checkInId,
          sent,
          ...(typeof kept.at === "number" ? { at: kept.at } : {}),
          ...(typeof kept.landedAt === "string"
            ? { landedAt: kept.landedAt }
            : {}),
          ...(drink === null ? {} : { drink }),
          ...(kept.cleared === true ? { cleared: true } : {}),
        }
      : null;
  } catch {
    return null;
  }
};

export const keepSend = (
  userId: string | null,
  draftId: string,
  send: KeptSend | null,
): void => {
  if (userId === null) return;
  try {
    if (send === null) storage()?.removeItem(sendKey(userId, draftId));
    else storage()?.setItem(sendKey(userId, draftId), JSON.stringify(send));
  } catch {
    // A full or refused store: they live as long as the sheet does.
  }
};

/**
 * Keep an edit of `entryId` that is not saved yet, over what is `saved`; one
 * that changes nothing is forgotten instead.
 */
export const keepEdit = (
  userId: string | null,
  entryId: string,
  saved: LogDraft,
  draft: LogDraft,
): void => {
  if (userId === null) return;
  const key = keptEditKey(userId, entryId);
  try {
    if (draftChanged(saved, draft)) {
      storage()?.setItem(key, JSON.stringify({ saved, draft }));
    } else storage()?.removeItem(key);
  } catch {
    // A full or refused store: the edit lives as long as the sheet does.
  }
};

/**
 * An edit written before its check-in was changed elsewhere, set aside (R-89,
 * VJ-4). It is kept until the person takes it or discards it, whatever is
 * written or saved meanwhile (o-checkin-1).
 */
export type OlderEdit = {
  readonly id: string;
  readonly saved: LogDraft;
  readonly draft: LogDraft;
};

const olderEditsKey = (userId: string, entryId: string): string =>
  `${keptEditKey(userId, entryId)}:older`;

/** The edits set aside for this check-in, oldest first. */
export const readOlderEdits = (
  userId: string | null,
  entryId: string,
): readonly OlderEdit[] => {
  if (userId === null) return [];
  try {
    const kept = parsed(
      storage()?.getItem(olderEditsKey(userId, entryId)) ?? null,
    )?.edits;
    return (Array.isArray(kept) ? kept : []).flatMap((value: unknown) => {
      const edit = (value ?? {}) as Record<string, unknown>;
      const saved = draftOf(edit.saved);
      const draft = draftOf(edit.draft);
      return typeof edit.id === "string" && saved !== null && draft !== null
        ? [{ id: edit.id, saved, draft }]
        : [];
    });
  } catch {
    return [];
  }
};

export const keepOlderEdits = (
  userId: string | null,
  entryId: string,
  edits: readonly OlderEdit[],
): void => {
  if (userId === null) return;
  const key = olderEditsKey(userId, entryId);
  try {
    if (edits.length === 0) storage()?.removeItem(key);
    else storage()?.setItem(key, JSON.stringify({ edits }));
  } catch {
    // A full or refused store: they live as long as the sheet does.
  }
};

export const forgetEdit = (userId: string | null, entryId: string): void => {
  if (userId === null) return;
  try {
    storage()?.removeItem(keptEditKey(userId, entryId));
  } catch {
    // Nothing to forget.
  }
};

/**
 * What Edit opens on: the kept edit over the check-in as it is `now`, or null.
 * Only the fields that were edited are laid over, so what was saved since
 * stays. `stale`: the check-in was saved again after the edit was written.
 */
export const readKeptEdit = (
  userId: string | null,
  entryId: string,
  now: LogDraft,
): { draft: LogDraft; stale: boolean } | null => {
  if (userId === null) return null;
  let kept: Record<string, unknown> | null = null;
  try {
    kept = parsed(storage()?.getItem(keptEditKey(userId, entryId)) ?? null);
  } catch {
    return null;
  }
  const saved = draftOf(kept?.saved);
  const written = draftOf(kept?.draft);
  if (saved === null || written === null) return null;
  const draft = layOver(now, written, saved);
  return draftChanged(now, draft)
    ? { draft, stale: draftChanged(saved, now) }
    : null;
};
