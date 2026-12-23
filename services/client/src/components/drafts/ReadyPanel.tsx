"use client";

import { Cellar } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import { BatchPhotos } from "@/components/batch/BatchPanel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ToFinishSummary } from "@/lib/api/to-finish";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import {
  addWords,
  bottles,
  bottlesOf,
  catalogWords,
  chosenTitle,
  READY_PHOTOS,
  type ReadyCount,
  readyTitle,
} from "./finish-many";
import type { LoadedDraft } from "./load";
import type { Draft } from "./needs";

/** What the last press of Add came back with. */
export type AddNote = {
  readonly words: string;
  readonly tone: "changed" | "error";
};

/** The drinks' photos, a glyph where one has none; `total` counts them all. */
export function ReadyPhotos({
  drafts,
  total,
}: {
  drafts: readonly LoadedDraft[];
  total: number;
}) {
  if (drafts.length === 0) return null;
  const shown = drafts.slice(
    0,
    total > READY_PHOTOS ? READY_PHOTOS - 1 : READY_PHOTOS,
  );
  return (
    <BatchPhotos more={Math.max(0, total - shown.length)}>
      {shown.map((draft) => (
        <DraftThumb
          key={draft.id}
          imageUrl={draft.imageUrl}
          glyph={
            <TypeGlyph type={draft.itemType} className="size-5 text-glyph" />
          }
          sizes="120px"
        />
      ))}
    </BatchPhotos>
  );
}

/** The solid Add: off with nothing to add, and while offline. */
export function AddReady({
  count,
  busy,
  offline,
  onAdd,
  className,
}: {
  count: { readonly drinks: number; readonly bottles: number };
  busy: boolean;
  offline: boolean;
  onAdd: () => void;
  className?: string;
}) {
  return (
    <Button
      // Its own width first, so at 200% text it takes a line of its own.
      className={cn("min-w-0 grow", className)}
      disabled={busy || offline || count.drinks === 0}
      aria-busy={busy || undefined}
      onClick={() => {
        feedback("success");
        onAdd();
      }}
    >
      {busy && <Spinner aria-hidden />}
      {addWords(count)}
    </Button>
  );
}

export function AddNoteLine({ note }: { note: AddNote | null }) {
  // Always there, so what comes to stand in it is read out.
  return (
    <p
      role="status"
      className={cn(
        "t-cap tabular m-0 empty:hidden",
        note?.tone === "error" ? "text-danger" : "text-ink",
      )}
    >
      {note?.words}
    </p>
  );
}

/**
 * Finish-many `to-finish`: everything that needs nothing, in one panel. How
 * many, where they go, and one button. The cellar lines are facts until the
 * bottles are in.
 */
export function ReadyPanel({
  summary,
  chosen,
  cleared,
  photos,
  busy,
  offline,
  note,
  onChoose,
  onAdd,
}: {
  summary: ToFinishSummary;
  /** What the button says: the ready ones, less any cleared in the chooser. */
  chosen: ReadyCount;
  cleared: ReadonlyMap<string, Draft>;
  photos: readonly LoadedDraft[];
  busy: boolean;
  offline: boolean;
  note: AddNote | null;
  onChoose: () => void;
  onAdd: () => void;
}) {
  const catalog = catalogWords(summary);
  const out = [...cleared.values()];
  const where = summary.cellars
    .map(({ cellar, bottles: n }) => ({
      cellar,
      bottles:
        n -
        out
          .filter(({ cellarId }) => cellarId === cellar?.id)
          .reduce((sum, draft) => sum + bottlesOf(draft), 0),
    }))
    .filter((each) => each.bottles > 0);
  return (
    <section
      aria-labelledby="ready-panel-title"
      data-slot="ready-panel"
      className="flex flex-col gap-3 rounded-md bg-card p-4"
    >
      <ReadyPhotos drafts={photos} total={summary.readyDrinks} />
      <div className="flex flex-col gap-1">
        <h2
          id="ready-panel-title"
          className="t-screen tabular m-0 wrap-break-word text-ink"
        >
          {out.length === 0
            ? readyTitle(summary)
            : chosenTitle(chosen.drinks, summary.readyDrinks)}
        </h2>
        {catalog !== null && (
          <p className="t-cap tabular m-0 text-ink-2">{catalog}</p>
        )}
      </div>
      {where.length > 0 && (
        <ul
          // biome-ignore lint/a11y/noRedundantRoles: `list-none` drops the role in WebKit
          role="list"
          aria-label="Where they go"
          className="m-0 flex list-none flex-col divide-y divide-hair p-0"
        >
          {where.map(({ cellar, bottles: n }) => (
            <li
              key={cellar?.id ?? "deleted"}
              className="flex min-h-11 items-center gap-3"
            >
              <Cellar aria-hidden className="size-5 shrink-0 text-ink-3" />
              <span className="t-body line-clamp-2 min-w-0 flex-1 text-ink">
                {cellar?.name ?? "A deleted cellar"}
              </span>
              <span className="t-body tabular shrink-0 text-ink-2">
                {bottles(n)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <AddNoteLine note={note} />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          aria-haspopup="dialog"
          disabled={busy}
          onClick={onChoose}
        >
          Choose
        </Button>
        <AddReady count={chosen} busy={busy} offline={offline} onAdd={onAdd} />
      </div>
    </section>
  );
}

/** Finish-many `desk-to-finish`: the same as a row, its chooser in the pane. */
export function ReadyCard({
  summary,
  chosen,
  photos,
  selected,
  onOpen,
}: {
  summary: ToFinishSummary;
  chosen: ReadyCount;
  photos: readonly LoadedDraft[];
  selected: boolean;
  /** `byKeyboard`: focus goes into the pane too, past every row. */
  onOpen: (byKeyboard: boolean) => void;
}) {
  return (
    <button
      type="button"
      data-slot="ready-card"
      aria-current={selected ? "true" : undefined}
      onClick={(event) => {
        feedback("press");
        onOpen(event.detail === 0);
      }}
      className={cn(
        "flex w-full items-center gap-4 rounded-lg border p-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2",
        selected
          ? "border-ink bg-sel"
          : "border-edge-2 bg-card hover:bg-raised",
      )}
    >
      <span aria-hidden className="hidden shrink-0 gap-1 lg:flex">
        {photos.slice(0, READY_PHOTOS - 1).map((draft) => (
          <DraftThumb
            key={draft.id}
            imageUrl={draft.imageUrl}
            glyph={
              <TypeGlyph type={draft.itemType} className="size-5 text-glyph" />
            }
            className="h-13 w-14 rounded-sm"
            sizes="56px"
          />
        ))}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-section tabular text-ink">
          {chosen.drinks === summary.readyDrinks
            ? readyTitle(summary)
            : chosenTitle(chosen.drinks, summary.readyDrinks)}
        </span>{" "}
        <span className="t-cap tabular text-ink-2">
          {bottles(chosen.bottles)}
        </span>
      </span>
    </button>
  );
}
