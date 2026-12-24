"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import type { BlockBottle } from "@/components/cellar/bottle-state";
import {
  PourSheet,
  type PourSheetHandle,
  type PourSubject,
} from "@/components/pour/PourSheet";
import { useFinishToast } from "./FinishBottleDialogs";
import { useFinishBottle } from "./useFinishBottle";

/** What the block that asked still hears, while it is there. */
export type FinishHearers = {
  /** The write is over: null, or why it failed. */
  readonly onOver: (failure: string | null) => void;
  /** After any write: re-read what is on screen. */
  readonly changed: () => void;
};

/**
 * "Finished" pressed in the bottle block: it finishes the bottle, with N13a's
 * Undo toast, and opens the Pour sheet on "How was it?" (Cellars-Pour `rate`).
 *
 * It is kept outside the block (`useKeepUp`): a finished bottle leaves its
 * list, and the desktop pane with it, and the toast and the sheet must not go
 * along (R-277, R-446). They go with the page.
 */
export function FinishedBottle({
  bottle,
  subject,
  gone,
  hearers,
}: {
  bottle: BlockBottle;
  subject: PourSubject;
  /** The page has it as finished. */
  gone: boolean;
  hearers: RefObject<FinishHearers>;
}) {
  const [rating, setRating] = useState(false);
  const sheet = useRef<PourSheetHandle>(null);
  const finish = useFinishBottle({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
    refresh: () => hearers.current.changed(),
    // R-409: it is back, so "How was it?" goes.
    onUndone: () => sheet.current?.putBack(bottle.id),
  });
  useFinishToast(finish, bottle.cellarName ?? undefined);

  const pressed = useRef(false);
  const { finishNow, dismiss } = finish;
  useEffect(() => {
    if (pressed.current) return;
    pressed.current = true;
    finishNow({
      percentageRemaining: bottle.percentageRemaining,
      openAt: bottle.openAt,
    });
  }, [finishNow, bottle]);

  const { phase } = finish.state;
  const failure =
    finish.state.phase === "idle" ? (finish.state.error ?? "") : null;
  const told = useRef(phase);
  useEffect(() => {
    const was = told.current;
    told.current = phase;
    if (was !== "finishing" || phase === "finishing") return;
    hearers.current.onOver(failure);
    if (phase === "finished") setRating(true);
  }, [phase, failure, hearers]);

  // Put back some other way: this Undo would now change it again.
  const wasGone = useRef(gone);
  useEffect(() => {
    if (wasGone.current && !gone && phase === "finished") dismiss();
    wasGone.current = gone;
  }, [gone, phase, dismiss]);

  return (
    <PourSheet
      ref={sheet}
      open={rating}
      onOpenChange={setRating}
      bottle={{
        cellarId: bottle.cellarId,
        cellarItemId: bottle.id,
        openAt: bottle.openAt,
        percentageRemaining: 0,
        start: "rate",
      }}
      subject={subject}
      onChanged={() => hearers.current.changed()}
    />
  );
}
