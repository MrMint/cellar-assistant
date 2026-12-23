"use client";

import { useId, useState } from "react";
import { CountRow } from "@/components/app/CountRow";
import { FilterChip } from "@/components/app/FilterChip";
import {
  AI,
  Cellar,
  Check,
  ChevronDown,
  ChevronRight,
  Keyboard,
  Recipe,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { TypeGlyph } from "@/components/app/TypeChip";
import { KIND_SHEET_ORDER } from "@/components/capture/which-one/KindSheet";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { typeWords } from "@/components/drink-log/type-words";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import {
  addWords,
  type DraftRow,
  type Edits,
  finishPlan,
  kindSpec,
  type Need,
  newTitle,
} from "./needs";

/**
 * Where the capture sheet resumes this draft (`/add?draft=`): `Edit details`
 * (the full form, which holds `Back label`, A-28), and the rows the draft
 * sheet cannot answer yet (`Which one?`, until capresult's `WhichOneSheet`).
 */
export const resumeHref = (row: DraftRow): string => {
  const query = new URLSearchParams({
    draft: row.draft.id,
    type: row.draft.itemType,
  });
  return `/add?${query.toString()}`;
};

/** A field holds something: text, or an attribute bag with a value in it. */
const filled = (value: unknown): boolean =>
  typeof value === "string"
    ? value.trim() !== ""
    : value !== null && typeof value === "object"
      ? Object.values(value).some(filled)
      : value !== undefined && value !== null;

/**
 * F-3 (WALK-A-2): whether the label was read, so `Read from the label` is
 * only said when it is true. A photo alone is not a read: a read that failed
 * (the model unreachable, nothing read) leaves a draft with its picture and
 * no fields, and R-453: fields typed by hand over it are the person's. A read
 * that found something says how sure it was (`confidence`).
 */
export const labelRead = (row: Pick<DraftRow, "draft" | "fields">): boolean =>
  row.draft.imageId !== null &&
  row.draft.confidence != null &&
  Object.values(row.fields).some(filled);

/** A cellar the draft can go into: the `Add to` choice. */
export type DraftCellar = { readonly id: string; readonly name: string };

/**
 * What `Add a bottle` says when something still blocks landing: the sheet
 * has no form (RA-2), so it names where to answer it.
 */
export const blockedWords = (needs: readonly Need[], type: ApiItemType) =>
  needs.includes("name")
    ? "Give it a name in Edit details."
    : needs.includes("style")
      ? `Pick a ${kindSpec(type).style.label.toLowerCase()} in Edit details.`
      : "Add the vintage, or NV, in Edit details.";

const PICK_ROW =
  "flex min-h-14 w-full items-center gap-4 rounded-lg px-2 text-left outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100";

/**
 * L3: the outlined `Add to Home Cellar ▾` that opens {@link AddToSheet}, in
 * the sheet and the pane. `into`: null is no cellar, chosen; undefined is
 * nothing chosen yet. Nothing for a cellar whose name didn't load.
 */
export function AddToButton({
  cellars,
  into,
  disabled,
  onClick,
}: {
  cellars: readonly DraftCellar[];
  into: string | null | undefined;
  disabled?: boolean;
  onClick: () => void;
}) {
  const name = cellars.find((cellar) => cellar.id === into)?.name;
  if (into != null && name === undefined) return null;
  const words =
    into === undefined
      ? "Pick a cellar"
      : into === null
        ? "Not going in a cellar"
        : `Add to ${name}`;
  return (
    <button
      type="button"
      data-slot="draft-into"
      aria-haspopup="dialog"
      aria-label={into === undefined ? words : `${words}, change`}
      disabled={disabled}
      onClick={() => {
        feedback("press");
        onClick();
      }}
      className="inline-flex h-11 min-w-0 max-w-full items-center gap-1 rounded-lg border border-edge-2 pr-2.5 pl-3.5 text-ink outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised disabled:opacity-50"
    >
      <span className="t-head min-w-0 truncate">{words}</span>
      <ChevronDown aria-hidden className="size-5 shrink-0" />
    </button>
  );
}

/**
 * `Add to`: the cellars, then "Don't add to a cellar" (L3). `value` is the
 * one ticked: null is no cellar, chosen; undefined is nothing chosen yet.
 */
export function AddToSheet({
  open,
  onOpenChange,
  cellars,
  value,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cellars: readonly DraftCellar[];
  value: string | null | undefined;
  onPick: (cellarId: string | null) => void;
}) {
  const option = (id: string | null, name: string, line?: string) => {
    const Glyph = id === null ? Recipe : Cellar;
    return (
      <button
        key={id ?? "none"}
        type="button"
        role="option"
        aria-selected={id === value}
        className={PICK_ROW}
        onClick={() => {
          feedback("detent");
          onPick(id);
        }}
      >
        <Glyph aria-hidden className="size-5 shrink-0 text-glyph" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-body truncate text-ink">{name}</span>
          {line !== undefined && (
            <span className="t-cap text-ink-2">{line}</span>
          )}
        </span>
        {id === value && (
          <Check aria-hidden className="size-4 shrink-0 text-act-ink" />
        )}
      </button>
    );
  };
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Add to">
      <div role="listbox" aria-label="Add to" className="flex flex-col pb-2">
        {cellars.map((cellar) => option(cellar.id, cellar.name))}
        {option(null, "Don’t add to a cellar", "Just the catalog")}
      </div>
    </ResponsiveDialog>
  );
}

