"use client";

import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { useId } from "react";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";

/**
 * KIT § 3 "Settings list": 52 × 32, r16; off is sel with an edge-2 ring and
 * an ink-2 knob, on is act with a white knob 20 px over. A flip plays the
 * toggle sound and ticks (an iPhone feels it through the overlay). `sm` is
 * the dense desktop size and keeps shadcn's proportions. In a settings list
 * use `SwitchRow`, which makes the whole row the label.
 */
function Switch({
  className,
  size = "default",
  onCheckedChange,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default";
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      onCheckedChange={(checked) => {
        feedback("toggle");
        onCheckedChange?.(checked);
      }}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-lg border outline-none transition-colors duration-(--ca-dur-short) ease-linear focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40",
        "data-[size=default]:h-8 data-[size=default]:w-13 data-[size=sm]:h-5 data-[size=sm]:w-9",
        // F-31 (QACHECK-4), F-74 (QACHECK-2): the drawn 52 x 32 (36 x 20)
        // keeps its size and gains a transparent hit area of at least 44 x 44.
        // An absolute ::after is inset from the padding box, inside the 1 px
        // border: 30 + 2 x 8 = 46 (18 + 2 x 14 = 46), not 32 + 2 x 6 = 44.
        "after:absolute data-[size=default]:after:-inset-2 data-[size=sm]:after:-inset-3.5",
        "data-[state=checked]:border-act data-[state=checked]:bg-act data-[state=unchecked]:border-edge-2 data-[state=unchecked]:bg-sel",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full transition-transform duration-(--ca-dur-short) ease-standard motion-reduce:transition-none",
          "group-data-[size=default]/switch:size-6 group-data-[size=sm]/switch:size-3.5",
          "translate-x-[3px] data-[state=checked]:bg-white data-[state=unchecked]:bg-ink-2",
          "group-data-[size=default]/switch:data-[state=checked]:translate-x-[23px] group-data-[size=sm]/switch:data-[state=checked]:translate-x-[17px]",
        )}
      />
      <HapticOverlay />
    </SwitchPrimitive.Root>
  );
}

/**
 * A settings row whose whole width is the switch's label (A11Y-10, KIT § 3
 * "Settings list": the 52 × 32 switch inside a row 44 or more high). The
 * `<label>` wraps the switch, so a tap anywhere on the row flips it and the
 * text is its accessible name.
 */
function SwitchRow({
  label,
  description,
  className,
  id,
  ...props
}: React.ComponentProps<typeof Switch> & {
  label: React.ReactNode;
  /** A t-cap line under the label, in ink-3. */
  description?: React.ReactNode;
}) {
  const generated = useId();
  const switchId = id ?? generated;
  return (
    <label
      htmlFor={switchId}
      data-slot="switch-row"
      className={cn(
        "group/row flex min-h-11 cursor-pointer items-center justify-between gap-3 py-1.5 has-disabled:cursor-not-allowed",
        className,
      )}
    >
      <span className="flex min-w-0 flex-col group-has-disabled/row:opacity-40">
        <span className="t-body text-ink">{label}</span>
        {description ? (
          <span className="t-cap text-ink-3">{description}</span>
        ) : null}
      </span>
      <Switch id={switchId} {...props} />
    </label>
  );
}

export { Switch, SwitchRow };
