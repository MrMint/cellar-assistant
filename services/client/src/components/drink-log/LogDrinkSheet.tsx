"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useClient, useMutation, useQuery } from "urql";
import { AIDraftField } from "@/components/app/AIDraftField";
import { IconButton } from "@/components/app/IconButton";
import {
  Add,
  Camera,
  ChevronRight,
  Close,
  ICON_STROKE,
  MyLocation,
  People,
  Place,
  Schedule,
} from "@/components/app/icons";
import { OfflineStripView } from "@/components/app/overlays/OfflineStrip";
import { RatingInput } from "@/components/app/RatingInput";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { useWherePick } from "@/components/capture/where";
import { ApiError } from "@/components/cellar-api/ApiError";
import { formatMetres } from "@/components/home/landing";
import { NEAR_READ } from "@/components/home/near";
import { HomeNearbyPlacesQuery } from "@/components/home/queries";
import { locationPrePromptVisible } from "@/components/map/hooks/geolocation-store";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { formatCategoryName } from "@/components/map/places/place-utils";
import { nearbyPlacesFromNodes } from "@/components/search/adapter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useUnits } from "@/components/user/units";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { aiOutcome } from "@/lib/ai/outcome";
import { checkInNewDrink } from "@/lib/api/batch";
import { uploadFile } from "@/lib/api/files";
import { readFragment } from "@/lib/api/graphql";
import { type ApiFailure, unwrapResult } from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { layOver } from "@/lib/drafts/lay-over";
import { useDraftOwner } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { CompanionPicker, type DrinkLogFriend } from "./CompanionPicker";
import {
  addPhoto,
  type CheckInPhoto,
  dropFailedPhoto,
  dropPhoto,
  heldPhoto,
  movePhoto,
  recallPhoto,
  useCheckInPhoto,
} from "./check-in-photo";
import { type EntryReads, entryReads } from "./entry-reads";
import {
  draftChanged,
  forgetDraft,
  forgetEdit,
  isEmptyDraft,
  type KeptSend,
  keepDraft,
  keepEdit,
  keepOlderEdits,
  keepSend,
  keptDraftKey,
  keptEditKey,
  type OlderEdit,
  readKeptDraft,
  readKeptEdit,
  readKeptSend,
  readOlderEdits,
} from "./kept-draft";
import {
  addTag,
  companionsChanged,
  type DraftPlace,
  draftFromEntry,
  EMPTY_DRAFT,
  type FlavourSuggestion,
  isDraftSubject,
  type LogDraft,
  type LogDraftSubject,
  type LogSubject,
  logFields,
  logInput,
  MAX_CHECK_IN_NOTE_LENGTH,
  noteKey,
  openSuggestions,
  removeTag,
  retryInput,
  shouldSuggest,
  toggleId,
  type UpdateDrinkLogVariables,
  updateInput,
  whenLabel,
} from "./log-draft";
import { announceDrinkLogChanged } from "./log-events";
import {
  CheckInOffersQuery,
  DrinkLogEntryFragment,
  DrinkLogPlacePickerQuery,
  LogDrinkMutation,
  SetDrinkLogCompanionsMutation,
  SuggestFlavourTagsMutation,
  UpdateDrinkLogMutation,
} from "./queries";
import {
  askDrink,
  askEntry,
  type EntryRead,
  type FoundCheckIn,
  foundFrom,
  readSent,
  type SavedEntry,
} from "./sent-check-in";
import { WhenPicker } from "./WhenPicker";

export type { DrinkLogFriend } from "./CompanionPicker";

/** How long the note must sit still before its flavours are asked for. */
const SUGGEST_AFTER_MS = 1200;
/** How long "Where?" waits after the last keystroke (it embeds the phrase). */
const PLACE_SEARCH_AFTER_MS = 400;
/**
 * On an item's page, a check-in whose answer was lost longer ago than this
 * isn't the one being sent now: that is another glass. From ＋ it is the
 * photo's, however long ago.
 */
const SAME_GLASS_MS = 60 * 60 * 1000;

export type LogDrinkMode =
  | { readonly kind: "new" }
  | {
      readonly kind: "edit";
      readonly entryId: string;
      readonly initial: LogDraft;
      readonly photoUrl?: string | null;
      /**
       * The entry is yours and you logged it, so "Who with" can still be
       * changed (`setDrinkLogCompanions`). A friend's entry about you is
       * not yours to re-staff.
       */
      readonly canEditCompanions?: boolean;
    };

/** What the toast after a check-in can offer; null when there is nothing to. */
export type CheckInOffers = {
  /** ITEM-10: this glass's score, when you have no rating of the item yet. */
  readonly rating: {
    readonly itemId: string;
    readonly type: LogSubject["itemType"];
    readonly score: number;
  } | null;
  /** ITEM-21: the bottle checked in from, when it is yours and sealed. */
  readonly sealed: { readonly id: string; readonly cellarId: string } | null;
};

/** C9: the drink at the sheet's head, when it opens from its photo (＋). */
export type LogDrinkHead = {
  /** The photo as taken. */
  readonly photoUrl?: string;
  /** Under the name: "2019 · Geuze · Boon", or "New to the catalog". */
  readonly line?: string;
};

/** C9: a photo already uploaded (the label's), sent with no second upload. */
export type LogStartPhoto = { readonly fileId: string; readonly url: string };

export type LogDrinkSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: LogSubject | LogDraftSubject;
  /** Draws the drink with its photo in place of the plain title. */
  head?: LogDrinkHead;
  /**
   * A new check-in starts with this photo. As with `defaultPlace` it is only a
   * starting value: it can be changed or removed, Clear brings it back, and
   * alone it is nothing written, so closing the sheet keeps none of it.
   */
  startPhoto?: LogStartPhoto | null;
  mode?: LogDrinkMode;
  /**
   * The viewer's friends, when the page already read them (the bottle page
   * does); otherwise the sheet reads them itself when it opens.
   */
  friends?: readonly DrinkLogFriend[];
  /**
   * X07: where a new log starts — the place whose menu "I'm having this"
   * was tapped on. Only a starting value: the person can clear or change it.
   * Ignored in edit mode, which starts from the entry itself.
   */
  defaultPlace?: DraftPlace | null;
  /** When a new log starts at (a photo's time); null is "Now". */
  defaultWhen?: string | null;
  /** What a new log is kept and sent under, when not simply its item. */
  keepAs?: string;
  /** Sending waits for this (the draft's own save); the sheet doesn't. */
  ready?: Promise<unknown>;
  /**
   * After a write: the new entry's id and how many drinkers it wrote, so the
   * caller can toast and refresh. The sheet has already closed.
   */
  onSaved?: (saved: {
    readonly entryId: string;
    readonly drinkerCount: number;
    readonly kind: "new" | "edit";
    /** Absent when the drink is not an item (a cocktail from a menu). */
    readonly offers?: CheckInOffers;
    /** The stars given to this glass, if any. */
    readonly score?: number | null;
    /** C10: the batch that made the drink with it; Undo names it. */
    readonly batchId?: string;
    /** The drink an earlier check-in from this draft made; this is another. */
    readonly drink?: KeptSend["drink"];
    /** Where it was, once sent from ＋. */
    readonly placeId?: string | null;
    /** The earlier try this one is on top of (R-386). */
    readonly earlier?: FoundCheckIn;
  }) => void;
  /**
   * R-443: it was closed with a try whose answer was lost, so it may be
   * saved. `forget`: it is, and what was kept for sending it again goes.
   */
  onLost?: (send: KeptSend, forget: () => void) => void;
  /** It was closed, and an earlier such try was found to be saved. */
  onFound?: (found: FoundCheckIn) => void;
};

const mintId = (): string => crypto.randomUUID();

/** Where the photo that Use my draft put away waits for its Undo. */
const REPLACED = "replaced";
/** The same for the one Clear all took off a new check-in. */
const CLEARED = "cleared";

/**
 * VJ-4: whether saving `after` over `before` would take back something that
 * is changed `now`. Two people's changes to different fields never do.
 * `befores`: what it was, then each save of ours whose answer was lost: a
 * field that says what one of those said is ours (u-checkin-3).
 */
const wouldOverwrite = (
  befores: readonly LogDraft[],
  after: LogDraft,
  now: LogDraft,
): boolean => {
  const theirs = befores.map((before) => updateInput(before, now));
  const still = updateInput(now, after);
  return (
    Object.keys(changedFrom(befores, after)).some(
      (field) => theirs.every((each) => field in each) && field in still,
    ) ||
    (restaffedFrom(befores, after) &&
      befores.every((before) =>
        companionsChanged(before.companionIds, now.companionIds),
      ) &&
      companionsChanged(now.companionIds, after.companionIds))
  );
};

