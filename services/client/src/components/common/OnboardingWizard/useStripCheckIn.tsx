"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useClient, useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { FRESH_MS } from "@/components/capture/sure-place";
import { askAgain } from "@/components/capture/where";
import { keepCode } from "@/components/capture/which-one/unsaved";
import type { KeptSend } from "@/components/drink-log/kept-draft";
import {
  LogDrinkSheet,
  type LogDrinkSheetProps,
} from "@/components/drink-log/LogDrinkSheet";
import { isDraftSubject, whenOf } from "@/components/drink-log/log-draft";
import { announceDrinkLogChanged } from "@/components/drink-log/log-events";
import { DeleteDrinkLogMutation } from "@/components/drink-log/queries";
import {
  type FoundCheckIn,
  foundFrom,
  readSent,
} from "@/components/drink-log/sent-check-in";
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
import { within } from "./draft-bottles";
import type { VisitEntry } from "./ItemOnboarding";
import { SaveDraftMutation } from "./queries";
import {
  afterUndoneCheckIn,
  subjectOf,
  undoCheckIn,
  withoutDraft,
} from "./strip-answers";

type Saved = Parameters<NonNullable<LogDrinkSheetProps["onSaved"]>>[0];

type Landed = Pick<
  Saved,
  "entryId" | "score" | "offers" | "batchId" | "drink" | "placeId"
>;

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

/** A check-in sent whose answer never came, and what lets go of its look. */
type Lost = {
  readonly checking: Checking;
  readonly send: KeptSend;
  readonly forget: () => void;
  stop: () => void;
};

/** How long a refused Add waits to hear that it is checked in. */
const LOOK_MS = 5_000;

