"use client";

import { type ReactNode, useId } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { EmptyState } from "@/components/app/EmptyState";
import { Check, ChevronRight, Decrease } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import { formatCount } from "@/components/cellar/list/model";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import { type ReadyGroup, readyFacts, readyName } from "./finish-many";
import type { LoadedDraft } from "./load";

/**
 * A tick box with a 44 target. Its fill is ink: teal is the one button's.
 * `mixed` is a group with some of its drinks cleared.
 */
function Tick({
  checked,
  label,
  onClick,
}: {
  checked: boolean | "mixed";
  label: string;
  onClick: () => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a native box has no 44 target and no mixed state of its own
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        feedback("toggle");
        onClick();
      }}
      className="-mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-md outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
    >
      <span
        aria-hidden
        className={cn(
          "flex size-5.5 items-center justify-center rounded-sm border [&_svg]:size-4",
          checked === false
            ? "border-ink-3"
            : "border-ink bg-ink text-background",
        )}
      >
        {checked === "mixed" ? <Decrease /> : checked ? <Check /> : null}
      </span>
    </button>
  );
}

export type ChooserProps = {
  /** Null while they are read. */
  groups: readonly ReadyGroup<LoadedDraft>[] | null;
  failed: boolean;
  onRetry: () => void;
  cleared: ReadonlySet<string>;
  onSet: (ids: readonly string[], chosen: boolean) => void;
  onOpen: (draft: LoadedDraft) => void;
};

/**
 * Finish-many `choosing`: every ready drink, by cellar, ticked. The box
 * ticks; the row opens the draft.
 */
export function ChooserList({
  groups,
  failed,
  onRetry,
  cleared,
  onSet,
  onOpen,
}: ChooserProps) {
  const id = useId();
  if (failed) {
    return (
      <EmptyState
        title="Couldn’t load these"
        action={
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    );
  }
  if (groups === null) {
    return (
      <div role="status" aria-label="Loading the drinks" className="pb-4">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center gap-3 py-2.5">
            <Skeleton className="size-11 rounded-sm" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 pb-4">
      {groups.map(({ id: cellarId, name, drafts }) => {
        const ids = drafts.map((draft) => draft.id);
        const chosen = ids.filter((each) => !cleared.has(each)).length;
        const all = chosen === ids.length;
        const heading = `${id}-${cellarId ?? "none"}`;
        return (
          <section key={heading} aria-labelledby={heading}>
            <div className="flex min-h-13 items-center gap-3 border-b border-hair">
              <h3
                id={heading}
                className="t-section m-0 min-w-0 flex-1 wrap-break-word text-ink"
              >
                {name}
              </h3>
              <span className="t-body tabular shrink-0 text-ink-2">
                {all
                  ? formatCount(ids.length)
                  : `${formatCount(chosen)} of ${formatCount(ids.length)}`}
              </span>
              <Tick
                checked={all ? true : chosen === 0 ? false : "mixed"}
                label={`All ${ids.length} for ${name}`}
                onClick={() => onSet(ids, !all)}
              />
            </div>
            <ul
              // biome-ignore lint/a11y/noRedundantRoles: `list-none` drops the role in WebKit
              role="list"
              className="m-0 list-none divide-y divide-hair p-0"
            >
              {drafts.map((draft) => {
                const title = readyName(draft);
                return (
                  <li key={draft.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      data-slot="ready-row"
                      aria-haspopup="dialog"
                      onClick={() => {
                        feedback("press");
                        onOpen(draft);
                      }}
                      className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 text-left outline-none focus-visible:bg-raised active:bg-raised"
                    >
                      <DraftThumb
                        imageUrl={draft.imageUrl}
                        glyph={
                          <TypeGlyph
                            type={draft.itemType}
                            className="size-5 text-glyph"
                          />
                        }
                        className="size-11 rounded-sm max-[359px]:size-9"
                        sizes="44px"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="t-body truncate text-ink max-[359px]:line-clamp-2 max-[359px]:whitespace-normal">
                          {title}
                        </span>{" "}
                        <span className="t-cap tabular truncate text-ink-2">
                          {readyFacts(draft)}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden
                        className="size-4 shrink-0 text-ink-3"
                      />
                    </button>
                    <Tick
                      checked={!cleared.has(draft.id)}
                      label={title}
                      onClick={() => onSet([draft.id], cleared.has(draft.id))}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function TickAll({ none, onClick }: { none: boolean; onClick: () => void }) {
  return (
    <Button variant="quiet" onClick={onClick}>
      {none ? "Choose all" : "Clear all"}
    </Button>
  );
}

type HostProps = ChooserProps & {
  title: string;
  /** Nothing is ticked: Clear all gives way to its reverse. */
  none: boolean;
  onAll: () => void;
  note: ReactNode;
  add: ReactNode;
};

/** The phone's: a sheet, with the button pinned under the list. */
export function ChooserSheet({
  open,
  onOpenChange,
  title,
  none,
  onAll,
  note,
  add,
  ...list
}: HostProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      headerAction={<TickAll none={none} onClick={onAll} />}
      footer={
        <div className="flex flex-col gap-2">
          {note}
          <div className="flex">{add}</div>
        </div>
      }
    >
      <ChooserList {...list} />
    </BottomSheet>
  );
}

/** The desktop's: the pane beside the drafts, up while its card is current. */
export function ChooserPane({
  title,
  sub,
  none,
  onAll,
  note,
  add,
  ...list
}: HostProps & { sub: string | null }) {
  return (
    <aside
      data-slot="ready-pane"
      aria-label={title}
      className="flex h-full w-110 flex-col border-l border-hair bg-card text-ink xl:w-140"
    >
      <div className="flex items-start gap-3 px-6 pt-4 pb-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="t-screen tabular m-0 wrap-break-word text-ink">
            {title}
          </h2>
          {sub !== null && (
            <p className="t-cap tabular m-0 text-ink-2">{sub}</p>
          )}
        </div>
        <TickAll none={none} onClick={onAll} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6">
        <ChooserList {...list} />
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-hair px-6 py-4">
        {note}
        <div className="flex">{add}</div>
      </div>
    </aside>
  );
}
