"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { AskHead } from "@/components/capture/which-one/AskHead";
import { IsThisCard } from "@/components/capture/which-one/IsThisCard";
import {
  type IsThisRead,
  readLine,
} from "@/components/capture/which-one/is-this";
import { hitVerb } from "@/components/item/add-to-cellar";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import type { CatalogCandidate } from "./catalog-match";

/** What was pressed on the form. */
export type TypedAct = "add" | "checkIn";

/**
 * LB29: "Is this it?" over a typed form, before it makes a second drink of a
 * name the catalog has once. As at the camera, another year is a drink of its
 * own, and "Not this" does nothing more: the form is there, and its next
 * press goes on with what was typed.
 */
export function TypedMatchSheet({
  match,
  act,
  read,
  another,
  quantity,
  inCellar,
  want,
  onPick,
  onAsTyped,
  onNotThis,
  onClose,
}: {
  match: CatalogCandidate;
  act: TypedAct;
  read: IsThisRead;
  /** The year typed isn't the look-alike's. */
  another: boolean;
  quantity: number;
  inCellar: boolean;
  want: boolean;
  /** It is that one. */
  onPick: () => void;
  /** It is the year that was typed: another drink. */
  onAsTyped: () => void;
  onNotThis: () => void;
  onClose: () => void;
}) {
  const verb =
    act === "checkIn"
      ? "Check in"
      : inCellar
        ? hitVerb(quantity)
        : want
          ? "Add to Want to try"
          : "Use this";
  const label = !another
    ? verb
    : act === "checkIn"
      ? `Check in the ${read.year}`
      : `Add the ${read.year}`;
  return (
    <BottomSheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Is this it?"
      hideTitle
    >
      <div data-slot="is-this" className="flex flex-col gap-3 pb-2">
        <AskHead
          title="Is this it?"
          sub={readLine(read)}
          unread={{ type: read.itemType, name: read.name }}
        />
        <IsThisCard
          name={match.item.name}
          type={match.type}
          year={match.item.vintage}
          photo={match.item.displayImageUrl}
          maker={match.brandName}
        />
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              feedback("press");
              onNotThis();
            }}
            className="h-11 px-3.5"
          >
            Not this
          </Button>
          <Button
            aria-label={`Yes: ${label.toLowerCase()}, ${match.item.name}`}
            onClick={() => {
              feedback("press");
              (another ? onAsTyped : onPick)();
            }}
            className="h-11 flex-1"
          >
            {label}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
