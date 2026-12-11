"use client";

import { Cellar, Close, Place } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";

/** The words of a context chip and of its ×, per kind (Shell-Home § ＋). */
export const contextChipWords = (
  kind: "into" | "at",
  name: string,
): { text: string; clear: string } =>
  kind === "into"
    ? { text: `Into ${name}`, clear: `Not into ${name}` }
    : { text: `At ${name}`, clear: `Not at ${name}` };

/**
 * Shell-Home `Plus` and `Plus, at a place` (HOM-52, H5-67): where ＋ was
 * pressed, as one chip in the camera's title slot — `Into Home Cellar` or
 * `At Copper Still Cocktail Room` — whose × clears it ("Not into Home
 * Cellar"). Cleared, the title is the cellar picker again.
 */
export function ContextChip({
  kind,
  name,
  onClear,
}: {
  kind: "into" | "at";
  name: string;
  onClear: () => void;
}) {
  const words = contextChipWords(kind, name);
  return (
    <span
      data-slot="context-chip"
      data-kind={kind}
      className="flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-edge-2 bg-card pl-3 text-ink"
    >
      {kind === "into" ? (
        <Cellar aria-hidden className="size-4 shrink-0 text-ink-2" />
      ) : (
        <Place aria-hidden className="size-4 shrink-0 text-ink-2" />
      )}
      <span className="t-cap min-w-0 truncate font-semibold">{words.text}</span>
      <button
        type="button"
        aria-label={words.clear}
        onClick={() => {
          feedback("press");
          onClear();
        }}
        // 44 px target over a 36 px chip: the hit area spills past the edge.
        className="relative flex size-9 shrink-0 items-center justify-center rounded-full text-ink-2 outline-none after:absolute after:-inset-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
      >
        <Close aria-hidden className="size-4" />
      </button>
    </span>
  );
}