/** What `after` says that any of `befores` doesn't. */
const changedFrom = (befores: readonly LogDraft[], after: LogDraft) =>
  Object.assign(
    {},
    ...befores.map((before) => updateInput(before, after)),
  ) as ReturnType<typeof updateInput>;

const restaffedFrom = (befores: readonly LogDraft[], after: LogDraft) =>
  befores.some((before) =>
    companionsChanged(before.companionIds, after.companionIds),
  );

/**
 * "Check in" (X02, RA-14) — a bottle-optional log entry in one thumb-reachable
 * sheet: this glass's score (half stars, **not** the review — D5), a note,
 * flavour tags, where, who with, and a photo. Every field is optional, so the
 * sheet opens ready to send (O-1): a second tap on "Check in" records that
 * you had it, now, from the bottle it was opened for.
 *
 * Reached from the item page's Check in and "Your log", and from the cellar's
 * check-in buttons, which pass the bottle along.
 *
 * ## The draft (RSH-18, A12)
 *
 * Closing a new check-in keeps what was written (`kept-draft.ts`), per item:
 * opening the sheet again picks it up, with **Clear all** to start over, and
 * Undo in its place until the sheet closes (R-507). It goes once it is sent or
 * cleared. Its photo goes on uploading (`check-in-photo.ts`).
 *
 * A check-in whose answer was lost keeps its id too (`keepSend`), through
 * Cancel, another opening and a reload, until it is known to be saved or
 * refused: sent again, it is the same one. Opened again, the sheet asks
 * whether it was saved. If so it says that, and what is sent is another
 * (R-386). A press never waits for the answer.
 *
 * An edit is kept the same way (R-89), per check-in, with **Discard**. It
 * starts from the check-in as the server has it now, and a save looks once
 * more (VJ-4). If the check-in was changed meanwhile, the sheet shows that and
 * sets the draft aside, photo included, until it is taken or discarded.
 *
 * ## Suggested flavours
 *
 * When the note has sat still for a moment, it is sent to
 * `suggestFlavourTags` — an abstaining seam that returns only words the note
 * itself contains. They appear under a dashed "Suggested" mark
 * (`AIDraftField source="suggested"`) and do nothing until tapped: a tap
 * makes one a tag of yours; "Not these" hides them. A note that names no
 * flavour gets no chips, and an AI that is unavailable or out of allowance
 * says so in a footnote — logging never waits on it.
 *
 * ## A drink the catalog lacks (C10)
 *
 * `subject` may be the draft its photo made. The one button then makes the
 * catalog entry and the check-in together (`checkInNewDrink`), under ids kept
 * with what is typed. Such a sheet, and any with a `head`, is ＋'s: it says
 * "Try again" after a failure and can't be sent offline.
 */
