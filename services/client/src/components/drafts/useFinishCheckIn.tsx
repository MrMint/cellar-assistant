"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useClient } from "urql";
import { settleCheckedIn } from "@/components/capture/batch/registry";
import { askAgain } from "@/components/capture/where";
import type { WhichOneRow } from "@/components/capture/which-one/which-one-rows";
import {
  LogDrinkSheet,
  type LogDrinkSheetProps,
} from "@/components/drink-log/LogDrinkSheet";
import { whenOf } from "@/components/drink-log/log-draft";
import {
  type FoundCheckIn,
  foundFrom,
  readSent,
} from "@/components/drink-log/sent-check-in";
import type { DraftRow, FinishPlan } from "./needs";

type Row = DraftRow & { imageUrl?: string | null };
type Checking = Pick<
  LogDrinkSheetProps,
  | "subject"
  | "head"
  | "startPhoto"
  | "defaultPlace"
  | "defaultWhen"
  | "keepAs"
  | "ready"
> & { readonly row: Row; readonly known?: KnownDrink };

/** The catalog's drink it was said to be. */
type KnownDrink = Pick<WhichOneRow["item"], "id" | "type">;

/** What Undo takes back: the drink with its check-in, or the check-in. */
export type FinishedCheckIn = Pick<FoundCheckIn, "entryId" | "batchId">;

/**
 * LB31: Check in on To finish, for a drink left waiting at a bar. The one
 * check-in sheet, over what asked, with the photo's place and time; sent, it
 * finishes the draft as ＋ does (`checkInNewDrink`). One "Is this it?" named is
 * checked in as that drink (R-510), and its draft is the caller's to close.
 */
export function useFinishCheckIn(
  say: (row: Row, made: FinishedCheckIn, known?: KnownDrink) => void,
): {
  readonly checkIn: (
    row: Row,
    plan: FinishPlan,
    /** The draft's saves on their way: sending waits for them. */
    ready: Promise<unknown>,
  ) => void;
  readonly checkInKnown: (row: Row, drink: WhichOneRow) => void;
  /** It is up, over what asked. */
  readonly up: boolean;
  readonly sheet: ReactNode;
} {
  const client = useClient();
  const [checking, setChecking] = useState<Checking | null>(null);
  const [open, setOpen] = useState(false);
  const onCheckedIn: typeof say = (row, ...made) => {
    settleCheckedIn(row.draft.id);
    say(row, ...made);
  };
  const told = useRef(onCheckedIn);
  told.current = onCheckedIn;
  /** What lets go of each draft's look for a check-in not heard of. */
  const looks = useRef(new Map<string, () => void>());
  const letGo = useCallback((id: string) => {
    looks.current.get(id)?.();
    looks.current.delete(id);
  }, []);
  useEffect(() => {
    const all = looks.current;
    return () => {
      for (const stop of all.values()) stop();
      all.clear();
    };
  }, []);

  /** R-443: closed on a lost answer, it is asked after until it is known. */
  const look = (
    of: Checking,
    send: Parameters<NonNullable<LogDrinkSheetProps["onLost"]>>[0],
    forget: () => void,
    again = true,
  ) => {
    const { id } = of.row.draft;
    letGo(id);
    const asked = new AbortController();
    looks.current.set(id, () => asked.abort());
    void readSent(client, of.subject, send.checkInId, asked.signal).then(
      (read) => {
        if (asked.signal.aborted) return;
        const found =
          read === undefined ? undefined : foundFrom(of.subject, send, read);
        if (found != null) {
          letGo(id);
          forget();
          told.current(of.row, found, of.known);
        } else if (found === undefined || again) {
          // Not there yet, it may still be on its way: once more.
          looks.current.set(
            id,
            askAgain(() => look(of, send, forget, found === undefined)),
          );
        }
      },
    );
  };

  const show = (
    row: Row,
    line: string,
    asks: Pick<Checking, "subject" | "known" | "keepAs" | "ready">,
  ) => {
    const { draft, imageUrl } = row;
    letGo(draft.id);
    setChecking({
      row,
      head: {
        ...(line === "" ? {} : { line }),
        ...(imageUrl ? { photoUrl: imageUrl } : {}),
      },
      startPhoto:
        imageUrl && draft.imageId !== null
          ? { fileId: draft.imageId, url: imageUrl }
          : null,
      defaultPlace: draft.place ?? null,
      defaultWhen: whenOf(draft.photoTakenAt),
      ...asks,
    });
    setOpen(true);
  };

  return {
    checkIn: (row, { save }, ready) => {
      const { draft } = row;
      show(row, "New to the catalog", {
        subject: {
          draftId: draft.id,
          name: save.fields.name ?? row.title,
          itemType: draft.itemType,
          details: {
            fields: { ...save.fields, noneOfThese: false },
            confirmedFields: save.confirmedFields,
            vintageAnswer: save.vintageAnswer,
          },
        },
        ready,
      });
    },
    checkInKnown: (row, { item, meta }) =>
      show(row, meta, {
        subject: {
          itemType: item.type,
          itemId: item.id,
          itemName: item.name,
          bottle: null,
        },
        known: { id: item.id, type: item.type },
        // Two photos of one drink are two check-ins.
        keepAs: `${row.draft.id}:${item.id}`,
      }),
    up: open,
    sheet:
      checking === null ? null : (
        <LogDrinkSheet
          key={checking.keepAs ?? checking.row.draft.id}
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
            letGo(checking.row.draft.id);
            onCheckedIn(checking.row, saved, checking.known);
          }}
          onLost={(send, forget) => look(checking, send, forget)}
          onFound={(found) => {
            letGo(checking.row.draft.id);
            onCheckedIn(checking.row, found, checking.known);
          }}
        />
      ),
  };
}
