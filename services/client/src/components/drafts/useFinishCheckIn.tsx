"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useClient } from "urql";
import { askAgain } from "@/components/capture/where";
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
  "subject" | "head" | "startPhoto" | "defaultPlace" | "defaultWhen" | "ready"
> & { readonly row: Row };

/** What Undo takes back: the drink with its check-in, or the check-in. */
export type FinishedCheckIn = Pick<FoundCheckIn, "entryId" | "batchId">;

/**
 * LB31: Check in on To finish, for a drink left waiting at a bar. The one
 * check-in sheet, over what asked, with the photo's place and time; sent, it
 * finishes the draft as ＋ does (`checkInNewDrink`).
 */
export function useFinishCheckIn(
  onCheckedIn: (row: Row, made: FinishedCheckIn) => void,
): {
  readonly checkIn: (
    row: Row,
    plan: FinishPlan,
    /** The draft's saves on their way: sending waits for them. */
    ready: Promise<unknown>,
  ) => void;
  /** It is up, over what asked. */
  readonly up: boolean;
  readonly sheet: ReactNode;
} {
  const client = useClient();
  const [checking, setChecking] = useState<Checking | null>(null);
  const [open, setOpen] = useState(false);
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
          told.current(of.row, found);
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

  return {
    checkIn: (row, { save }, ready) => {
      const { draft, imageUrl } = row;
      letGo(draft.id);
      setChecking({
        row,
        subject: {
          draftId: draft.id,
          name: save.fields.name ?? row.title,
          itemType: draft.itemType,
          details: {
            fields: save.fields,
            confirmedFields: save.confirmedFields,
            vintageAnswer: save.vintageAnswer,
          },
        },
        head: {
          line: "New to the catalog",
          ...(imageUrl ? { photoUrl: imageUrl } : {}),
        },
        startPhoto:
          imageUrl && draft.imageId !== null
            ? { fileId: draft.imageId, url: imageUrl }
            : null,
        defaultPlace: draft.place ?? null,
        defaultWhen: whenOf(draft.photoTakenAt),
        ready,
      });
      setOpen(true);
    },
    up: open,
    sheet:
      checking === null ? null : (
        <LogDrinkSheet
          key={checking.row.draft.id}
          open={open}
          onOpenChange={setOpen}
          subject={checking.subject}
          head={checking.head}
          startPhoto={checking.startPhoto}
          defaultPlace={checking.defaultPlace}
          defaultWhen={checking.defaultWhen}
          ready={checking.ready}
          onSaved={(saved) => {
            letGo(checking.row.draft.id);
            onCheckedIn(checking.row, saved);
          }}
          onLost={(send, forget) => look(checking, send, forget)}
          onFound={(found) => {
            letGo(checking.row.draft.id);
            onCheckedIn(checking.row, found);
          }}
        />
      ),
  };
}
