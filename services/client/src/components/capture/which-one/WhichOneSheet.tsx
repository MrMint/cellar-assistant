"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { CountRow } from "@/components/app/CountRow";
import { AddToSheet } from "@/components/drafts/FinishOneSheet";
import { addCountWords, unitNoun } from "@/components/item/add-to-cellar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { KnownDrink } from "./KnownDrink";
import { SteadyTaps } from "./SteadyTaps";
import { useWhichOne, WhichOneBody, type WhichOneOptions } from "./useWhichOne";
import type { WhichOneRow } from "./which-one-rows";

export type WhichOneSheetProps = Omit<WhichOneOptions, "active" | "close"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** HOME-21: a saved draft can be thrown out from here (To finish). */
  onDelete?: () => void;
  /** Check in on the one drink it may be: its sheet, and no bottle added. */
  onCheckIn?: (item: WhichOneRow) => void;
  /**
   * Where drinks wait (a bar): a look-alike's row only says which it is, and
   * the strip then asks what to do with it. Nothing is added here.
   */
  onPick?: (row: WhichOneRow) => void;
};

/**
 * MC-whichone-sheet (ADD-41, H5-3, PLC-78): `Which one?` — my photo, what the
 * read is sure of, then the catalogue's look-alikes as rows ending in `Add`,
 * or `Add 6`. Footer: the count row (Capture-Quantity `which-one`),
 * `Finish later` (closes; the photo stays on the strip and in To finish) and
 * `None of these` (the draft sheet).
 *
 * Driven by the candidate list and its order alone: no confidence threshold
 * decides what shows, so the list may be one row (`quick-add`, titled
 * `In Home Cellar already` when it is there) or four.
 *
 * One that is in the cellar already, or can be checked in (LB31), is
 * Capture-Quantity's `known`: the drink with `Not this` beside it, the row,
 * and the one button that adds.
 *
 * R-1: with `cellars`, `Add` on a draft with no cellar asks where first.
 */
export function WhichOneSheet({
  open,
  onOpenChange,
  onDelete,
  onCheckIn,
  onPick,
  ...options
}: WhichOneSheetProps) {
  const state = useWhichOne({
    ...options,
    active: open,
    close: () => onOpenChange(false),
  });
  const { quantity, busy } = state;
  const held =
    state.held ??
    (onCheckIn !== undefined && state.rows.length === 1
      ? state.rows[0]
      : undefined);
  const last = onDelete !== undefined && (
    <Button
      variant="outline"
      className="col-span-2 border-danger text-danger"
      disabled={busy !== null}
      onClick={onDelete}
    >
      Delete draft
    </Button>
  );
  const row = state.bottled && (
    <CountRow
      value={quantity}
      onChange={state.setCount}
      {...(state.type === undefined ? {} : { noun: unitNoun(state.type) })}
      busy={busy !== null}
      line={held === undefined ? null : state.problem}
      className="col-span-2"
    />
  );
  return (
    <SteadyTaps>
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title={state.title}
        hideTitle
        footer={
          held !== undefined ? (
            <div className="grid grid-cols-2 gap-2">
              {row}
              <Button
                disabled={quantity === null}
                aria-busy={busy === held.item.id || undefined}
                onClick={() => void state.choose(held.item)}
                className="col-span-2"
              >
                {busy === held.item.id && <Spinner aria-hidden />}
                {addCountWords(held.item.type, quantity)}
              </Button>
              {last}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {state.rows.length > 0 && onPick === undefined && row}
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Finish later
              </Button>
              <Button
                variant="outline"
                aria-busy={state.busy === "none" || undefined}
                onClick={() => void state.none()}
              >
                None of these
              </Button>
              {last}
            </div>
          )
        }
      >
        {held === undefined ? (
          <WhichOneBody
            state={state}
            {...(onPick === undefined ? {} : { onPick })}
          />
        ) : (
          <KnownDrink
            title={state.title}
            name={held.item.name}
            itemType={held.item.type}
            meta={held.meta}
            photo={held.photo ?? state.photo}
            here={held.bottlesHere}
            busy={busy !== null}
            {...(onCheckIn === undefined
              ? {}
              : { onCheckIn: () => onCheckIn(held) })}
            onNotThis={() => void state.none()}
          />
        )}
      </BottomSheet>
      <AddToSheet
        open={open && state.placing}
        onOpenChange={(next) => {
          if (!next) state.stopPlacing();
        }}
        cellars={state.cellars}
        value={undefined}
        onPick={state.place}
      />
    </SteadyTaps>
  );
}
