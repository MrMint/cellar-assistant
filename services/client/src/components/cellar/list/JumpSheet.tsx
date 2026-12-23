"use client";

import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { feedback } from "@/lib/feedback";

export type JumpLetter = { letter: string; count: number; target: string };
/** A place to jump to by its whole name: a cellar. */
export type JumpPlace = { name: string; count: number; target: string };

/**
 * Jump to a letter (combined-03, -15): a grid of the letters present, each
 * with how many it holds; a tap closes the sheet and scrolls to the first.
 * Letters with nothing are not drawn. By maker it jumps between makers; by
 * cellar (All bottles) it lists the cellars by name.
 */
export function JumpSheet({
  open,
  onOpenChange,
  letters,
  places,
  title,
  onJump,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  letters: readonly JumpLetter[];
  /** In place of the letters. */
  places?: readonly JumpPlace[];
  title: string;
  onJump: (target: string) => void;
}) {
  const go = (target: string) => {
    feedback("tick");
    onOpenChange(false);
    onJump(target);
  };
  if (places !== undefined)
    return (
      <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={title}>
        <div data-slot="cellar-jump" className="flex flex-col pb-2">
          {places.map((place) => (
            <button
              key={place.target}
              type="button"
              aria-label={`${place.name}, ${place.count}`}
              onClick={() => go(place.target)}
              className="t-body flex min-h-12 items-center justify-between gap-3 rounded-md px-2 text-left text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised"
            >
              <span className="truncate">{place.name}</span>
              <span className="t-cap tabular shrink-0 text-ink-2">
                {place.count}
              </span>
            </button>
          ))}
        </div>
      </ResponsiveDialog>
    );
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={title}>
      <div
        data-slot="cellar-jump"
        className="grid grid-cols-6 gap-2.5 pb-2 md:grid-cols-7"
      >
        {letters.map((entry) => (
          <button
            key={entry.letter}
            type="button"
            aria-label={`${entry.letter}, ${entry.count}`}
            onClick={() => go(entry.target)}
            className="flex h-[52px] min-w-11 flex-col items-center justify-center rounded-md border border-edge text-ink outline-none transition-[background-color,transform] duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 motion-reduce:active:scale-100 [@media(hover:hover)]:hover:bg-raised"
          >
            <span className="t-head">{entry.letter}</span>
            <span className="t-micro tabular text-ink-2">{entry.count}</span>
          </button>
        ))}
      </div>
    </ResponsiveDialog>
  );
}
