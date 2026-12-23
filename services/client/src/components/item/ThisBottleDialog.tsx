"use client";

import { useState } from "react";
import { useMutation, useQuery } from "urql";
import { ChevronRight, Home, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { blockNoun } from "@/components/cellar/bottle-state";
import { PourBottleLevelQuery } from "@/components/pour/queries";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  BottleFreshnessFragment,
  BottleFreshnessQuery,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { feedback } from "@/lib/feedback";
import { ThisBottleForm } from "./BottleFreshnessFields";
import { dayOf, type FreshnessBottle } from "./freshness";
import { LoadingButton } from "./LoadingButton";
import {
  type MoveTarget,
  moveBottle,
  movedNote,
  moveTargets,
  type UndoableResult,
} from "./parts/item-writes";

type MoveBottle = {
  id: string;
  cellarId: string;
  emptyAt: string | null;
  location?: string | null;
  percentageRemaining?: number | null;
};

/**
 * The cellars "This bottle"'s Move offers: your other cellars, and none for
 * a finished bottle (it is out of every cellar's count already).
 */
export const thisBottleMoveTargets = (
  cellars: readonly MoveTarget[],
  bottle: MoveBottle,
): MoveTarget[] =>
  bottle.emptyAt !== null ? [] : moveTargets(cellars, bottle.cellarId);

/**
 * The dialog's Move: refuses a finished bottle and any cellar it does not
 * offer before sending anything, then MC-move's `moveBottle` (its own guards
 * and its Undo). The block lists only your bottles, so it is yours.
 */
export async function moveFromDialog(
  update: Parameters<typeof moveBottle>[0],
  {
    bottle,
    to,
    cellars,
  }: { bottle: MoveBottle; to: string; cellars: readonly MoveTarget[] },
): Promise<UndoableResult> {
  const targets = thisBottleMoveTargets(cellars, bottle);
  if (!targets.some((target) => target.id === to)) {
    return {
      ok: false,
      message:
        bottle.emptyAt !== null
          ? "A finished bottle stays where it was"
          : "You can only move it to one of your other cellars",
    };
  }
  return moveBottle(update, {
    bottle: { ...bottle, isOwner: true },
    to,
    targets,
  });
}

/**
 * "This bottle" (Cellars-Pour `freshness`, ITM-74; Cellars-desktop
 * `item-bottle`, DSA-91): what a bottle row opens — Added, Opened, the
 * drinking window, where it lives and the price, the cellar row with Move,
 * then Cancel and Save. A sheet on a phone, the 560 dialog from `md`. Only
 * what changed is sent. Reads the bottle when it opens.
 */
export function ThisBottleDialog({
  open,
  onOpenChange,
  bottle: row,
  itemType,
  cellars = [],
  others = 0,
  onSaved,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bottle: MoveBottle & {
    cellarName: string | null;
    createdAt?: string | null;
  };
  itemType: string;
  /** Your cellars, which Move may use (`addableCellars`). */
  cellars?: readonly MoveTarget[];
  /** How many more of it you hold: the dialog says they stay as they are. */
  others?: number;
  /** After a save that wrote something: the page re-reads. */
  onSaved?: () => void;
  /** After a move (and after its Undo, with the cellar it is back in). */
  onMoved?: (to: string) => void;
}) {
  const { id: cellarItemId, cellarId, cellarName } = row;
  const [freshness] = useQuery({
    query: BottleFreshnessQuery,
    variables: { cellarId, cellarItemId },
    pause: !open,
    requestPolicy: "network-only",
  });
  // The level is the row's until this answers (or when it can't).
  const [levelRead] = useQuery({
    query: PourBottleLevelQuery,
    variables: { cellarId, cellarItemId },
    pause: !open,
    requestPolicy: "network-only",
  });
  const waiting = [freshness, levelRead].some(
    (asked) => asked.fetching || asked.stale,
  );
  const [, update] = useMutation(UpdateCellarItemMutation);
  const [pending, setPending] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // A fresh draft each time it opens; the sheet stays mounted to animate out.
  const [opened, setOpened] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setOpened((n) => n + 1);
      setChoosing(false);
    }
  }
  const formId = `this-bottle-${cellarItemId}`;
  const { data } = freshness;
  const cellar = data?.cellar?.__typename === "Cellar" ? data.cellar : null;
  const levelCellar = levelRead.data?.cellar;
  const level =
    levelCellar?.__typename === "Cellar" ? levelCellar.item : undefined;
  const node = cellar?.item ?? null;
  // H-172: the form mounts on the server's answer to this opening and stays.
  // `useQuery` keeps its last one through a close and a change of bottle.
  const opening = `${cellarId}:${cellarItemId}:${opened}`;
  const [read, setRead] = useState<{
    opening: string;
    bottle: FreshnessBottle;
  } | null>(null);
  const answer: FreshnessBottle | null =
    !open || waiting || node === null
      ? null
      : (() => {
          const f = readFragment(BottleFreshnessFragment, node);
          return {
            openAt: f.openAt ?? null,
            emptyAt: f.emptyAt ?? null,
            packagedOn: f.packagedOn ?? null,
            // The day its row shows, until the person sets another (CELLAR-39).
            acquiredOn: f.acquiredOn ?? (dayOf(row.createdAt ?? null) || null),
            drinkFrom: f.drinkFrom ?? null,
            drinkUntil: f.drinkUntil ?? null,
            priceAmount: f.priceAmount ?? null,
            priceCurrency: f.priceCurrency ?? null,
            location: f.location ?? null,
            percentageRemaining:
              level?.percentageRemaining ?? row.percentageRemaining ?? null,
          };
        })();
  if (answer !== null && read?.opening !== opening) {
    setRead({ opening, bottle: answer });
  }
  const bottle = read?.opening === opening ? read.bottle : null;
  const noun = blockNoun(itemType);
  const targets = thisBottleMoveTargets(cellars, row);

  const move = async (target: MoveTarget) => {
    feedback("press");
    const result = await moveFromDialog(update, {
      bottle: row,
      to: target.id,
      cellars,
    });
    if (!result.ok) {
      notify(`Couldn’t move this ${noun.one}`, {
        tone: "error",
        description: result.message,
      });
      return;
    }
    onOpenChange(false);
    onMoved?.(target.id);
    notify(`Moved to ${target.name}`, {
      description: movedNote(row.location),
      undo: () => {
        void result.undo().then((undone) => {
          if (!undone.ok) {
            notify("Couldn’t move it back", {
              tone: "error",
              description: undone.message,
            });
            return;
          }
          onMoved?.(cellarId);
        });
      },
    });
  };

  const place = `In ${cellarName ?? "your cellar"}`;
  const lead = (
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised text-ink-2 md:size-6 md:bg-transparent"
    >
      <Home strokeWidth={ICON_STROKE} className="size-5" />
    </span>
  );
  const rowClass =
    "-mx-4 flex min-h-12 w-[calc(100%+2rem)] items-center gap-3 px-4 py-1 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised md:mx-0 md:w-full md:border-rule md:border-y md:px-0";
  const cellarRow =
    targets.length === 0 ? (
      // The cellar row: a door to that shelf (Cellars-Pour `freshness`).
      <Link href={`/cellars/${cellarId}`} underline="none" className={rowClass}>
        {lead}
        <span className="t-body min-w-0 flex-1 truncate">{place}</span>
        <ChevronRight aria-hidden className="size-5 text-ink-3" />
      </Link>
    ) : (
      <div className="flex flex-col">
        <button
          type="button"
          aria-expanded={choosing}
          aria-controls={`${formId}-move`}
          onClick={() => {
            feedback("tick");
            setChoosing((was) => !was);
          }}
          className={rowClass}
        >
          {lead}
          <span className="t-body min-w-0 flex-1 truncate">{place}</span>
          <span className="t-cap shrink-0 text-ink-2">Move</span>
          <ChevronRight
            aria-hidden
            className={
              choosing
                ? "size-5 rotate-90 text-ink-3 motion-safe:transition-transform"
                : "size-5 text-ink-3 motion-safe:transition-transform"
            }
          />
        </button>
        {choosing && (
          <ul
            id={`${formId}-move`}
            aria-label={`Move this ${noun.one} to`}
            className="flex flex-col"
          >
            {targets.map((target) => (
              <li key={target.id}>
                <button
                  type="button"
                  onClick={() => void move(target)}
                  className="t-body flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
                >
                  Move to {target.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`This ${noun.one}`}
      // V1-34: opened from "4 beers", it changes one of them.
      description={
        others > 0
          ? `Changes this one, not your other ${others === 1 ? noun.one : `${others} ${noun.many}`}.`
          : undefined
      }
      className="md:max-w-[560px]"
      footer={
        // CROSS-LOT form-sheet footer: the quiet way out left, primary right;
        // from md both sit right (Cellars-desktop `item-bottle`).
        <div className="flex w-full items-center gap-3 md:justify-end">
          <Button
            variant="outline"
            disabled={pending}
            // Cancel drops what was typed; any other way out keeps it (L7).
            onClick={() => {
              const form = document.getElementById(formId);
              if (form instanceof HTMLFormElement) form.reset();
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <LoadingButton
            type="submit"
            form={formId}
            className="min-w-0 flex-1 md:flex-none"
            loading={pending}
            disabled={bottle === null}
          >
            {pending ? "Saving" : "Save"}
          </LoadingButton>
        </div>
      }
    >
      {bottle !== null ? (
        <ThisBottleForm
          key={opening}
          bottle={bottle}
          itemType={itemType}
          cellarId={cellarId}
          cellarItemId={cellarItemId}
          formId={formId}
          cellarRow={cellarRow}
          onPending={setPending}
          onSaved={() => {
            onOpenChange(false);
            onSaved?.();
          }}
        />
      ) : !waiting && (data ?? freshness.error) !== undefined ? (
        <p role="alert" className="t-body pb-4 text-ink-2">
          Couldn’t load this {noun.one}. Close it and try again.
        </p>
      ) : (
        <div aria-busy className="h-64">
          <p className="t-body m-0 inline-flex items-center gap-2 text-ink-2">
            <Spinner aria-hidden /> Loading…
          </p>
        </div>
      )}
    </ResponsiveDialog>
  );
}
