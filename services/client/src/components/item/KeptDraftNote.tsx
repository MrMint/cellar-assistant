"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A form that opened on what was typed before says so, and can drop it (L7). */
export function KeptDraftNote({
  disabled = false,
  onDiscard,
  className,
}: {
  disabled?: boolean;
  onDiscard: () => void;
  className?: string;
}) {
  return (
    <div
      data-slot="kept-draft"
      className={cn("flex items-center justify-between gap-3", className)}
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