/** Whether the strip says this check-in already. */
const isSaid = (said: VisitEntry["checkIn"], entryId: string): boolean =>
  said !== undefined && (said.entryId === entryId || isSaid(said.was, entryId));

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
    defaultWhen: whenOf(takenAt),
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
  code,
  typed,
}: VisitEntry): Partial<VisitEntry> => ({
  ...(name === undefined ? {} : { name }),
  ...(maker === undefined ? {} : { maker }),
  ...(meta === undefined ? {} : { meta }),
  ...(itemType === undefined ? {} : { itemType }),
  ...(item === undefined ? {} : { item }),
  ...(defaults === undefined ? {} : { defaults }),
  ...(details === undefined ? {} : { details }),
  ...(code === undefined ? {} : { code }),
  ...(typed === undefined ? {} : { typed }),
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
  onFoundIn,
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
  /** As `onCheckedIn`, heard of later: something else may be up by then. */
  onFoundIn: (entry: VisitEntry) => void;
}) {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, openItem] = useMutation(OpenCellarItemMutation);
  const [, updateItem] = useMutation(UpdateCellarItemMutation);
  const [, remove] = useMutation(DeleteDrinkLogMutation);
  const [, reopen] = useMutation(ReopenDraftMutation);
  const [, save] = useMutation(SaveDraftMutation);
  const [checking, setChecking] = useState<Checking | null>(null);
  const [open, setOpen] = useState(false);
  const lost = useRef(new Map<string, Lost>());

  const checkIn = useCallback(
    (entry: VisitEntry) => {
      if (entry.busy || entryNow(entry.id)?.busy) return;
      const subject = subjectOf(entry);
      if (subject === null) return;
      const { photo, fileId, saved } = entry;
      // The sheet asks for itself.
      lost.current.get(entry.id)?.stop();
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

  /** One it sent, or found to be saved: what the strip says of it now. */
  const landed = (
    { defaultPlace }: Checking,
    entry: VisitEntry,
    { entryId, score, offers, batchId, drink, placeId }: Landed,
  ): VisitEntry => {
    const made = {
      entryId,
      score: score ?? null,
      rating: offers?.rating ?? null,
      sealed: offers?.sealed ?? null,
      ...(batchId === undefined ? {} : { batchId }),
      placed: defaultPlace != null && placeId === defaultPlace.id,
      ...(entry.checkIn === undefined ? {} : { was: entry.checkIn }),
    };
    if (entry.checkIn !== undefined) {
      return {
        ...entry,
        ...(drink === undefined ? {} : { item: drink }),
        checkIn: made,
      };
    }
    if (entry.status === "added") {
      return {
        ...entry,
        checkIn: made,
        bottle: withoutDraft(entry.bottle),
        bottleWas: entry.bottle,
      };
    }
    if (!entry.closed) {
      // R-469: what was checked in may be a drink the catalog had: picked, or
      // what its new drink was filed as, which its draft says.
      const picked =
        batchId === undefined && drink === undefined ? entry.item : undefined;
      void keepCode(client, {
        ...(picked === undefined
          ? { onboardingId: entry.id }
          : {
              item: picked,
              ...(entry.noDraft === true ? {} : { onboardingId: entry.id }),
            }),
        ...(entry.code === undefined ? {} : { code: entry.code }),
        ...(entry.typed === undefined ? {} : { typed: entry.typed }),
      });
    }
    if (drink !== undefined && batchId === undefined) {
      // Its first check-in made the drink and finished the draft. Undo takes
      // back this one only.
      return {
        ...entry,
        item: drink,
        noDraft: true,
        status: "checked",
        closed: true,
        checkIn: made,
      };
    }
    // A new drink's check-in finished its draft itself.
    if (batchId === undefined && entry.noDraft !== true && !entry.closed) {
      void sendClose(client, entry.id);
    }
    return { ...entry, status: "checked", closed: true, checkIn: made };
  };
  // What happened to it while the sheet was up stays.
  const nowOf = ({ entry }: Checking): VisitEntry => ({
    ...entry,
    ...entryNow(entry.id),
    ...drinkOf(entry),
  });

  const onSaved = ({ earlier, ...saved }: Saved) => {
    if (checking === null) return;
    const entry = nowOf(checking);
    refresh();
    onCheckedIn(
      landed(
        checking,
        earlier === undefined ? entry : landed(checking, entry, earlier),
        saved,
      ),
    );
  };

  // R-443: the sheet was closed on a try whose answer was lost. It is asked
  // after, and one that was saved answers for the photo as if it was heard.
  const onFound = (of: Checking, found: FoundCheckIn) => {
    const entry = nowOf(of);
    if (isSaid(entry.checkIn, found.entryId)) return;
    refresh();
    announceDrinkLogChanged(entry.item?.id ?? null);
    onFoundIn(landed(of, entry, found));
  };
  /** "off": let go of, for a newer look or the sheet. */
  const look = async (
    of: Lost,
  ): Promise<FoundCheckIn | null | undefined | "off"> => {
    of.stop();
    const asked = new AbortController();
    of.stop = () => asked.abort();
    const read = await readSent(
      client,
      of.checking.subject,
      of.send.checkInId,
      asked.signal,
    );
    const { id } = of.checking.entry;
    if (asked.signal.aborted || lost.current.get(id) !== of) return "off";
    if (read === undefined) return undefined;
    const found = foundFrom(of.checking.subject, of.send, read);
    if (found !== null) {
      lost.current.delete(id);
      of.forget();
      latest.current.onFound(of.checking, found);
    }
    return found;
  };
  const latest = useRef({ look, onFound });
  latest.current = { look, onFound };
  /** Until it is known. Not there yet, it may still be on its way: once more. */
  const keepLooking = useCallback((of: Lost, again = true) => {
    void latest.current.look(of).then((found) => {
      if (found === undefined || (found === null && again)) {
        of.stop = askAgain(() => keepLooking(of, found === undefined));
      }
    });
  }, []);
  // Put away, the page asks nothing; back on it, it asks again.
  useEffect(() => {
    const all = lost.current;
    for (const of of all.values()) keepLooking(of);
    return () => {
      for (const of of all.values()) of.stop();
    };
  }, [keepLooking]);
  /** Whether it turns out to be checked in already; the strip then says so. */
  const foundIn = useCallback(async (id: string): Promise<boolean> => {
    const of = lost.current.get(id);
    if (of === undefined) return false;
    const found = await within(latest.current.look(of), LOOK_MS);
    return found != null && found !== "off";
  }, []);

  const undo = useCallback(
    async (entry: VisitEntry) => {
      if (entry.busy) return;
      replaceEntry(entry.id, (now) => ({ ...now, busy: true }));
      try {
        const undone = await undoCheckIn(
          client,
          { remove, reopen, save },
          entry,
        );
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
    [client, remove, reopen, save, refresh, replaceEntry],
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
        onSaved={(saved) => {
          lost.current.delete(checking.entry.id);
          onSaved(saved);
        }}
        onLost={(send, forget) => {
          const of: Lost = { checking, send, forget, stop: () => {} };
          lost.current.set(checking.entry.id, of);
          keepLooking(of);
        }}
        onFound={(found) => {
          lost.current.delete(checking.entry.id);
          onFound(checking, found);
        }}
      />
    );
  return { checkIn, undo, openIt, rate, foundIn, sheet };
}
