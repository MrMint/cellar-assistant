"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { CountRow } from "@/components/app/CountRow";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { addCountWords, unitNoun } from "@/components/item/add-to-cellar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { KnownDrink } from "./KnownDrink";
import type { QuickAddWords } from "./quick-add";

/**
 * Capture-Place `quick-add` (PLC-78), as Capture-Quantity `known`: one
 * catalog hit for the read, with `Not this` (the draft) beside it, then how
 * many and the one button that adds them. Nothing counts down and nothing
 * lands by itself: the tap is the answer (no surprise actions). With no
 * cellar there is nothing to count: "Use this".
 */
export function QuickAddSheet({
  words,
  name,
  itemType,
  photo,
  inCellar,
  quantity,
  onQuantity,
  onConfirm,
  onNotThis,
  onCheckIn,
}: {
  words: QuickAddWords;
  name: string;
  itemType: ApiItemType;
  photo?: string;
  inCellar: boolean;
  quantity: number;
  /** Picked: kept with the draft, "Not this" included. */
  onQuantity: (quantity: number) => void;
  onConfirm: () => void;
  onNotThis: () => void;
  onCheckIn?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [noNumber, setNoNumber] = useState(false);
  return (
    <BottomSheet
      open
      // Closing it any other way is "Not this": the draft, nothing filed.
      onOpenChange={(open) => {
        if (!open && !busy) onNotThis();
      }}
      title={words.title}
      footer={
        <div className="flex flex-col gap-1">
          {inCellar && (
            <CountRow
              value={noNumber ? null : quantity}
              onChange={(next) => {
                setNoNumber(next === null);
                if (next !== null) onQuantity(next);
              }}
              noun={unitNoun(itemType)}
              busy={busy}
            />
          )}
          <Button
            className="tabular w-full"
            disabled={inCellar && noNumber}
            aria-busy={busy || undefined}
            onClick={() => {
              if (busy) return;
              setBusy(true);
              onConfirm();
            }}
          >
            {busy && <Spinner aria-hidden />}
            {inCellar
              ? addCountWords(itemType, noNumber ? null : quantity)
              : "Use this"}
          </Button>
        </div>
      }
    >
      <KnownDrink
        name={name}
        itemType={itemType}
        meta={words.meta}
        photo={photo}
        busy={busy}
        onNotThis={onNotThis}
        {...(onCheckIn === undefined ? {} : { onCheckIn })}
      />
    </BottomSheet>
  );
}
