"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";

/** The most one draft lands as (`item_onboardings.quantity`). */
const COUNT_MAX = 99;

/**
 * CAPTURE-13: how many bottles (tins, bags) a draft lands as, where it is
 * finished. Every usable number is passed on as it is typed; one that isn't
 * (blank, 0, 500) goes back to the count that will land when it is left.
 */
export function CountField({
  label,
  count,
  disabled,
  onCount,
}: {
  /** "bottles": what they are. */
  label: string;
  count: number;
  disabled?: boolean;
  onCount: (count: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="t-cap text-ink-2 first-letter:uppercase">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={COUNT_MAX}
        value={text ?? String(count)}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const asked = Number(next);
          if (
            next !== "" &&
            Number.isInteger(asked) &&
            asked >= 1 &&
            asked <= COUNT_MAX
          ) {
            onCount(asked);
          }
        }}
        onBlur={() => setText(null)}
        className="tabular h-12 w-24"
      />
    </div>
  );
}