export function LogDrinkSheet({
  open,
  onOpenChange,
  subject,
  head,
  startPhoto = null,
  mode = { kind: "new" },
  friends,
  defaultPlace = null,
  defaultWhen = null,
  keepAs,
  ready,
  onSaved,
  onLost,
  onFound,
}: LogDrinkSheetProps) {
  const isNew = mode.kind === "new";
  const item = isDraftSubject(subject) ? null : subject;
  const subjectId = isDraftSubject(subject) ? subject.draftId : subject.itemId;
  /** What its draft is kept under. */
  const keepId = keepAs ?? subjectId;
  const name = isDraftSubject(subject) ? subject.name : subject.itemName;
  const fromAdd = head !== undefined;
  const online = useOnlineStatus();
  const fresh: LogDraft = {
    ...EMPTY_DRAFT,
    place: defaultPlace,
    drankAt: defaultWhen,
  };
  /** The check-in as last read, once that is newer than what the page had. */
  const [base, setBase] = useState<SavedEntry | null>(null);
  const newer =
    mode.kind === "edit" && base?.entryId === mode.entryId ? base : null;
  const initial: LogDraft =
    mode.kind === "edit" ? (newer?.draft ?? mode.initial) : fresh;
  const [draft, setDraft] = useState<LogDraft>(initial);
  // Whose draft to keep: nobody's until the session says (F-57).
  const { owner, turn } = useDraftOwner();
  const ownerNow = useRef(owner);
  ownerNow.current = owner;
  // This page's drafts by item, photo included; the tab's store has the rest.
  // They are one person's: the next one's turn starts with none.
  const kept = useRef({ turn, drafts: new Map<string, LogDraft>() });
  if (kept.current.turn !== turn) kept.current = { turn, drafts: new Map() };
  const { drafts } = kept.current;
  const keptFor = (itemId: string): LogDraft | null =>
    drafts.get(itemId) ?? readKeptDraft(owner, itemId);
  const photoKeyOf = (person: string | null): string =>
    mode.kind === "edit"
      ? keptEditKey(person ?? "", mode.entryId)
      : keptDraftKey(person ?? "", keepId);
  const photoKey = photoKeyOf(owner);
  const picked = useCheckInPhoto(photoKey);
  /** The starting photo was taken off, this opening. */
  const [startOff, setStartOff] = useState(false);
  // Held apart from the picked one: it is nobody's writing until it is sent.
  const photo: CheckInPhoto | null =
    picked ??
    (isNew && startPhoto !== null && !startOff && draft.photoFileId === null
      ? { status: "added", ...startPhoto }
      : null);
  const uploading = photo?.status === "uploading";
  /** The draft with the photo just added, as it is shown and sent. */
  const whole: LogDraft =
    photo?.status === "added" ? { ...draft, photoFileId: photo.fileId } : draft;
  const client = useClient();
  /** Edits set aside: the check-in was changed since. The last is offered. */
  const [olders, setOlders] = useState<readonly OlderEdit[]>([]);
  const older = olders.at(-1) ?? null;
  const asideKey = (person: string | null, id: string): string =>
    `${photoKeyOf(person)}:aside:${id}`;
  /** What Use my draft put away, for its Undo. */
  const [replaced, setReplaced] = useState<{
    readonly draft: LogDraft;
    readonly older: OlderEdit;
    readonly photoToo: boolean;
  } | null>(null);
  /** What Clear all took off, for its Undo; the photo waits under `CLEARED`. */
  const [cleared, setCleared] = useState<{
    readonly draft: LogDraft;
    readonly startOff: boolean;
    readonly send: KeptSend | null;
  } | null>(null);
  const [restored, setRestored] = useState(false);
  /** What an answer that comes later must read as it is by then. */
  const live = useRef({ draft, initial, olders });
  live.current = { draft, initial, olders };
  /** Two bottles checked in from their own pages are two check-ins. */
  const sendId =
    keepAs === undefined && item?.bottle != null
      ? `${keepId}:${item.bottle.cellarItemId}`
      : keepId;
  /** The ids it was sent under, when the tab's store refuses them. */
  const sends = useRef(new Map<string, KeptSend>());
  const putSend = (person: string | null, send: KeptSend | null) => {
    const key = keptDraftKey(person ?? "", sendId);
    if (send === null) sends.current.delete(key);
    else sends.current.set(key, send);
    keepSend(person, sendId, send);
  };
  /** What it was last sent under, whether or not that is known to be saved. */
  const heldSend = (person: string | null): KeptSend | null => {
    const send =
      sends.current.get(keptDraftKey(person ?? "", sendId)) ??
      readKeptSend(person, sendId);
    return send !== null &&
      !fromAdd &&
      clockNow() - (send.at ?? 0) > SAME_GLASS_MS
      ? null
      : send;
  };
  /** An earlier try whose fate isn't known. */
  const sentBefore = (person: string | null): KeptSend | null => {
    const send = heldSend(person);
    return send?.landedAt === undefined && !send?.cleared ? send : null;
  };
  /** When the earlier try found saved was: a press is another check-in. */
  const [landedAt, setLandedAt] = useState<string | null>(null);
  /** This opening's look for the earlier try, until a press or Clear. */
  const looking = useRef<AbortController | null>(null);
  /** The earlier try, found saved: said once, as the sheet goes. */
  const found = useRef<FoundCheckIn | null>(null);
  const takeFound = (): { earlier?: FoundCheckIn } => {
    const earlier = found.current;
    found.current = null;
    return earlier === null ? {} : { earlier };
  };
  const stopLooking = () => {
    looking.current?.abort();
    looking.current = null;
  };
  const forget = () => {
    // A check-in sent before the session answered ends after it.
    const person = owner ?? ownerNow.current;
    dropPhoto(photoKeyOf(person));
    if (mode.kind === "edit") {
      dropPhoto(asideKey(person, REPLACED));
      setReplaced(null);
      forgetEdit(person, mode.entryId);
      return;
    }
    drafts.delete(keepId);
    forgetDraft(person, keepId);
    putSend(person, null);
  };
  const change = (said: LogDraft) => {
    // The added photo is held apart: the draft keeps what is saved.
    const next =
      said.photoFileId === whole.photoFileId
        ? { ...said, photoFileId: draft.photoFileId }
        : said;
    setDraft(next);
    if (mode.kind === "edit") {
      keepEdit(owner, mode.entryId, initial, next);
      return;
    }
    if (isEmptyDraft(next)) drafts.delete(keepId);
    else drafts.set(keepId, next);
    keepDraft(owner, keepId, next);
  };
  const removePhoto = () => {
    dropPhoto(photoKey);
    setStartOff(true);
    change({ ...draft, photoFileId: null });
  };
  /** Each Clear and each draft taken up draws a new form. */
  const [clears, setClears] = useState(0);
  const clear = () => {
    feedback("press");
    stopLooking();
    setLandedAt(null);
    setError(null);
    if (isNew) {
      setCleared({ draft, startOff, send: heldSend(owner) });
      dropPhoto(asideKey(owner, CLEARED));
      movePhoto(photoKey, asideKey(owner, CLEARED));
      // An earlier try goes too: what is sent now is another check-in.
      setLogId(mintId());
    }
    // The drink an earlier try made stays made: the next goes on it (R-560).
    const before = item === null ? heldSend(owner) : null;
    forget();
    if (before !== null) putSend(owner, { ...before, cleared: true });
    setDraft(initial);
    setStartOff(false);
    setClears((times) => times + 1);
  };
  /** R-507: Clear all takes the note, photo, tags and friends; all come back. */
  const undoClear = (was: NonNullable<typeof cleared>) => {
    feedback("undo");
    movePhoto(asideKey(owner, CLEARED), photoKey);
    setCleared(null);
    setStartOff(was.startOff);
    // An earlier try not known to be saved goes under its own id again
    // (`sentBefore`); past one that is, this is another check-in (R-548).
    setLogId(mintId());
    if (was.send !== null) {
      putSend(owner, was.send);
      void lookForSent(owner);
    }
    change(was.draft);
    setClears((times) => times + 1);
  };
  const putOlders = (entryId: string, next: readonly OlderEdit[]) => {
    setOlders(next);
    keepOlderEdits(ownerNow.current, entryId, next);
  };
  /** Sets `written` aside, its photo with it, and its kept copy goes. */
  const setAside = (
    entryId: string,
    now: LogDraft,
    written: LogDraft,
  ): OlderEdit => {
    const person = ownerNow.current;
    const id = mintId();
    movePhoto(photoKeyOf(person), asideKey(person, id));
    forgetEdit(person, entryId);
    return { id, saved: now, draft: written };
  };
  const discardOlder = (entryId: string, edit: OlderEdit) => {
    feedback("press");
    dropPhoto(asideKey(owner, edit.id));
    putOlders(
      entryId,
      olders.filter((each) => each.id !== edit.id),
    );
  };
  const takeOlder = (entryId: string, edit: OlderEdit) => {
    feedback("press");
    const itsPhoto = asideKey(owner, edit.id);
    const photoToo = heldPhoto(itsPhoto) !== null;
    dropPhoto(asideKey(owner, REPLACED));
    setReplaced(
      draftChanged(initial, draft) || (photoToo && picked !== null)
        ? { draft, older: edit, photoToo }
        : null,
    );
    if (photoToo) {
      movePhoto(photoKey, asideKey(owner, REPLACED));
      movePhoto(itsPhoto, photoKey);
    }
    change(layOver(initial, edit.draft, edit.saved));
    putOlders(
      entryId,
      olders.filter((each) => each.id !== edit.id),
    );
    setRestored(true);
    setClears((times) => times + 1);
  };
  /** Back to what was typed; the older draft, as it is now, is offered again. */
  const undoTake = (entryId: string, was: NonNullable<typeof replaced>) => {
    feedback("undo");
    if (was.photoToo) {
      movePhoto(photoKey, asideKey(owner, was.older.id));
      movePhoto(asideKey(owner, REPLACED), photoKey);
    }
    putOlders(entryId, [
      ...olders,
      { id: was.older.id, saved: initial, draft },
    ]);
    change(was.draft);
    setReplaced(null);
    setClears((times) => times + 1);
  };
  /** Edit opens on its kept draft, unless the check-in changed since. */
  const openEdit = (
    entryId: string,
    now: LogDraft,
    unkept: readonly OlderEdit[] = [],
  ): LogDraft => {
    recallPhoto(photoKeyOf(owner));
    const edit = readKeptEdit(owner, entryId, now);
    const all = [...readOlderEdits(owner, entryId), ...unkept];
    if (edit?.stale === true) all.push(setAside(entryId, now, edit.draft));
    putOlders(
      entryId,
      all.filter(({ id, saved, draft: written }) => {
        const held = heldPhoto(asideKey(owner, id));
        recallPhoto(asideKey(owner, id));
        return (
          draftChanged(now, layOver(now, written, saved)) ||
          (held !== null && held.status !== "failed")
        );
      }),
    );
    setRestored(edit?.stale === false);
    return edit?.stale === false ? edit.draft : now;
  };
  const nowIso = (): string => new Date(clockNow()).toISOString();
  /**
   * R-386: whether the try whose answer was lost was saved. Not known, or not
   * saved, a press sends that one again.
   */
  const lookForSent = async (person: string | null) => {
    stopLooking();
    const send = heldSend(person);
    setLandedAt(send?.landedAt ?? null);
    if (send === null) return;
    const look = new AbortController();
    looking.current = look;
    const sentRead = await readSent(
      client,
      subject,
      send.checkInId,
      look.signal,
    );
    if (sentRead === undefined) return;
    const { drink } = sentRead;
    if (drink !== null && sentRead.entry !== null) {
      found.current = foundFrom(subject, send, sentRead);
      const at = sentRead.entry.draft.drankAt ?? nowIso();
      putSend(person, {
        ...send,
        landedAt: at,
        ...(item === null ? { drink } : {}),
      });
      setLandedAt(at);
      return;
    }
    // Taken back since: there is nothing to say of it.
    setLandedAt(null);
    if (send.landedAt === undefined && send.drink === undefined) return;
    if (item !== null || drink === null) putSend(person, null);
  };
  /** This opening's reads of the check-in; none while the sheet is closed. */
  const reads = useRef<EntryReads<EntryRead> | null>(null);
  const readEntry = async (entryId: string): Promise<EntryRead> => {
    reads.current ??= entryReads((letGo) =>
      askEntry(
        client,
        entryId,
        { type: subject.itemType, id: subjectId },
        letGo,
      ),
    );
    const answer = await reads.current.next();
    if (answer !== null) return answer;
    // Not heard in time: the words for no answer at all.
    const none = unwrapResult<{ __typename: "None" }, "None">(null, "None");
    return none.ok ? { ok: true, entry: null } : none;
  };
  const stopReading = () => {
    reads.current?.stop();
    reads.current = null;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: as the sheet goes away; it reads only a ref.
  useEffect(
    () => () => {
      stopReading();
      stopLooking();
    },
    [],
  );
  /** What this opening sent and has no answer for: it may be saved. */
  const tried = useRef<readonly LogDraft[]>([]);
  /**
   * VJ-4: the form shows the check-in as it is `now`, and what was written
   * over the old one is set aside. `always`: even when only its photo differs.
   */
  const showNow = (now: SavedEntry, always = false) => {
    const { draft: written, initial: before, olders: aside } = live.current;
    const laid = layOver(now.draft, written, before);
    if (always || draftChanged(now.draft, laid)) {
      putOlders(now.entryId, [
        ...aside,
        setAside(now.entryId, now.draft, laid),
      ]);
      dropPhoto(asideKey(ownerNow.current, REPLACED));
      setReplaced(null);
    }
    tried.current = [];
    setBase(now);
    setDraft(now.draft);
    setRestored(false);
    setClears((times) => times + 1);
  };
  /** Counts up to let go of a read of the check-in that is on its way. */
  const reading = useRef(0);
  // The id a check-in not sent before goes under (`sentBefore` has the rest);
  // Undo knows by it what to delete.
  const [logId, setLogId] = useState<string>(() =>
    mode.kind === "edit" ? mode.entryId : mintId(),
  );
  const [error, setError] = useState<ApiFailure | null>(null);

  // Each opening starts from the entry (an edit), or from this item's kept
  // draft, else a fresh one. Somebody else signing in opens it anew.
  const wasOpen = useRef(false);
  const openedFor = useRef(turn);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per opening; the kept draft is not a reason to reset.
  useEffect(() => {
    if (open && (!wasOpen.current || openedFor.current !== turn)) {
      const written = mode.kind === "edit" ? null : keptFor(keepId);
      setDraft(
        mode.kind === "edit"
          ? openEdit(mode.entryId, mode.initial)
          : written === null
            ? fresh
            : // "Now" when it was written is the photo's time by now.
              { ...written, drankAt: written.drankAt ?? defaultWhen },
      );
      setWaiting(false);
      setLogId(mode.kind === "edit" ? mode.entryId : mintId());
      setError(null);
      setStartOff(false);
      setBase(null);
      setReplaced(null);
      setCleared(null);
      reading.current += 1;
      stopReading();
      tried.current = [];
      if (mode.kind === "new") void lookForSent(owner);
      if (mode.kind === "edit") {
        const read = reading.current;
        // Unread, the form keeps what it has: a save asks again first.
        void readEntry(mode.entryId).then((answer) => {
          if (!answer.ok || read !== reading.current) return;
          const now = answer.entry;
          if (now === null) return;
          if (draftChanged(live.current.initial, now.draft)) showNow(now);
        });
      }
    }
    if (!open && wasOpen.current) {
      reading.current += 1;
      stopReading();
      stopLooking();
      const { earlier } = takeFound();
      const lost = isNew ? heldSend(owner) : null;
      if (earlier !== undefined) {
        if (lost?.landedAt !== undefined && onFound !== undefined) forget();
        onFound?.(earlier);
      }
      if (lost !== null && (earlier === undefined || !lost.landedAt)) {
        if (!lost.cleared) onLost?.(lost, forget);
      }
      dropFailedPhoto(photoKey);
      dropPhoto(asideKey(owner, REPLACED));
      dropPhoto(asideKey(owner, CLEARED));
      setCleared(null);
    }
    wasOpen.current = open;
    openedFor.current = turn;
  }, [open, mode, defaultPlace, defaultWhen, turn]);

  // The session answered after the sheet was in use: the kept draft comes
  // back, what was written since is laid over it (R-43), and both are kept.
  const answered = useRef(owner !== null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the owner is first known.
  useEffect(() => {
    if (owner === null || answered.current) return;
    answered.current = true;
    movePhoto(photoKeyOf(null), photoKeyOf(owner));
    if (mode.kind === "edit") {
      for (const id of [...olders.map((each) => each.id), REPLACED]) {
        movePhoto(asideKey(null, id), asideKey(owner, id));
      }
      if (!open) return;
      const written = draft;
      const opened = openEdit(mode.entryId, initial, olders);
      if (!draftChanged(initial, written)) setDraft(opened);
      else change(layOver(opened, written, initial));
      return;
    }
    movePhoto(asideKey(null, CLEARED), asideKey(owner, CLEARED));
    const early = sends.current.get(keptDraftKey("", sendId));
    if (early !== undefined) putSend(owner, early);
    else if (open) void lookForSent(owner);
    const before = readKeptDraft(owner, keepId);
    for (const [itemId, written] of drafts) {
      const older = readKeptDraft(owner, itemId);
      const whole = older === null ? written : layOver(older, written, fresh);
      drafts.set(itemId, whole);
      keepDraft(owner, itemId, whole);
    }
    if (open && isNew && before !== null) {
      setDraft(drafts.get(keepId) ?? before);
    }
  }, [owner]);

  // VJ-2: a photo that went with a reload says so, once it is known whose.
  useEffect(() => {
    if (open && owner !== null) recallPhoto(photoKey);
  }, [open, owner, photoKey]);

  // A save that finds a change leaves the person at the sheet's end.
  const notice = useRef<HTMLDivElement>(null);
  const offered = older?.id;
  useEffect(() => {
    if (offered !== undefined) {
      notice.current?.scrollIntoView({ block: "nearest" });
    }
  }, [offered]);

  const [logState, logDrink] = useMutation(LogDrinkMutation);
  const [updateState, updateDrinkLog] = useMutation(UpdateDrinkLogMutation);
  const [companionsState, setCompanions] = useMutation(
    SetDrinkLogCompanionsMutation,
  );
  /** Before an edit is sent: has the check-in changed since? */
  const [checking, setChecking] = useState(false);
  /** A new check-in is on its way. */
  const [sending, setSending] = useState(false);
  /** Sent as soon as `ready` is over; until then it can still be left. */
  const [waiting, setWaiting] = useState(false);
  const saving =
    checking ||
    sending ||
    logState.fetching ||
    updateState.fetching ||
    companionsState.fetching;
  const [whenProblem, setWhenProblem] = useState<string | null>(null);
  // Read as the sheet opens, so the toast knows what to offer when it closes.
  const [offersRead] = useQuery({
    query: CheckInOffersQuery,
    variables: { type: subject.itemType, itemId: subjectId },
    requestPolicy: "network-only",
    pause: !open || item === null,
  });
  const offersFor = (score: number | null): CheckInOffers => {
    if (item === null) return { rating: null, sealed: null };
    const read = unwrapResult(offersRead.data?.item, "QueryItemSuccess");
    if (!read.ok) return { rating: null, sealed: null };
    const { myReview, myBottles } = read.data.data;
    const bottle = myBottles.edges
      .map((edge) => edge.node)
      .find((node) => node.id === item.bottle?.cellarItemId);
    return {
      rating:
        score === null || myReview !== null
          ? null
          : { itemId: item.itemId, type: item.itemType, score },
      sealed:
        !isNew ||
        bottle === undefined ||
        bottle.openAt !== null ||
        bottle.emptyAt !== null
          ? null
          : { id: bottle.id, cellarId: bottle.cellarId },
    };
  };
  const canEditCompanions = mode.kind === "edit" && mode.canEditCompanions;

  /** Whether it was saved or not isn't known. */
  const unanswered = ({ code }: ApiFailure): boolean =>
    code === "TRANSPORT" || code === "UNKNOWN";
  /** ＋'s words for a check-in that got no answer. */
  const refuse = (failure: ApiFailure) =>
    setError(
      fromAdd && unanswered(failure)
        ? { ...failure, message: "Couldn’t check in. Try again." }
        : failure,
    );

  /** Saves over the check-in what `whole` changes; false when it couldn't. */
  const saveOver = async (
    checkInId: string,
    {
      patch,
      restaffed,
    }: { patch: UpdateDrinkLogVariables; restaffed: boolean },
  ): Promise<boolean> => {
    if (Object.keys(patch).length > 0) {
      const updated = unwrapResult(
        (await updateDrinkLog({ id: checkInId, input: patch })).data
          ?.updateDrinkLog,
        "ItemCheckIn",
      );
      if (!updated.ok) {
        refuse(updated.error);
        return false;
      }
    }
    if (restaffed) {
      const staffed = unwrapResult(
        (
          await setCompanions({
            id: checkInId,
            companionIds: [...whole.companionIds],
          })
        ).data?.setDrinkLogCompanions,
        "ItemCheckIn",
      );
      if (!staffed.ok) {
        refuse(staffed.error);
        return false;
      }
    }
    return true;
  };

  /**
   * C10: the drink and its check-in, or neither. Sent again, it is the same
   * one; what was changed since the first try is then saved over it.
   */
  const checkInNew = async (draftSubject: LogDraftSubject) => {
    const person = owner ?? ownerNow.current;
    const held = heldSend(person);
    const send = sentBefore(person) ?? {
      batchId: mintId(),
      checkInId: logId,
      sent: [whole],
    };
    const { batchId, checkInId, sent } = send;
    putSend(person, { batchId, checkInId, sent: [...sent, whole] });
    const result = await checkInNewDrink(client, {
      batchId,
      checkInId,
      draftId: draftSubject.draftId,
      log: logFields(whole),
      ...(draftSubject.details === undefined
        ? {}
        : { itemType: draftSubject.itemType, ...draftSubject.details }),
    });
    if (!result.ok) {
      // The cleared try may have made it after all: asked again next time.
      if (held?.cleared && !unanswered(result.error)) putSend(person, held);
      refuse(result.error);
      return;
    }
    if (result.data.drinksDone === 0) {
      // Over and not done: those ids would only answer the same again.
      const over = result.data.finishedAt !== null;
      if (over) putSend(person, null);
      setError({
        __typename: "ValidationError",
        code: "VALIDATION",
        reason: null,
        retryAt: null,
        message: over
          ? "This drink needs more details first. Finish it, then check in."
          : "Couldn’t check in. Try again.",
      });
      return;
    }
    const changed = {
      patch: {
        ...changedFrom(sent, whole),
        // "Now" is no time to `updateInput`, but over one that may have landed
        // it is.
        ...(whole.drankAt === null && sent.some((each) => each.drankAt !== null)
          ? { drankAt: nowIso() }
          : {}),
      },
      restaffed: restaffedFrom(sent, whole),
    };
    if (!(await saveOver(checkInId, changed))) return;
    forget();
    onOpenChange(false);
    announceDrinkLogChanged(null);
    onSaved?.({
      entryId: checkInId,
      drinkerCount: 1 + whole.companionIds.length,
      kind: "new",
      score: whole.score,
      batchId,
      placeId: whole.place?.id ?? null,
      ...takeFound(),
    });
  };

  /**
   * A drink the catalog has. Sent again after a lost answer it goes under the
   * same id, and the server answers one it knows with the row as it was
   * saved: what was changed since the last try is then saved over that.
   * `drink`: an earlier check-in from this draft made it (R-386).
   */
  const checkInKnown = async (known: LogSubject, drink?: KeptSend["drink"]) => {
    const person = owner ?? ownerNow.current;
    const held = heldSend(person);
    const before = sentBefore(person);
    const checkInId = before?.checkInId ?? logId;
    const sent = before?.sent ?? [];
    putSend(person, {
      batchId: before?.batchId ?? checkInId,
      checkInId,
      sent: [...sent, whole],
      at: clockNow(),
      ...(drink === undefined ? {} : { drink }),
    });
    const result = unwrapResult(
      (await logDrink({ id: checkInId, input: logInput(known, whole) })).data
        ?.logDrink,
      "LoggedDrinkPayload",
    );
    if (!result.ok) {
      // Refused, this try saved nothing; one before it still may have.
      if (!unanswered(result.error)) putSend(person, held);
      refuse(result.error);
      return;
    }
    const { entry, drinkerCount } = result.data;
    if (sent.length > 0) {
      const stored = draftFromEntry(readFragment(DrinkLogEntryFragment, entry));
      const changed = retryInput(sent, stored, whole, nowIso);
      if (!(await saveOver(checkInId, changed))) return;
    }
    // Sent: the draft goes (RSH-18).
    forget();
    onOpenChange(false);
    announceDrinkLogChanged(known.itemId);
    onSaved?.({
      entryId: entry.id,
      drinkerCount:
        sent.length > 0 ? 1 + whole.companionIds.length : drinkerCount,
      kind: "new",
      offers: offersFor(whole.score),
      ...(drink === undefined ? {} : { drink }),
      ...(fromAdd
        ? { score: whole.score, placeId: whole.place?.id ?? null }
        : {}),
      ...takeFound(),
    });
  };

  /** A new drink, or the one an earlier try from its draft made. */
  const saveNew = async (draftSubject: LogDraftSubject) => {
    const held = heldSend(owner ?? ownerNow.current);
    let drink: KeptSend["drink"] | null = held?.drink;
    if (drink === undefined && held?.cleared) {
      // Cleared before anyone knew whether it was saved.
      drink = await askDrink(
        client,
        draftSubject.draftId,
        new AbortController().signal,
      );
      if (drink === undefined) {
        refuse({
          __typename: "TransportError",
          code: "TRANSPORT",
          reason: null,
          retryAt: null,
          message: "Couldn’t check in. Try again.",
        });
        return;
      }
    }
    if (drink == null) return await checkInNew(draftSubject);
    await checkInKnown(
      { itemId: drink.id, itemType: drink.type, itemName: name },
      drink,
    );
  };

  const save = async () => {
    setError(null);
    if (item === null) {
      if (!isDraftSubject(subject)) return;
      setSending(true);
      await saveNew(subject).finally(() => setSending(false));
      return;
    }
    if (mode.kind === "edit") {
      const befores = [initial, ...tried.current];
      const patch = changedFrom(befores, whole);
      const restaffed =
        canEditCompanions === true && restaffedFrom(befores, whole);
      if (Object.keys(patch).length === 0 && !restaffed) {
        forget();
        onOpenChange(false);
        return;
      }
      reading.current += 1;
      setChecking(true);
      const answer = await readEntry(mode.entryId).finally(() =>
        setChecking(false),
      );
      // Not known is not "nothing changed": say so, and keep what is typed.
      if (!answer.ok) {
        setError(answer.error);
        return;
      }
      const now = answer.entry;
      if (now !== null && wouldOverwrite(befores, whole, now.draft)) {
        showNow(now, true);
        return;
      }
      tried.current = [...tried.current, whole];
      if (Object.keys(patch).length > 0) {
        const result = unwrapResult(
          (await updateDrinkLog({ id: mode.entryId, input: patch })).data
            ?.updateDrinkLog,
          "ItemCheckIn",
        );
        if (!result.ok) {
          setError(result.error);
          return;
        }
      }
      if (restaffed) {
        const result = unwrapResult(
          (
            await setCompanions({
              id: mode.entryId,
              companionIds: [...draft.companionIds],
            })
          ).data?.setDrinkLogCompanions,
          "ItemCheckIn",
        );
        if (!result.ok) {
          setError(result.error);
          return;
        }
      }
      forget();
      onOpenChange(false);
      announceDrinkLogChanged(item.itemId);
      onSaved?.({
        entryId: mode.entryId,
        drinkerCount: 1,
        kind: "edit",
        offers: offersFor(draft.score === initial.score ? null : draft.score),
      });
      return;
    }
    setSending(true);
    await checkInKnown(item).finally(() => setSending(false));
  };
  /** Null while what was changed meanwhile can't be sent. */
  const saveNow = useRef<(() => Promise<void>) | null>(null);
  saveNow.current = uploading || whenProblem !== null ? null : save;
  /** Sends it, once its draft is saved, as it is written by then. */
  const send = async () => {
    // Pressed before the answer: what isn't known by now isn't used.
    stopLooking();
    if (ready !== undefined) {
      const opening = reading.current;
      setWaiting(true);
      await ready.catch(() => undefined);
      if (opening !== reading.current) return;
      setWaiting(false);
    }
    await saveNow.current?.();
  };

  /** Something here is not saved, so it can be thrown away. */
  const written = picked !== null || draftChanged(initial, draft);
  const offline = fromAdd && !online;

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      dismissible={!saving}
      title={isNew ? "Check in" : "Edit check-in"}
      hideTitle={fromAdd}
      description={name}
      // DSA-90: from `md` the board's 560 dialog (Cellars-desktop
      // item-checkin), its buttons at the right, Cancel outlined (FR-1).
      className="md:max-w-[560px]"
      footer={
        // CROSS-LOT form-sheet footer: the quiet way out left, primary right.
        <div className="flex w-full items-center gap-3 md:justify-end">
          <Button
            variant="quiet"
            className="md:border md:border-edge-2"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {/* R-536: an edit's Discard, here so it never moves the stars. A
              new check-in's Clear all is on the stars' line (R-493). */}
          {older === null && written && !isNew && (
            <Button variant="outline" disabled={saving} onClick={clear}>
              Discard
            </Button>
          )}
          <Button
            className="min-w-0 flex-1 md:flex-none"
            disabled={
              saving || waiting || uploading || offline || whenProblem !== null
            }
            aria-busy={saving || waiting || uploading || undefined}
            onClick={() => void send()}
          >
            {(saving || waiting || uploading) && <Spinner aria-hidden />}
            {/* D20: a busy primary keeps its fill and reads the -ing verb. */}
            {uploading && !saving
              ? "Adding photo"
              : isNew
                ? saving || waiting
                  ? "Checking in"
                  : fromAdd && error !== null
                    ? "Try again"
                    : "Check in"
                : saving
                  ? "Saving"
                  : "Save"}
          </Button>
        </div>
      }
    >
      {open && offline && (
        <div role="status" className="mb-3">
          <OfflineStripView state="offline" />
        </div>
      )}
      {open && head !== undefined && (
        <CheckInHead
          title={isNew ? "Check in" : "Edit check-in"}
          name={name}
          head={head}
        />
      )}
      {open && isNew && landedAt !== null && (
        <p
          role="status"
          className="t-cap m-0 mb-3 rounded-md bg-raised p-3 text-ink"
        >
          {`${whenLabel(landedAt, new Date(clockNow()))} · Already checked in. This adds another.`}
        </p>
      )}
      {open && mode.kind === "edit" && replaced !== null && (
        <div
          role="status"
          className="mb-3 flex items-center gap-3 rounded-md bg-raised p-3"
        >
          <p className="t-body m-0 mr-auto text-ink">
            Your draft replaced what you had typed.
          </p>
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => undoTake(mode.entryId, replaced)}
          >
            Undo
          </Button>
        </div>
      )}
      {open && mode.kind === "edit" && older !== null && (
        <div
          ref={notice}
          role="status"
          className="mb-3 flex flex-col gap-3 rounded-md bg-raised p-3"
        >
          <p className="t-body m-0 text-ink">
            This check-in was changed after you wrote your draft.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => takeOlder(mode.entryId, older)}
            >
              Use my draft
            </Button>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => discardOlder(mode.entryId, older)}
            >
              Discard my draft
            </Button>
          </div>
        </div>
      )}
      {open && older === null && written && !isNew && restored && (
        <p className="t-cap m-0 pb-2 text-ink-2">Your draft</p>
      )}
      {open && isNew && (
        <p role="status" className="sr-only">
          {!written && cleared !== null ? "Cleared" : ""}
        </p>
      )}
      {open && (
        <LogDrinkForm
          key={`${turn}:${clears}`}
          clear={
            written ? (
              <Button
                variant="outline"
                className="px-3 max-[429px]:px-2 max-[345px]:w-14 max-[345px]:whitespace-normal max-[345px]:leading-tight"
                disabled={saving}
                onClick={clear}
              >
                Clear all
              </Button>
            ) : (
              cleared !== null && (
                <Button
                  variant="outline"
                  className="px-3 max-[429px]:px-2"
                  disabled={saving}
                  onClick={() => undoClear(cleared)}
                >
                  Undo
                </Button>
              )
            )
          }
          draft={whole}
          onChange={change}
          subject={subject}
          logId={logId}
          allowCompanions={isNew || canEditCompanions === true}
          isNew={isNew}
          onWhenProblem={setWhenProblem}
          photo={photo}
          photoAtHead={head?.photoUrl !== undefined && picked === null}
          fromAdd={fromAdd}
          onPickPhoto={(file) =>
            void addPhoto(photoKey, file, (chosen, signal) =>
              uploadFile(client, chosen, "check-in-photo", {
                verify: true,
                signal,
              }),
            )
          }
          onRemovePhoto={removePhoto}
          friends={friends}
          initialPhotoUrl={
            mode.kind !== "edit"
              ? null
              : newer === null
                ? (mode.photoUrl ?? null)
                : newer.photoUrl
          }
          error={error}
        />
      )}
    </ResponsiveDialog>
  );
}

