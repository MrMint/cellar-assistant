"use client";

import { useState } from "react";
import { Directions, ICON_STROKE, Ranked } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { useTierListActions } from "@/components/tier-list/actions";
import { useAllMyTierLists } from "@/components/tier-list/useAllMyTierLists";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useMapDesk } from "./map-desk";
import { addPicksToList, ownPlaceLists, type PickList } from "./pick-list";

/** "1 picked", "3 picked". */
export const pickedWords = (count: number): string => `${count} picked`;

/**
 * DSB-24, Map-desktop `plan-select` (Advanced 2a): the panel's foot while
 * places are picked (X or ⌘-click on a row or a pin): how many, Clear (with
 * Undo, Q-37), Plan a route, the one solid, which opens mapb's Plan panel
 * over the picks (`planOpen`), and Add to a list, which opens the list
 * picker: your place lists; choosing one puts the picks on it, unbanded,
 * with Undo (F-113, H5C-mapb-1).
 */
export function PickBar({ className }: { className?: string }) {
  const desk = useMapDesk();
  // MAP-21: started from Map options, the bar says what to do first.
  if (desk.picks.length === 0) {
    if (!desk.pickMode) return null;
    return (
      <div
        role="status"
        data-slot="map-pick-bar"
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 border-edge border-t bg-surface-1 px-4 py-3",
          className,
        )}
      >
        <span className="t-body text-ink">Pick the places to visit</span>
        <Button
          variant="outline"
          onClick={() => {
            feedback("press");
            desk.setPickMode(false);
          }}
        >
          Cancel
        </Button>
      </div>
    );
  }
  return (
    <div
      role="toolbar"
      aria-label="Picked places"
      data-slot="map-pick-bar"
      className={cn(
        "flex shrink-0 flex-col gap-3 border-edge border-t bg-surface-1 px-4 py-3",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="t-body tabular text-ink" aria-live="polite">
          {pickedWords(desk.picks.length)}
        </span>
        <Button
          variant="outline"
          onClick={() => {
            feedback("press");
            const dropped = desk.clearPicks();
            notify("Picks cleared", {
              undo: () => desk.restorePicks(dropped),
            });
          }}
        >
          Clear
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          onClick={() => {
            feedback("primary");
            desk.setPlanOpen(true);
          }}
        >
          <Directions aria-hidden strokeWidth={ICON_STROKE} />
          Plan a route
        </Button>
        <AddPicksToList picks={desk.picks} />
      </div>
    </div>
  );
}

/** The pick bar's Add to a list and its list picker (F-113). */
function AddPicksToList({ picks }: { picks: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" aria-haspopup="dialog">
          <Ranked aria-hidden strokeWidth={ICON_STROKE} />
          Add to a list
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        aria-label="Add to a list"
        className="flex w-70 flex-col p-1.5"
      >
        <PickListMenu picks={picks} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The picker's lists, mounted only while it is open: your place lists are
 * asked for then, not with every pick.
 */
function PickListMenu({
  picks,
  onDone,
}: {
  picks: readonly string[];
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const { lists, viewerId, loading } = useAllMyTierLists({ active: true });
  const { addItemsToTierListAction, undoAction } = useTierListActions();
  const mine = ownPlaceLists(lists, viewerId);

  const choose = async (list: PickList) => {
    if (busy) return;
    feedback("tick");
    setBusy(true);
    const outcome = await addPicksToList(picks, list, addItemsToTierListAction);
    setBusy(false);
    onDone();
    if (!outcome.ok) {
      notify(outcome.words, { tone: "error" });
      return;
    }
    const seq = outcome.undoSeq;
    notify(outcome.words, {
      undo:
        seq === null
          ? undefined
          : () => {
              void undoAction(list.id, seq).then((undone) => {
                if (!undone.success) notify(undone.error, { tone: "error" });
              });
            },
    });
  };

  return (
    <>
      <p className="t-cap m-0 px-3 pt-1.5 pb-1 text-ink-2">
        {`Add ${picks.length} ${picks.length === 1 ? "place" : "places"} to`}
      </p>
      {loading && mine.length === 0 ? (
        <p role="status" className="t-body m-0 px-3 py-2.5 text-ink-2">
          Loading your lists
        </p>
      ) : mine.length === 0 ? (
        <p className="t-body m-0 px-3 py-2.5 text-ink-2">
          No place lists yet. Plan a route, then Save as list.
        </p>
      ) : (
        <ul className="m-0 flex max-h-80 list-none flex-col overflow-y-auto p-0">
          {mine.map((list) => (
            <li key={list.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose(list)}
                className="t-body flex min-h-11 w-full items-center rounded-md px-3 text-left text-ink outline-none focus-visible:bg-sel disabled:opacity-40 [@media(hover:hover)]:hover:bg-sel"
              >
                <span className="truncate">{list.name || "Untitled"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
