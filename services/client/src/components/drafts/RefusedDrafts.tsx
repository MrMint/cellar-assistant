"use client";

import { ChevronRight } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import { formatCount } from "@/components/cellar/list/model";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import type { LoadedDraft } from "./load";
import { needWords, rowOf } from "./needs";
import type { Refused } from "./useRefused";

const SHOWN = 5;

/** What to do about one: what it asks for, or a look at it. */
const todo = (draft: LoadedDraft, tried: boolean): string =>
  draft.need == null
    ? tried
      ? "Open it, check it, then add it"
      : "Try again, or open it to check it"
    : needWords(draft.need, [draft]);

/**
 * R-404: the drafts a batch couldn't add, each by its name, with what to do.
 * A press opens it.
 */
export function RefusedDrafts({
  refused,
  tried,
  onOpen,
  className,
}: {
  refused: Refused;
  /** Trying again changed nothing. */
  tried: boolean;
  onOpen: (draft: LoadedDraft) => void;
  className?: string;
}) {
  const { drafts } = refused;
  if (drafts.length === 0) return null;
  const more = refused.more + Math.max(0, drafts.length - SHOWN);
  return (
    <ul
      // biome-ignore lint/a11y/noRedundantRoles: `list-none` drops the role in WebKit
      role="list"
      aria-label="Not added"
      data-slot="refused-drafts"
      className={cn("m-0 list-none divide-y divide-hair p-0", className)}
    >
      {drafts.slice(0, SHOWN).map((draft) => (
        <li key={draft.id}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => onOpen(draft)}
            className="flex min-h-14 w-full items-center gap-3 py-1.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
          >
            <DraftThumb
              imageUrl={draft.imageUrl ?? null}
              glyph={
                <TypeGlyph
                  type={draft.itemType}
                  className="size-5 text-glyph"
                />
              }
              className="size-11 rounded-sm"
              sizes="44px"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-body line-clamp-2 text-ink">
                {rowOf(draft).title}
              </span>
              <span className="t-cap text-ink-2">{todo(draft, tried)}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
          </button>
        </li>
      ))}
      {more > 0 && (
        <li className="t-cap tabular py-2 text-ink-2">
          And {formatCount(more)} more
        </li>
      )}
    </ul>
  );
}
