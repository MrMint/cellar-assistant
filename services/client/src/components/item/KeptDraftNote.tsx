"use client";

import { Button } from "@/components/ui/button";

/** A form that opened on what was typed before says so, and can drop it (L7). */
export function KeptDraftNote({
  disabled = false,
  onDiscard,
}: {
  disabled?: boolean;
  onDiscard: () => void;
}) {
  return (
    <div
      data-slot="kept-draft"
      className="flex items-center justify-between gap-3"
    >
      <p className="t-cap m-0 text-ink-2">Your draft</p>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={onDiscard}
      >
        Discard
      </Button>
    </div>
  );
}
