"use client";

import { useLayoutEffect, useRef } from "react";
import { Check, Decrease } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { PickMark } from "./picks";

/**
 * A tick box's look, 20 wide. `disc`: on the 32 disc it has over a photo, so
 * it reads on any picture in either theme.
 */
export function PickBox({
  mark,
  disc = false,
}: {
  mark: PickMark;
  disc?: boolean;
}) {
  const Glyph = mark === "mixed" ? Decrease : Check;
  const box = (
    <span
      data-slot="pick-box"
      data-mark={String(mark)}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-sm",
        mark === false
          ? "ring-[1.5px] ring-ink-2 ring-inset"
          : "bg-primary text-primary-foreground",
      )}
    >
      {mark !== false && (
        <Glyph aria-hidden className="size-3.5 stroke-[2.5]" />
      )}
    </span>
  );
  if (!disc) return box;
  return (
    <span className="flex size-8 items-center justify-center rounded-md bg-card ring-1 ring-edge-2 ring-inset">
      {box}
    </span>
  );
}

/**
 * The checkbox itself, under whatever its label covers. "mixed" is some of a
 * tile's bottles: the rest of them are not picked, and it says so.
 */
export function PickInput({
  name,
  mark,
  onToggle,
}: {
  /** "Select Estate Red, 3 bottles". */
  name: string;
  mark: PickMark;
  onToggle: (range: boolean) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    if (input.current !== null) input.current.indeterminate = mark === "mixed";
  }, [mark]);
  return (
    <input
      ref={input}
      type="checkbox"
      className="sr-only"
      aria-label={name}
      checked={mark === true}
      onChange={() => {}}
      onClick={(event) => {
        feedback("toggle");
        onToggle(event.shiftKey);
      }}
    />
  );
}