/**
 * Capture-Place `resume` (F-177, RA-2): the draft sheet, reopened from To
 * finish. The read and one tap: photo, name (`New wine` while it is in
 * question), `Add to <cellar> ▾`, `Read from the label`, the Kind chips,
 * `Edit details ›` (the full form, with Back label, A-28), then `Finish
 * later` and `Add a bottle`. No form. `Delete draft` stays (FR-12, A150).
 * Closing the sheet any other way (drag, scrim, Escape) is `Finish later`.
 */
export function FinishOneSheet({
  row,
  cellars = [],
  into,
  saving,
  error,
  onAdd,
  onCheckIn,
  covered = false,
  onLater,
  onDelete,
  onKind,
  onCellar,
  onCount,
}: {
  row: (DraftRow & { imageUrl?: string | null }) | null;
  /** The cellars it can go into. */
  cellars?: readonly DraftCellar[];
  /**
   * Where it goes: a cellar, null for none (chosen), undefined to be asked.
   * A cellar the person can't add to is not one (R-37, R-100).
   */
  into?: string | null;
  saving: boolean;
  error: string | null;
  /**
   * Land it: the list files it, with Undo. `into` is what was picked for a
   * draft with no cellar: one of the cellars, or null for none.
   */
  onAdd: (row: DraftRow, edits: Edits, into?: string | null) => void;
  /** LB31: check it in instead, for one left waiting at a bar. */
  onCheckIn?: (row: DraftRow, edits: Edits) => void;
  /** Another sheet is up over this one. */
  covered?: boolean;
  /** Keep it in To finish. */
  onLater: (row: DraftRow) => void;
  /** Delete this draft (F-65); the list offers Undo. */
  onDelete: (row: DraftRow) => void;
  /** A Kind chip: the draft becomes that kind. */
  onKind: (row: DraftRow, kind: ApiItemType) => void;
  /** `Add to`: the draft moves to that cellar, or to none. */
  onCellar: (row: DraftRow, cellarId: string | null) => void;
  /** How many it lands as (CAPTURE-13). */
  onCount: (row: DraftRow, count: number) => void;
}) {
  // W1-11 (F-9): the last draft shown stays drawn while the sheet slides
  // away, so closing never swaps its content for a stand-in title.
  const [shown, setShown] = useState(row);
  if (row !== null && row !== shown) setShown(row);
  // `Add to` is up: to move the draft, or because Add had to ask (R-1).
  const [choosing, setChoosing] = useState<"move" | "add" | null>(null);
  // The draft whose count is blank or 0: Add waits for a number (Q3).
  const [uncounted, setUncounted] = useState<string | null>(null);
  if (row === null && uncounted !== null) setUncounted(null);
  const whyId = useId();
  const open = row !== null;
  if (shown === null) return null;

  const type = shown.draft.itemType;
  const name = shown.fields.name?.trim() ?? "";
  const named = name !== "";
  // VN-6: going in no cellar, no bottle is filed, so there are none to count.
  const blank = into !== null && uncounted === shown.draft.id;
  const off = !named || blank;
  const read = labelRead(shown);
  // HOME-11: the draft's name whenever it has one, as its row says.
  const title = named ? shown.title : newTitle(type);
  /** A name read but not confirmed is accepted by Add, as read. */
  const addEdits = (): Edits => (shown.nameInQuestion && named ? { name } : {});
  // F-46 (WALK-B-13): an Add that is off says why before it is pressed, as
  // New cellar's "Add a name first" does; a refusal then says it as an alert.
  const why = error ?? (named ? null : blockedWords(["name"], type));

  const checks = onCheckIn !== undefined && shown.draft.place?.waits === true;
  // W1-7 (F-7): the kind sheet's Finish later, outlined (FR-1). Three don't
  // fit a phone's row, so it goes under Check in and Add.
  const laterButton = (
    <Button
      variant="outline"
      className={cn(checks && "w-full")}
      onClick={() => onLater(shown)}
      disabled={saving}
    >
      Finish later
    </Button>
  );

  return (
    <>
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          if (!next && open && !saving && !covered && choosing === null)
            onLater(shown);
        }}
        title={title}
        hideTitle
        footer={
          <div className="flex w-full flex-wrap items-center gap-3">
            {!checks && laterButton}
            {checks && (
              <Button
                variant="outline"
                className="flex-1"
                disabled={saving}
                aria-disabled={!named || undefined}
                aria-describedby={why === null ? undefined : whyId}
                onClick={() => {
                  if (named) onCheckIn?.(shown, addEdits());
                  else feedback("refuse");
                }}
              >
                Check in
              </Button>
            )}
            <Button
              className={cn(
                "flex-1",
                off &&
                  "bg-raised text-ink-3 hover:bg-raised active:scale-100 aria-disabled:opacity-100",
              )}
              aria-disabled={off || undefined}
              aria-describedby={why === null ? undefined : whyId}
              aria-busy={saving || undefined}
              onClick={() => {
                if (saving) return;
                if (blank) {
                  feedback("refuse");
                  return;
                }
                if (
                  into === undefined &&
                  finishPlan(shown.draft, addEdits()).complete
                ) {
                  setChoosing("add");
                  return;
                }
                onAdd(shown, addEdits(), into);
              }}
            >
              {saving ? <Spinner aria-hidden className="size-4" /> : null}
              {saving ? "Adding" : addWords(shown.draft, into)}
            </Button>
            {checks && laterButton}
          </div>
        }
      >
        <div data-slot="finish-one" className="flex flex-col gap-4 pt-3 pb-2">
          <div className="flex items-start gap-3">
            <DraftThumb
              imageUrl={shown.imageUrl}
              glyph={
                read ? (
                  <TypeGlyph type={type} className="size-8 text-glyph" />
                ) : (
                  <Keyboard aria-hidden className="size-7 text-glyph" />
                )
              }
              className="size-[72px] rounded-sm"
            />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
              <p className="t-title m-0 line-clamp-2 wrap-break-word font-light text-ink">
                {title}
              </p>
              <AddToButton
                cellars={cellars}
                into={into}
                disabled={saving}
                onClick={() => setChoosing("move")}
              />
            </div>
          </div>
          {read && (
            <p className="t-cap m-0 flex items-center gap-1 text-ink-2">
              <AI aria-hidden className="size-4" />
              Read from the label
            </p>
          )}
          <div className="flex flex-col gap-2">
            <span className="t-micro text-ink-2">Kind</span>
            {/* biome-ignore lint/a11y/useSemanticElements: the board's chip rail is a role="group" */}
            <div
              role="group"
              aria-label="Kind"
              data-slot="draft-kinds"
              className="grid grid-cols-3 gap-2"
            >
              {KIND_SHEET_ORDER.map((kind) => (
                <FilterChip
                  key={kind}
                  selected={kind === type}
                  disabled={saving}
                  onClick={() => {
                    if (kind === type) return;
                    onKind(shown, kind);
                  }}
                  className="justify-center"
                >
                  {itemTypeLabel(kind)}
                </FilterChip>
              ))}
            </div>
          </div>
          {into !== null && (
            <CountRow
              key={shown.draft.id}
              noun={typeWords(type).containers}
              value={blank ? null : (shown.draft.quantity ?? 1)}
              busy={saving}
              onChange={(count) => {
                setUncounted(count === null ? shown.draft.id : null);
                if (count !== null) onCount(shown, count);
              }}
            />
          )}
          {why !== null && (
            <p
              id={whyId}
              role={error === null ? undefined : "alert"}
              className={cn(
                "t-cap m-0",
                error === null ? "text-ink-2" : "text-danger",
              )}
            >
              {why}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {/* O-4: ink text with a chevron, outlined (FR-1). */}
            <Button variant="outline" asChild>
              <Link
                href={resumeHref(shown)}
                underline="none"
                onClick={() => feedback("press")}
              >
                Edit details
                <ChevronRight aria-hidden />
              </Link>
            </Button>
            {/* ADD-77: danger is text and outline. Button fires its own cue. */}
            <Button
              variant="outline"
              onClick={() => onDelete(shown)}
              disabled={saving}
              className="ml-auto border-danger text-danger"
            >
              Delete draft
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
      <AddToSheet
        open={open && choosing !== null}
        onOpenChange={(next) => {
          if (!next) setChoosing(null);
        }}
        cellars={cellars}
        value={into}
        onPick={(next) => {
          const add = choosing === "add";
          setChoosing(null);
          if (add) onAdd(shown, addEdits(), next);
          else if (next !== into) onCellar(shown, next);
        }}
      />
    </>
  );
}
