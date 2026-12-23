"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useClient } from "urql";
import { ErrorState } from "@/components/app/EmptyState";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import type { AddableCellar } from "@/components/capture/CellarPicker";
import {
  takenBackWords,
  useTakeBack,
} from "@/components/capture/import/take-back";
import { useUndoAdd } from "@/components/capture/which-one/use-undo-add";
import {
  containerCountLabel,
  typeWords,
} from "@/components/drink-log/type-words";
import { announceSave } from "@/components/pwa/install-prompt";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { createLatestOnly, runLatest } from "@/lib/latest-only";
import type { ClosedDraft } from "./actors/types";
import { finishedHref } from "./adapter";
import { closedDraft } from "./draft-bottles";
import {
  addMissingBottles,
  type FinishedDraft,
  lacksBottles,
  readFinishedDraft,
  stillFiling,
} from "./finished-draft";
import { WhereTo } from "./WhereTo";

type Found = FinishedDraft | "reading" | "unread";

/** VN-5: how often, and how many times, a new finish's bottles are asked for. */
const ASK_MS = 1_000;
const ASKS = 5;

/** R-32: a draft opened after it was finished or deleted, with no form. */
export function ClosedDraftState({
  closed,
  cellars = [],
  cellarId,
  onReopened,
}: {
  closed: ClosedDraft;
  /** The cellars the person may add to. */
  cellars?: readonly AddableCellar[];
  /** Where this page adds to, for a draft with no cellar of its own. */
  cellarId?: string;
  /** R-132: it is open again: read it into its form. */
  onReopened: () => void;
}) {
  const client = useClient();
  const { how, onboardingId } = closed;
  const finished = how === "finished";
  const [found, setFound] = useState<Found>("reading");
  // Only the newest read says how it stands (a check, then an Undo's).
  const [gate] = useState(createLatestOnly);
  const read = useCallback(async () => {
    await runLatest(
      gate,
      () =>
        readFinishedDraft(client, onboardingId).catch(() => "unread" as const),
      setFound,
    );
  }, [client, gate, onboardingId]);
  useEffect(() => {
    if (finished) void read();
    return () => gate.invalidate();
  }, [finished, gate, read]);

  // VN-5: finished a moment ago somewhere else, its bottles are filed just
  // after: they are asked for again before they are called missing.
  const [asksLeft, setAsksLeft] = useState(ASKS);
  const filing =
    asksLeft > 0 &&
    typeof found === "object" &&
    stillFiling(found, Date.now()) &&
    found;
  useEffect(() => {
    if (filing === false) return;
    const timer = setTimeout(
      () => void read().then(() => setAsksLeft((left) => left - 1)),
      ASK_MS,
    );
    return () => clearTimeout(timer);
  }, [filing, read]);

  // R-132: how it stands is what the last read says, not how it was opened.
  const now =
    typeof found === "object" ? closedDraft(onboardingId, found) : closed;
  if (now === undefined) {
    return (
      <ErrorState
        title="This draft was reopened"
        reason="It’s back in To finish, so nothing was added."
        action={<Button onClick={onReopened}>Finish it</Button>}
      />
    );
  }
  if (now.how === "deleted") {
    return (
      <ErrorState
        title="This draft was deleted"
        reason="It was deleted here or on another device."
      />
    );
  }
  if (typeof found === "object" && filing === false && lacksBottles(found)) {
    return (
      <MissingBottles
        onboardingId={onboardingId}
        draft={found}
        cellars={cellars}
        cellarId={cellarId}
        onChanged={read}
      />
    );
  }
  const placed = typeof found === "object" ? found.placed : undefined;
  const landed = typeof found === "object" && found.missing.length === 0;
  return (
    <ErrorState
      title="This draft is already finished"
      reason={
        landed
          ? "It was finished here or on another device, so there is nothing left to add."
          : filing !== false
            ? `It was finished a moment ago. Checking that its ${filing.quantity === 1 ? `${typeWords(filing.itemType).container} is` : `${typeWords(filing.itemType).containers} are`} in a cellar.`
            : found === "unread"
              ? "Couldn’t check whether its bottle is in a cellar. Try again when you’re online."
              : "It was finished here or on another device."
      }
      action={
        placed !== undefined ? (
          <ViewBottle placed={placed} />
        ) : found === "unread" ? (
          <Button variant="outline" onClick={() => void read()}>
            Try again
          </Button>
        ) : undefined
      }
    />
  );
}

