"use client";

import { AI, ICON_STROKE } from "@/components/app/icons";
import type { CaptureMode } from "@/lib/capture/capture-prefs";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

const MODES: readonly { value: CaptureMode; label: string }[] = [
  { value: "bottle", label: "Label" },
  { value: "menu", label: "Menu" },
  { value: "recipe", label: "Recipe" },
];

// R-464: room around the words is in px, so large text keeps it for the words.
const TAB =
  "inline-flex min-h-[44px] min-w-[64px] items-center justify-center gap-1 rounded-lg px-[12px] outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 motion-reduce:active:scale-100";

/**
 * Capture-Camera 01: Label · Menu · Recipe under the picture, as words
 * (the bottle mode is named for what it reads: ADD-18, HOM-50).
 * The current one is ink and weight; the rest ink-2. A tick on change.
 * `modes` narrows it (typed entry shows none of this row at all).
 *
 * Decisions I (`Capture-Scan` § Modes): with the photo router on, `Auto`
 * leads and is lit while it sorts. The tab the router chose carries the
 * sparkle, never a colour (its name: `Menu, chosen from the photo`).
 */
export function ModeRow({
  value,
  onValueChange,
  modes = ["bottle", "menu", "recipe"],
  auto,
  routed = false,
}: {
  value: CaptureMode;
  onValueChange: (mode: CaptureMode) => void;
  modes?: readonly CaptureMode[];
  /** The router is on: `Auto` leads; `lit` while it is the current tab. */
  auto?: { lit: boolean; onAuto: () => void };
  /** The router chose `value`: its tab wears the sparkle. */
  routed?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="What are you capturing?"
      data-slot="mode-row"
      className="flex flex-wrap items-center justify-center gap-[4px]"
    >
      {auto !== undefined && (
        // biome-ignore lint/a11y/useSemanticElements: a word-button row (Capture-Scan), with radio semantics for the mode it shows.
        <button
          type="button"
          role="radio"
          aria-checked={auto.lit}
          data-mode="auto"
          onClick={() => {
            if (auto.lit) return;
            feedback("tick");
            auto.onAuto();
          }}
          className={cn(
            TAB,
            auto.lit ? "t-head text-ink" : "t-body text-ink-2",
          )}
        >
          Auto
        </button>
      )}
      {MODES.filter((mode) => modes.includes(mode.value)).map((mode) => {
        const current = mode.value === value && auto?.lit !== true;
        const sparkle = current && routed;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a word-button row (Capture-Camera 01), with radio semantics for the mode it shows.
          <button
            key={mode.value}
            type="button"
            role="radio"
            aria-checked={current}
            data-mode={mode.value}
            {...(sparkle
              ? { "aria-label": `${mode.label}, chosen from the photo` }
              : {})}
            onClick={() => {
              // A router-lit tab tapped is the person's choice now: it
              // stops the sorting (the tab rule, N22 a).
              if (current && !routed) return;
              feedback("tick");
              onValueChange(mode.value);
            }}
            className={cn(
              TAB,
              current ? "t-head text-ink" : "t-body text-ink-2",
            )}
          >
            {sparkle && (
              <AI aria-hidden strokeWidth={ICON_STROKE} className="size-4" />
            )}
            {mode.label}
          </button>
        );
      })}
    </div>
  );
}