/** The drink over its form: its photo, "Check in", its name and one line. */
function CheckInHead({
  title,
  name,
  head,
}: {
  title: string;
  name: string;
  head: LogDrinkHead;
}) {
  return (
    // The dialog has said the title and the name; Close sits at the right.
    <div
      aria-hidden
      data-slot="check-in-head"
      className="mb-4 flex items-center gap-4 md:pr-10"
    >
      {head.photoUrl !== undefined && (
        // biome-ignore lint/performance/noImgElement: the photo just taken, a data URL.
        <img
          src={head.photoUrl}
          alt=""
          className="size-24 shrink-0 rounded-md bg-raised object-cover"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="t-screen text-ink">{title}</span>
        <span className="t-body line-clamp-2 wrap-break-word text-ink">
          {name}
        </span>
        {head.line !== undefined && (
          <span className="t-cap truncate text-ink-2">{head.line}</span>
        )}
      </div>
    </div>
  );
}

type FormProps = {
  /** A new check-in's Clear, on the stars' line (board log-draft). */
  clear?: ReactNode;
  draft: LogDraft;
  onChange: (next: LogDraft) => void;
  subject: LogSubject | LogDraftSubject;
  logId: string;
  allowCompanions: boolean;
  /** A new log defaults to now; an edit shows the entry's own time. */
  isNew?: boolean;
  onWhenProblem?: (problem: string | null) => void;
  /** The photo picked and not sent yet: on its way, added or failed. */
  photo?: CheckInPhoto | null;
  /** The sheet's head shows it: closed, the picker's own picture isn't drawn. */
  photoAtHead?: boolean;
  /**
   * Opened from ＋: Where is as wide as its place's name, the photo's chip
   * shows it, and Where offers "Not at a place".
   */
  fromAdd?: boolean;
  onPickPhoto?: (file: File) => void;
  onRemovePhoto?: () => void;
  friends?: readonly DrinkLogFriend[];
  initialPhotoUrl: string | null;
  error: ApiFailure | null;
};

/**
 * The sheet's body, apart from the modal around it — the part a component
 * test can mount without a portal.
 */
export function LogDrinkForm({
  clear = null,
  draft,
  onChange,
  subject,
  logId,
  allowCompanions,
  isNew = true,
  onWhenProblem,
  photo = null,
  photoAtHead = false,
  fromAdd = false,
  onPickPhoto,
  onRemovePhoto,
  friends,
  initialPhotoUrl,
  error,
}: FormProps) {
  const patch = (next: Partial<LogDraft>) => onChange({ ...draft, ...next });
  // Who / When / Where / Photo: four picker buttons, one open at a time
  // (Cellars-Pour 25). A time to fix opens When by itself.
  const [shown, setShown] = useState<Picker | null>(isNew ? null : "when");
  const toggle = (picker: Picker) =>
    setShown((open) => (open === picker ? null : picker));
  const [now] = useState(() => new Date());
  const companions = draft.companionIds.length;
  // On desktop the form's end is under the fold, and so were these words.
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error !== null) problem.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const ends = (
    <>
      <PickerButton
        picker="where"
        className={fromAdd ? "flex-1" : undefined}
        shown={shown}
        onToggle={toggle}
        icon={<Place aria-hidden strokeWidth={ICON_STROKE} />}
        set={draft.place !== null}
        label="Where"
        row={{ label: "Where", value: draft.place?.name ?? "Add a place" }}
      >
        {draft.place?.name ?? "Where"}
      </PickerButton>
      <PickerButton
        picker="photo"
        shown={shown}
        onToggle={toggle}
        className={
          fromAdd ? (draft.place === null ? "flex-1" : "shrink-0") : undefined
        }
        // Beside a place on a narrow phone the picture says it.
        wordsClassName={
          fromAdd && draft.place !== null ? "max-[379px]:hidden" : undefined
        }
        icon={
          fromAdd && photo?.status === "added" ? (
            // biome-ignore lint/performance/noImgElement: the photo just taken, a data or blob URL.
            <img
              src={photo.url}
              alt=""
              className="size-6 shrink-0 rounded-[4px] object-cover"
            />
          ) : (
            <Camera aria-hidden strokeWidth={ICON_STROKE} />
          )
        }
        set={draft.photoFileId !== null}
        label="Photo"
        row={{
          label: "Photo",
          value: draft.photoFileId === null ? "Add one" : "1 photo",
        }}
      >
        {draft.photoFileId === null ? "Photo" : "1 photo"}
      </PickerButton>
    </>
  );

  return (
    <div className="flex flex-col gap-5 pb-2">
      <RatingInput
        label="This glass"
        {...(isNew ? { action: clear } : {})}
        value={draft.score}
        onChange={(score) => patch({ score })}
        // A new check-in clears the whole draft at once (Clear all).
        onClear={isNew ? undefined : () => patch({ score: null })}
      />

      <NoteAndTags
        draft={draft}
        onChange={onChange}
        subject={subject}
        logId={logId}
      />

      {/* A phone's four chips two by two; from md the board's rows (With,
          When, Where, Photo) between rules (Cellars-desktop `item-checkin`,
          DSA-90). */}
      <div
        className="grid grid-cols-2 gap-3 md:flex md:flex-col md:gap-0 md:border-rule md:border-t"
        data-slot="log-pickers"
      >
        {allowCompanions && (
          <PickerButton
            picker="who"
            shown={shown}
            onToggle={toggle}
            icon={<People aria-hidden strokeWidth={ICON_STROKE} />}
            set={companions > 0}
            label="Who"
            row={{
              label: "With",
              value:
                companions === 0
                  ? "Just me"
                  : `${companions} ${companions === 1 ? "friend" : "friends"}`,
            }}
          >
            {companions === 0 ? "Just me" : `With ${companions}`}
          </PickerButton>
        )}
        <PickerButton
          picker="when"
          shown={shown}
          onToggle={toggle}
          icon={<Schedule aria-hidden strokeWidth={ICON_STROKE} />}
          set={draft.drankAt !== null}
          label="When"
          row={{ label: "When", value: whenLabel(draft.drankAt, now) }}
        >
          {whenLabel(draft.drankAt, now)}
        </PickerButton>
        {/* One row of its own from ＋, so a place's name reads in full. */}
        {fromAdd ? (
          <div className="col-span-2 flex gap-3 md:contents">{ends}</div>
        ) : (
          ends
        )}
      </div>

      {shown === "who" && allowCompanions && (
        <CompanionPicker
          heading={null}
          preloaded={friends}
          selected={draft.companionIds}
          onToggle={(id) =>
            patch({ companionIds: toggleId(draft.companionIds, id) })
          }
        />
      )}
      {/* Mounted while closed too, so a time it cannot save still holds
          the button; it shows only when open. */}
      <div hidden={shown !== "when"}>
        <WhenPicker
          value={draft.drankAt}
          onChange={(drankAt) => patch({ drankAt })}
          allowNow={isNew}
          onProblem={onWhenProblem}
        />
      </div>
      {shown === "where" && (
        <PlacePicker
          place={draft.place}
          onChange={(place) => patch({ place })}
          {...(fromAdd ? { onNone: () => setShown(null) } : {})}
        />
      )}
      <PhotoPicker
        shown={shown === "photo"}
        atHead={photoAtHead}
        photo={photo}
        savedUrl={draft.photoFileId === null ? null : initialPhotoUrl}
        onPick={onPickPhoto}
        onRemove={onRemovePhoto}
      />

      {error !== null && (
        <div ref={problem}>
          <ApiError error={error} />
        </div>
      )}
    </div>
  );
}

type Picker = "who" | "when" | "where" | "photo";

/** One of the four: glyph and what it holds now; on (sel) once it is set. */
/**
 * A Check in chip's accessible name (H5-146): "Where: Lark" once set, but an
 * unset chip whose text is its own label is named once ("Where"), not
 * "Where: Where".
 */
export const pickerName = (label: string, value: string): string =>
  value === label ? label : `${label}: ${value}`;

function PickerButton({
  picker,
  shown,
  onToggle,
  icon,
  set,
  label,
  row,
  className,
  wordsClassName,
  children,
}: {
  picker: Picker;
  shown: Picker | null;
  onToggle: (picker: Picker) => void;
  icon: ReactNode;
  set: boolean;
  label: string;
  /** From md: the row's label at the left and its value at the right. */
  row: { label: string; value: string };
  className?: string;
  wordsClassName?: string;
  children: string;
}) {
  return (
    <Button
      variant="outline"
      aria-expanded={shown === picker}
      aria-label={pickerName(label, children)}
      onClick={() => onToggle(picker)}
      className={cn(
        "min-w-0 justify-start",
        (set || shown === picker) && "border-edge-2 bg-sel text-ink",
        // The board's row: no box, a rule under it, the value at the right.
        "md:h-auto md:min-h-13 md:rounded-none md:border-0 md:border-rule md:border-b md:bg-transparent md:px-0 md:text-ink md:hover:bg-transparent",
        className,
      )}
    >
      {icon}
      <span className={cn("min-w-0 truncate md:hidden", wordsClassName)}>
        {children}
      </span>
      <span aria-hidden className="t-body hidden flex-1 text-left md:inline">
        {row.label}
      </span>
      <span
        aria-hidden
        className="t-cap hidden min-w-0 truncate text-ink-2 md:inline"
      >
        {row.value}
      </span>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className={cn(
          "hidden text-ink-3 md:block",
          shown === picker && "rotate-90",
        )}
      />
    </Button>
  );
}

/* -------------------------------------------------------------------------- */
/* Note, suggested flavours, tags                                              */
/* -------------------------------------------------------------------------- */

function NoteAndTags({
  draft,
  onChange,
  subject,
  logId,
}: Pick<FormProps, "draft" | "onChange" | "subject" | "logId">) {
  const [adding, setAdding] = useState(false);
  const [tagText, setTagText] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<FlavourSuggestion[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  // An edit opens with a note already written: that note was the drinker's,
  // and asking about it again on every open would spend a call for nothing.
  const lastAsked = useRef<string | null>(
    draft.note.trim() === "" ? null : noteKey(draft.note),
  );
  const [suggestState, suggest] = useMutation(SuggestFlavourTagsMutation);

  const ask = async (note: string) => {
    if (!shouldSuggest(note, lastAsked.current)) return;
    lastAsked.current = noteKey(note);
    const result = unwrapResult(
      (
        await suggest({
          logId,
          note,
          itemType: subject.itemType,
          existing: [...draft.tags],
        })
      ).data?.suggestFlavourTags,
      "FlavourTagSuggestionsPayload",
    );
    if (!result.ok) {
      // Logging never waits on the AI: say why there are no chips, once.
      const outcome = aiOutcome(result.error);
      setAiNote(
        outcome.kind === "unavailable"
          ? null
          : `Flavor suggestions: ${outcome.message}`,
      );
      return;
    }
    setAiNote(null);
    setSuggestions(
      result.data.suggestions.edges.map((edge) => ({
        tag: edge.node.tag,
        evidence: edge.node.evidence,
      })),
    );
  };

  // Ask once the note has been still for a moment.
  const askRef = useRef(ask);
  askRef.current = ask;
  useEffect(() => {
    const note = draft.note;
    if (!shouldSuggest(note, lastAsked.current)) return;
    const timer = setTimeout(() => void askRef.current(note), SUGGEST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft.note]);

  const shown = openSuggestions(suggestions, draft.tags, dismissed);

  const add = (raw: string) => {
    const result = addTag(draft.tags, raw);
    setTagError(result.ok ? null : result.message);
    if (result.tags !== draft.tags) onChange({ ...draft, tags: result.tags });
    return result.ok;
  };

  // ITM-71: no labels and no hint: the note's placeholder asks, and the
  // flavours are chips with "Add flavor" as the last one.
  return (
    <section className="flex flex-col gap-3">
      {/* The board's "Note" over the field, from md (DSA-90). */}
      <span aria-hidden className="t-cap -mb-1.5 hidden text-ink-2 md:block">
        Note
      </span>
      <Textarea
        aria-label="Tasting note"
        value={draft.note}
        maxLength={MAX_CHECK_IN_NOTE_LENGTH}
        rows={3}
        placeholder="What did you notice?"
        onChange={(event) => onChange({ ...draft, note: event.target.value })}
        onBlur={() => void ask(draft.note)}
      />
      {/* PEOPLE-7 (L10): what `canSeeCheckInDetails` lets a friend read. */}
      <p className="t-cap m-0 -mt-1.5 text-ink-2">
        Friends see this, its place and who was there
      </p>

      {suggestState.fetching && (
        <p className="t-cap flex items-center gap-2 text-ai" role="status">
          <Spinner aria-hidden className="size-3.5" />
          Finding the flavors in your note…
        </p>
      )}

      {shown.length > 0 && (
        <AIDraftField source="suggested" drafted>
          <div className="flex flex-col gap-2 pt-6">
            <p className="t-cap text-ink-3" id={`${logId}-suggested`}>
              From your note — tap to add
            </p>
            <ul
              aria-labelledby={`${logId}-suggested`}
              className="flex flex-wrap gap-2"
            >
              {shown.map((suggestion) => (
                <li key={suggestion.tag}>
                  <button
                    type="button"
                    data-slot="suggested-tag"
                    onClick={() => {
                      feedback("tick");
                      add(suggestion.tag);
                    }}
                    aria-label={
                      // H-4: a tag with no quote names no source.
                      suggestion.evidence.trim() === ""
                        ? `Add ${suggestion.tag}`
                        : `Add ${suggestion.tag} (from “${suggestion.evidence}”)`
                    }
                    className="relative inline-flex h-9 items-center gap-1 rounded-full border border-edge border-dashed bg-raised px-3 t-cap font-medium text-ink transition-transform duration-(--ca-dur-micro) ease-standard after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] active:scale-97 motion-reduce:active:scale-100"
                  >
                    <Add aria-hidden className="size-3.5" />
                    {suggestion.tag}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    feedback("press");
                    setDismissed((current) => [
                      ...current,
                      ...shown.map((suggestion) => suggestion.tag),
                    ]);
                  }}
                  className="relative inline-flex h-9 items-center px-2 t-cap text-ink-3 underline-offset-2 after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] hover:underline"
                >
                  Not these
                </button>
              </li>
            </ul>
          </div>
        </AIDraftField>
      )}
      {aiNote !== null && <p className="t-cap text-ink-3">{aiNote}</p>}

      <fieldset
        aria-label="Your flavors"
        className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0"
      >
        {draft.tags.map((tag) => (
          <span
            key={tag}
            data-slot="flavour-tag"
            className="t-cap inline-flex h-11 items-center gap-1 rounded-md border border-edge-2 bg-sel pr-1 pl-3 text-ink"
          >
            {tag}
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={() => {
                feedback("press");
                onChange({ ...draft, tags: removeTag(draft.tags, tag) });
              }}
              className="relative inline-flex size-8 items-center justify-center rounded-sm text-ink-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Close aria-hidden className="size-3.5" />
            </button>
          </span>
        ))}
        {adding ? (
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              if (add(tagText)) setTagText("");
            }}
          >
            <Input
              aria-label="Add flavor"
              autoFocus
              value={tagText}
              onChange={(event) => setTagText(event.target.value)}
              onBlur={() => {
                if (tagText.trim() !== "" && add(tagText)) setTagText("");
                setAdding(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setTagText("");
                  setAdding(false);
                }
              }}
              placeholder="A flavor"
              autoComplete="off"
              enterKeyHint="done"
              className="h-11 w-40"
            />
          </form>
        ) : (
          <Button
            variant="outline"
            onClick={() => {
              feedback("press");
              setTagError(null);
              setAdding(true);
            }}
          >
            <Add aria-hidden />
            Add flavor
          </Button>
        )}
      </fieldset>
      {tagError !== null && (
        <p role="alert" className="t-cap text-danger">
          {tagError}
        </p>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Where                                                                       */
/* -------------------------------------------------------------------------- */

function PlacePicker({
  place,
  onChange,
  onNone,
}: {
  place: LogDraft["place"];
  onChange: (place: LogDraft["place"]) => void;
  /** "Not at a place", as the last row before a search. */
  onNone?: () => void;
}) {
  const ids = useId();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () => setQuery(text.trim()),
      PLACE_SEARCH_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [text]);

  const [{ data, fetching, error }] = useQuery({
    query: DrinkLogPlacePickerQuery,
    variables: { query, first: 5 },
    pause: place !== null || query.length < 2,
  });
  const result = unwrapResult(data?.placeSearch, "PlaceSearchConnection");
  const hits = result.ok
    ? result.data.edges.map((edge) => ({
        id: edge.node.place.id,
        name: edge.node.place.displayName ?? edge.node.place.name,
        locality: edge.node.place.locality,
      }))
    : [];

  return (
    <section className="flex flex-col gap-2" aria-labelledby={`${ids}-where`}>
      <label
        id={`${ids}-where`}
        htmlFor={`${ids}-where-input`}
        className="t-cap font-semibold"
      >
        Where
      </label>
      {place !== null ? (
        <div className="flex min-h-11 items-center gap-3 rounded-md bg-raised pr-1 pl-3">
          <Place aria-hidden className="size-4 text-ink-2" />
          <span className="t-body min-w-0 flex-1 truncate">{place.name}</span>
          <IconButton
            aria-label={`Remove ${place.name}`}
            variant="ghost"
            onClick={() => onChange(null)}
          >
            <Close aria-hidden />
          </IconButton>
        </div>
      ) : (
        <>
          <Input
            id={`${ids}-where-input`}
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="A bar, a restaurant, a shop…"
            autoComplete="off"
            className="h-11"
          />
          {fetching && query.length >= 2 && (
            <p className="t-cap text-ink-3" role="status">
              Searching places…
            </p>
          )}
          {!fetching &&
            query.length >= 2 &&
            (error !== undefined || (data !== undefined && !result.ok)) && (
              <p className="t-cap text-ink-3">
                Place search isn't available right now. You can log without a
                place.
              </p>
            )}
          {!fetching && query.length >= 2 && result.ok && hits.length === 0 && (
            <p className="t-cap text-ink-3">No places match “{query}”.</p>
          )}
          {query.length < 2 && (
            <NearPlaces
              onPick={(near) => {
                onChange(near);
                setText("");
              }}
            />
          )}
          {query.length < 2 && onNone !== undefined && (
            <Button
              variant="outline"
              className="self-start"
              onClick={() => {
                feedback("press");
                onNone();
              }}
            >
              Not at a place
            </Button>
          )}
          {hits.length > 0 && (
            <ul
              aria-label="Places"
              className="flex flex-col divide-y divide-edge overflow-hidden rounded-md bg-raised"
            >
              {hits.map((hit) => (
                <PlaceChoice
                  key={hit.id}
                  name={hit.name}
                  detail={hit.locality}
                  onPick={() => {
                    onChange({ id: hit.id, name: hit.name });
                    setText("");
                  }}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/** One place to tap in Where: its name over a quiet second line. */
function PlaceChoice({
  name,
  detail,
  onPick,
}: {
  name: string;
  detail: string | null;
  onPick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          feedback("tick");
          onPick();
        }}
        className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left active:bg-sel"
      >
        <Place aria-hidden className="size-4 shrink-0 text-ink-3" />
        <span className="flex min-w-0 flex-col">
          <span className="t-body truncate">{name}</span>
          {detail !== null && (
            <span className="t-cap text-ink-3 truncate">{detail}</span>
          )}
        </span>
      </button>
    </li>
  );
}

/** How many places Where offers before anything is typed. */
const NEAR_CHOICES = 5;

/**
 * FRESH-37: before a search, Where offers the place picked in Home's "Where
 * are you?" sheet, then the ones near you (Home's own read). It only offers:
 * friends see a check-in's place, so none is filled in for you. The browser
 * is asked for your location only from the button.
 */
function NearPlaces({
  onPick,
}: {
  onPick: (place: { id: string; name: string }) => void;
}) {
  const geo = useGeolocation();
  const pick = useWherePick();
  const [units] = useUnits();
  const at = geo.location;
  const [{ data }] = useQuery({
    query: HomeNearbyPlacesQuery,
    variables: {
      location: { lat: at?.latitude ?? 0, lng: at?.longitude ?? 0 },
      categories: null,
      limit: NEAR_READ,
      first: NEAR_READ,
    },
    pause: at === null,
  });
  const picked = pick?.kind === "place" ? pick : null;
  const near = nearbyPlacesFromNodes(
    data?.me?.nearbyPlaces.edges.map((edge) => edge.node) ?? [],
  )
    .filter((place) => place.id !== picked?.id)
    .slice(0, NEAR_CHOICES);

  return (
    <>
      {(picked !== null || near.length > 0) && (
        <ul
          aria-label="Places near you"
          className="flex flex-col divide-y divide-edge overflow-hidden rounded-md bg-raised"
        >
          {picked !== null && (
            <PlaceChoice
              name={picked.name}
              detail="Where you said you are"
              onPick={() => onPick({ id: picked.id, name: picked.name })}
            />
          )}
          {near.map((place) => (
            <PlaceChoice
              key={place.id}
              name={place.name}
              detail={[
                formatCategoryName(place.primaryCategory),
                formatMetres(place.distanceMeters, units),
              ]
                .filter((part) => part !== "")
                .join(" · ")}
              onPick={() => onPick({ id: place.id, name: place.name })}
            />
          ))}
        </ul>
      )}
      {at === null && locationPrePromptVisible(geo) && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            feedback("press");
            geo.request();
          }}
        >
          <MyLocation aria-hidden />
          Show places near you
        </Button>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Photo                                                                       */
/* -------------------------------------------------------------------------- */

/** Drawn when its chip is open, or when it has something to show. */
function PhotoPicker({
  shown: opened,
  atHead,
  photo,
  savedUrl,
  onPick,
  onRemove,
}: {
  shown: boolean;
  /** Drawn over the form already. */
  atHead: boolean;
  photo: CheckInPhoto | null;
  /** The picture of the photo the check-in already has. */
  savedUrl: string | null;
  onPick?: (file: File) => void;
  onRemove?: () => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const busy = photo?.status === "uploading";
  const shown = photo?.status === "added" ? photo.url : savedUrl;

  // The dialog's edge falls just above these: Remove, and what went wrong.
  const section = useRef<HTMLElement>(null);
  const status = photo?.status;
  useEffect(() => {
    if (status === "uploading" || status === "failed") {
      section.current?.scrollIntoView({ block: "nearest" });
    }
  }, [status]);

  if (!opened && (atHead || (photo === null && shown === null))) return null;

  return (
    <section ref={section} className="flex flex-col gap-2">
      <h3 className="t-cap font-semibold">Photo</h3>
      {shown !== null ? (
        <div className="relative w-28 overflow-hidden rounded-md bg-raised">
          {/* biome-ignore lint/performance/noImgElement: a local blob preview, not a remote image next/image could optimise */}
          <img
            src={shown}
            alt="What you drank"
            className="aspect-[3/4] w-full object-cover"
          />
          <IconButton
            aria-label="Remove photo"
            variant="secondary"
            size="sm"
            className="absolute top-1 right-1"
            onClick={() => {
              feedback("press");
              onRemove?.();
            }}
          >
            <Close aria-hidden />
          </IconButton>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          {/* One button for both, so removing keeps the focus on it (VJ-3). */}
          <Button
            variant="outline"
            onClick={() => {
              if (!busy) {
                input.current?.click();
                return;
              }
              feedback("press");
              onRemove?.();
            }}
          >
            {busy ? <Close aria-hidden /> : <Camera aria-hidden />}
            {busy ? "Remove photo" : "Add a photo"}
          </Button>
          {busy && (
            <p role="status" className="t-cap m-0 flex items-center gap-2">
              <Spinner aria-hidden />
              Adding photo
            </p>
          )}
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) onPick?.(file);
        }}
      />
      {photo?.status === "failed" && (
        <p role="alert" className="t-cap text-danger">
          {photo.words}
        </p>
      )}
    </section>
  );
}