function ViewBottle({
  placed,
}: {
  placed: NonNullable<FinishedDraft["placed"]>;
}) {
  return (
    <Button variant="outline" asChild>
      <Link
        underline="none"
        href={finishedHref({
          type: placed.item.type,
          itemId: placed.item.id,
          cellarId: placed.cellarId,
          cellarItemId: placed.cellarItemId,
        })}
      >
        View
      </Link>
    </Button>
  );
}

/** Its own cellar when the person can still add to it; else they pick. */
const startsIn = (
  draft: FinishedDraft,
  cellars: readonly AddableCellar[],
  pageCellarId: string | undefined,
): string | undefined => {
  const own = draft.placed?.cellarId ?? draft.cellarId ?? pageCellarId;
  if (cellars.some(({ id }) => id === own)) return own;
  return cellars.length === 1 ? cellars[0]?.id : undefined;
};

/** R-47: the drink was saved and (some of) its bottles never were. */
function MissingBottles({
  onboardingId,
  draft,
  cellars,
  cellarId,
  onChanged,
}: {
  onboardingId: string;
  draft: FinishedDraft;
  cellars: readonly AddableCellar[];
  cellarId: string | undefined;
  onChanged: () => Promise<void>;
}) {
  const client = useClient();
  const takeBack = useTakeBack();
  const undoAdd = useUndoAdd();
  const refresh = useBackgroundRefresh();
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const into =
    picked === undefined ? startsIn(draft, cellars, cellarId) : picked;
  const { itemType: type, missing, quantity } = draft;
  const { container } = typeWords(type);
  const name = draft.displayName ?? "The drink";
  const count = missing.length;

  const add = async () => {
    if (busy) return;
    if (into == null) {
      setError("Pick a cellar first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const added = await addMissingBottles(client, onboardingId, into);
      const { batchId, cellarItemIds: ids, count: went } = added;
      if (went > 0) {
        announceSave();
        const cellar = cellars.find(({ id }) => id === into)?.name;
        notify(`Added to ${cellar ?? "your cellar"}`, {
          tone: "success",
          undo: () => {
            const back =
              batchId === undefined
                ? takeBack(into, ids)
                : undoAdd(batchId).catch(() => null);
            void back.then((out) => {
              // Only these come out; the draft stays finished, as it was.
              if (out === null || out.removed < went) {
                notify(
                  out === null
                    ? "Nothing was taken back. Try again from the cellar."
                    : takenBackWords(out),
                  { tone: "error" },
                );
              }
              return onChanged();
            });
          },
        });
      }
      refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That didn’t go through. Try again in a moment.",
      );
    }
    // Some may have landed before one was refused.
    await onChanged();
    setBusy(false);
  };

  const reason: ReactNode =
    count < quantity
      ? `${quantity - count} of its ${containerCountLabel(type, quantity)} ${quantity - count === 1 ? "is" : "are"} in a cellar. ${count} ${count === 1 ? "isn’t" : "aren’t"} yet.`
      : quantity === 1
        ? `${name} is saved, but its ${container} isn’t in any of your cellars.`
        : `${name} is saved, but its ${containerCountLabel(type, quantity)} aren’t in any of your cellars.`;
  return (
    <ErrorState
      title={
        count === 1
          ? `This ${container} isn’t in a cellar`
          : `${containerCountLabel(type, count)} aren’t in a cellar`
      }
      reason={reason}
      action={
        <div className="flex flex-col items-center gap-3">
          {cellars.length === 0 ? (
            <p className="t-cap text-ink-2">
              There’s no cellar here you can add to.
            </p>
          ) : (
            <>
              <WhereTo
                cellars={cellars}
                value={into}
                onValueChange={(next) => {
                  setPicked(next);
                  setError(null);
                }}
              />
              {into === null ? (
                // It is saved already, so there is nothing left to add.
                <Button asChild>
                  <Link href="/to-finish" underline="none">
                    Done
                  </Link>
                </Button>
              ) : (
                <Button
                  aria-busy={busy || undefined}
                  onClick={() => void add()}
                >
                  {busy && <Spinner aria-hidden className="size-4" />}
                  {count === 1
                    ? `Add a ${container}`
                    : `Add ${containerCountLabel(type, count)}`}
                </Button>
              )}
            </>
          )}
          {error !== null && (
            <p role="alert" className="t-cap text-destructive">
              {error}
            </p>
          )}
          {draft.placed !== undefined && <ViewBottle placed={draft.placed} />}
        </div>
      }
    />
  );
}
