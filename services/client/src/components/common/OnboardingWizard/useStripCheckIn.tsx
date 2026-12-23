"use client";

import { useCallback, useState } from "react";
import { useClient, useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { FRESH_MS } from "@/components/capture/sure-place";
import {
  LogDrinkSheet,
  type LogDrinkSheetProps,
} from "@/components/drink-log/LogDrinkSheet";
import { isDraftSubject } from "@/components/drink-log/log-draft";
import { announceDrinkLogChanged } from "@/components/drink-log/log-events";
import { DeleteDrinkLogMutation } from "@/components/drink-log/queries";
import { openBottle } from "@/components/item/parts/item-writes";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import {
  OpenCellarItemMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { AddItemReviewMutation, ReopenDraftMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { sendClose } from "./actors/closeOnboarding";
import type { VisitEntry } from "./ItemOnboarding";
import {
  afterUndoneCheckIn,
  subjectOf,
  undoCheckIn,
  withoutDraft,
} from "./strip-answers";

type Saved = Parameters<NonNullable<LogDrinkSheetProps["onSaved"]>>[0];

/** What the sheet is up for, as it was when it opened. */
type Checking = Pick<
  LogDrinkSheetProps,
  | "subject"
  | "head"
  | "startPhoto"
  | "defaultPlace"
  | "defaultWhen"
  | "keepAs"
  | "ready"
> & {
  entry: VisitEntry;
};

/** A photo younger than this is of a drink you have "Now". */
const NOW_MS = 60 * 60 * 1000;

/**
 * Where and when the check-in starts: the photo's own. The place you are at
 * now is only a typed drink's, or a photo's just taken, before the place had
 * a name. A draft finished later never takes it.
 */
const momentOf = (
  { shot, photo, later }: VisitEntry,
  here: { id: string; name: string } | undefined,
): Pick<Checking, "defaultPlace" | "defaultWhen"> => {
  const takenAt = shot?.photoTakenAt;
  const age = takenAt === undefined ? null : clockNow() - Date.parse(takenAt);
  const isHere =
    later !== true && (photo === undefined || (age !== null && age < FRESH_MS));
  const place = shot?.place ?? (isHere ? here : undefined);
  return {
    defaultPlace:
      place === undefined ? null : { id: place.id, name: place.name },
    defaultWhen:
      takenAt !== undefined && age !== null && age >= NOW_MS ? takenAt : null,
  };
};

/** What was checked in, over the entry as it has become since. */
const drinkOf = ({
  name,
  maker,
  meta,
  itemType,
  item,
  defaults,
  details,
}: VisitEntry): Partial<VisitEntry> => ({
  ...(name === undefined ? {} : { name }),
  ...(maker === undefined ? {} : { maker }),
  ...(meta === undefined ? {} : { meta }),
  ...(itemType === undefined ? {} : { itemType }),
  ...(item === undefined ? {} : { item }),
  ...(defaults === undefined ? {} : { defaults }),
  ...(details === undefined ? {} : { details }),
});

/** What Undo leaves as it is, said once it is done. */
const leftOver = (entry: VisitEntry, listed: boolean): string | null => {
  const left = [
    ...(entry.rated === true ? ["Your rating stays."] : []),
    ...(entry.opened === true ? ["The bottle is still open."] : []),
    ...(listed ? [] : ["It isn’t back on To finish."]),
  ];
  return left.length === 0 ? null : ["Check-in taken back.", ...left].join(" ");
};

/**
 * Check in from ＋ (Check-in-from-add): the one sheet, over the camera or
 * over what asked, and what the strip says of it after. Nothing changes
 * until the sheet is sent.
 */
export function useStripCheckIn({
  replaceEntry,
  entryNow,
  contextPlace,
  onCheckedIn,
}: {
  replaceEntry: (
    id: string,
    next: (entry: VisitEntry) => VisitEntry | null,
  ) => void;
  /** The entry as the strip has it now, if it is there. */
  entryNow: (id: string) => VisitEntry | undefined;
  contextPlace?: { id: string; name: string };
  /** `entry` as the strip shows it now, whether or not it was there. */
  onCheckedIn: (entry: VisitEntry) => void;
}) {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, openItem] = useMutation(OpenCellarItemMutation);
  const [, updateItem] = useMutation(UpdateCellarItemMutation);
  const [, remove] = useMutation(DeleteDrinkLogMutation);
  const [, reopen] = useMutation(ReopenDraftMutation);
  const [checking, setChecking] = useState<Checking | null>(null);
  const [open, setOpen] = useState(false);

  const checkIn = useCallback(
    (entry: VisitEntry) => {
      if (entry.busy || entryNow(entry.id)?.busy) return;
      const subject = subjectOf(entry);
      if (subject === null) return;
      const { photo, fileId, saved } = entry;
      const line =
        "draftId" in subject ? "New to the catalog" : (entry.meta ?? "");
      setChecking({
        entry,
        subject,
        head: {
          ...(photo === undefined ? {} : { photoUrl: photo }),
          ...(line === "" ? {} : { line }),
        },
        startPhoto:
          photo === undefined || fileId === undefined
            ? null
            : { fileId, url: photo },
        ...momentOf(entry, contextPlace),
        // Two photos of one drink are two check-ins, and so are two drinks
        // picked for one photo.
        ...(isDraftSubject(subject)
          ? {}
          : { keepAs: `${entry.id}:${subject.itemId}` }),
        // C11: its draft first, so the check-in finds it.
        ...(saved === undefined ? {} : { ready: saved }),
      });
      setOpen(true);
    },
    [contextPlace, entryNow],
  );

  const onSaved = ({
    entryId,
    score,
    offers,
    batchId,
    drink,
    placeId,
  }: Saved) => {
    if (checking === null) return;
    const { entry: opened, defaultPlace } = checking;
    // What happened to it while the sheet was up stays.
    const entry = { ...opened, ...entryNow(opened.id), ...drinkOf(opened) };
    const made = {
      entryId,
      score: score ?? null,
      rating: offers?.rating ?? null,
      sealed: offers?.sealed ?? null,
      ...(batchId === undefined ? {} : { batchId }),
      placed: defaultPlace != null && placeId === defaultPlace.id,
    };
    refresh();
    if (entry.status === "added") {
      onCheckedIn({
        ...entry,
        checkIn: made,
        bottle: withoutDraft(entry.bottle),
        bottleWas: entry.bottle,
      });
      return;
    }
    if (drink !== undefined) {
      // Its first check-in made the drink and finished the draft. Undo takes
      // back this one only.
      onCheckedIn({
        ...entry,
        item: drink,
        noDraft: true,
        status: "checked",
        closed: true,
        checkIn: made,
      });
      return;
    }
    // A new drink's check-in finished its draft itself.
    if (batchId === undefined && entry.noDraft !== true && !entry.closed) {
      void sendClose(client, entry.id);
    }
    onCheckedIn({ ...entry, status: "checked", closed: true, checkIn: made });
  };

  const undo = useCallback(
    async (entry: VisitEntry) => {
      if (entry.busy) return;
      replaceEntry(entry.id, (now) => ({ ...now, busy: true }));
      try {
        const undone = await undoCheckIn(client, { remove, reopen }, entry);
        announceDrinkLogChanged(entry.item?.id ?? null);
        refresh();
        feedback("success");
        replaceEntry(entry.id, (now) => afterUndoneCheckIn(now, undone));
        const words = leftOver(entry, undone.draft !== "closed");
        if (words !== null) notify(words);
      } catch (error) {
        feedback("refuse");
        replaceEntry(entry.id, (now) => ({ ...now, busy: false }));
        notify(
          error instanceof Error ? error.message : "You’re still checked in.",
          { tone: "error" },
        );
      }
    },
    [client, remove, reopen, refresh, replaceEntry],
  );

  /** One of the two things a check-in offers, done from the line itself. */
  const accept = async (
    entry: VisitEntry,
    act: () => Promise<boolean>,
    done: (entry: VisitEntry) => VisitEntry,
    refused: string,
  ) => {
    if (entry.busy) return;
    replaceEntry(entry.id, (now) => ({ ...now, busy: true }));
    const ok = await act().catch(() => false);
    feedback(ok ? "success" : "refuse");
    replaceEntry(entry.id, (now) => ({
      ...(ok ? done(now) : now),
      busy: false,
    }));
    if (ok) refresh();
    else notify(refused, { tone: "error" });
  };

  const openIt = (entry: VisitEntry) => {
    const sealed = entry.checkIn?.sealed;
    if (sealed == null) return;
    void accept(
      entry,
      async () =>
        (
          await openBottle(
            { open: openItem, update: updateItem },
            { ...sealed, isOwner: true, openAt: null, emptyAt: null },
          )
        ).ok,
      ({ checkIn: was, ...now }) => ({
        ...now,
        opened: true,
        ...(was === undefined ? {} : { checkIn: { ...was, sealed: null } }),
      }),
      "Couldn’t open it. Try again.",
    );
  };

  const rate = (entry: VisitEntry) => {
    const rating = entry.checkIn?.rating;
    if (rating == null) return;
    void accept(
      entry,
      async () =>
        unwrapResult(
          (
            await addReview({
              itemId: rating.itemId,
              type: rating.type,
              input: { reviewId: crypto.randomUUID(), score: rating.score },
            })
          ).data?.addItemReview,
          "ItemReview",
        ).ok,
      ({ checkIn: was, ...now }) => ({
        ...now,
        rated: true,
        ...(was === undefined ? {} : { checkIn: { ...was, rating: null } }),
      }),
      "Couldn’t save your rating. Try again.",
    );
  };

  const sheet =
    checking === null ? null : (
      <LogDrinkSheet
        key={checking.entry.id}
        open={open}
        onOpenChange={setOpen}
        subject={checking.subject}
        head={checking.head}
        startPhoto={checking.startPhoto}
        defaultPlace={checking.defaultPlace}
        defaultWhen={checking.defaultWhen}
        keepAs={checking.keepAs}
        ready={checking.ready}
        onSaved={onSaved}
      />
    );
  return { checkIn, undo, openIt, rate, sheet };
}
