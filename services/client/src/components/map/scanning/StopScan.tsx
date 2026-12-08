"use client";

import { useState } from "react";
import { useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { Button } from "@/components/ui/button";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { StopMenuScanMutation } from "../queries";

/**
 * "Stop" on a scan still reading (H5-86, Places-Place `scan-slow`:
 * "Reading the menu · Stop"). The board's text action, outlined (FR-1).
 * Stopping is the owner's own call on their own scan, so it asks nothing
 * first; the toast says "Scan stopped". A refusal (the read landed first)
 * says so and leaves the card to the next read.
 */
export function StopScan({
  scanId,
  onStopped,
}: {
  scanId: string;
  /** After the server confirmed the stop: re-read, or reset the card. */
  onStopped: () => void;
}) {
  const [, stopScan] = useMutation(StopMenuScanMutation);
  const [busy, setBusy] = useState(false);
  const stop = async () => {
    if (busy) return;
    setBusy(true);
    feedback("tick");
    const response = await stopScan({ menuScanId: scanId });
    setBusy(false);
    const result =
      response.error === undefined
        ? unwrapResult(response.data?.stopMenuScan, "MenuScan")
        : { ok: false as const, error: failureFromTransport(response.error) };
    if (!result.ok) {
      feedback("refuse");
      notify("Couldn’t stop the scan", {
        description: result.error.message,
        tone: "error",
      });
      return;
    }
    notify("Scan stopped");
    onStopped();
  };
  return (
    <Button
      variant="quiet-outline"
      aria-busy={busy || undefined}
      onClick={() => void stop()}
    >
      Stop
    </Button>
  );
}
