"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/**
 * "Show more" under a paged list (visual audit 4, 5): one look everywhere,
 * the quiet button, centred under the list. While the next page loads the
 * label stays "Show more" (faded, still the accessible name) with a spinner
 * laid over it, so the button never changes width and nothing beside it
 * moves. `children` adds to the label for a screen reader, e.g.
 * `<span className="sr-only"> in Shared</span>`.
 */
export function ShowMore({
  pending,
  onClick,
  disabled = false,
  className,
  children,
}: {
  /** The next page is loading. */
  pending: boolean;
  onClick: () => void;
  /** Off for another reason than loading (no cursor yet, an error). */
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Button
      variant="quiet"
      data-slot="show-more"
      className={cn("relative self-center", className)}
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      onClick={onClick}
    >
      <span className={pending ? "opacity-0" : undefined}>Show more</span>
      {children}
      {pending && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner aria-hidden />
        </span>
      )}
    </Button>
  );
}
