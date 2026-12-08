"use client";

import { useEffect, useId, useState } from "react";
import { AI, Camera, Keyboard } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { FormField } from "@/components/app/parts/Field";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { TypeGlyph } from "@/components/app/TypeChip";
import { typeWords } from "@/components/drink-log/type-words";
import { ITEM_FORM_RULES } from "@/components/item-api/itemFormRules";
import { useReferenceOptions } from "@/components/item-api/useReferenceOptions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { backLabelHref } from "@/lib/capture/back-label";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import {
  type DraftRow,
  type Edits,
  kindSpec,
  type Need,
  newTitle,
} from "./needs";

const SELECT =
  "t-body h-11 w-full appearance-none rounded-md border border-edge-2 bg-card px-3 text-ink outline-none focus-visible:border-act-ink";

/**
 * Where the capture sheet resumes this draft (`/add?draft=`): `More fields`,
 * `Back label` (the capture sheet's back-label door), and the rows the draft
 * sheet cannot answer yet (`Which one?`, until capresult's `WhichOneSheet`).
 */
export const resumeHref = (row: DraftRow): string => {
  const query = new URLSearchParams({
    draft: row.draft.id,
    type: row.draft.itemType,
  });
  return `/add?${query.toString()}`;
};

/**
 * H5-5 / H5-107: `Back label` reopens the draft with its back-label camera
 * already open (`back=1`), so the shutter is one tap away.
 */
export const backLabelResumeHref = (row: DraftRow): string =>
  backLabelHref({ draftId: row.draft.id, itemType: row.draft.itemType });

/**
 * The fields the sheet asks (FI1-7, Add-bottle `resume`): always the Name
 * (tagged `Check this` while it is in question), then a style or a wine's
 * vintage only when the server refuses the draft without it (NOT NULL, X19).
 * RA-11: nothing optional is asked here; the bottle page asks it.
 */
export const asksOf = (row: DraftRow): Need[] => [
  "name",
  ...row.needs.filter((need) => need !== "name"),
];

/**
 * Add-bottle `resume` (ADD-70, ADD-77; Capture-Place `resume`): the draft
 * sheet, reopened from To finish. Photo, title (`New wine` while the name is
 * in question), how it was read, then only the fields that block landing or
 * that the read is unsure of (`Check this`). `Back label` and `More fields`
 * go on to the capture sheet. The footer is `Finish later` and `Add a
 * bottle`; the primary never counts, and is off only while the name is
 * blank. Closing the sheet any other way (drag, scrim, Escape) is `Finish
 * later` too: it keeps the draft, and what was typed.
 */
export function FinishOneSheet({
  row,
  saving,
  error,
  onAdd,
  onLater,
  onDelete,
}: {
  row: (DraftRow & { imageUrl?: string | null }) | null;
  saving: boolean;
  error: string | null;
  /** Land it: the list files it, with Undo. */
  onAdd: (row: DraftRow, edits: Edits) => void;
  /** Keep it in To finish, with what was typed. */
  onLater: (row: DraftRow, edits: Edits) => void;
  /** Delete this draft (F-65); the list offers Undo. */
  onDelete: (row: DraftRow) => void;
}) {
  const [edits, setEdits] = useState<Edits>({});
  // W1-11 (F-9): the last draft shown stays drawn while the sheet slides
  // away, so closing never swaps its content for a stand-in title.
  const [shown, setShown] = useState(row);
  if (row !== null && row !== shown) setShown(row);
  const open = row !== null;
  const draftId = shown?.draft.id ?? null;
  // A fresh sheet for each draft.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per draft
  useEffect(() => {
    setEdits({});
  }, [draftId]);

  const ids = useId();
  const { optionsFor } = useReferenceOptions();

  if (shown === null) return null;
  return (
    <SheetFor
      key={shown.draft.id}
      row={shown}
      open={open}
      edits={edits}
      setEdits={setEdits}
      ids={ids}
      optionsFor={optionsFor}
      saving={saving}
      error={error}
      onAdd={onAdd}
      onLater={onLater}
      onDelete={onDelete}
    />
  );
}

function SheetFor({
  row,
  open,
  edits,
  setEdits,
  ids,
  optionsFor,
  saving,
  error,
  onAdd,
  onLater,
  onDelete,
}: {
  row: DraftRow & { imageUrl?: string | null };
  open: boolean;
  edits: Edits;
  setEdits: (update: (current: Edits) => Edits) => void;
  ids: string;
  optionsFor: ReturnType<typeof useReferenceOptions>["optionsFor"];
  saving: boolean;
  error: string | null;
  onAdd: (row: DraftRow, edits: Edits) => void;
  onLater: (row: DraftRow, edits: Edits) => void;
  onDelete: (row: DraftRow) => void;
}) {
  const type = row.draft.itemType;
  const spec = kindSpec(type);
  const styleField = ITEM_FORM_RULES[type].attributes.find(
    (field) => field.key === spec.style.key,
  );
  const styleOptions = styleField === undefined ? [] : optionsFor(styleField);
  const asks = asksOf(row);
  const nameValue = edits.name ?? row.fields.name ?? "";
  const named = nameValue.trim() !== "";
  const read = row.draft.imageId !== null;
  const [yearText, setYearText] = useState("");
  // FI1-7: "New <kind>" while the name is in question, then the name.
  const title = row.nameInQuestion ? newTitle(type) : row.title;

  const idOf = (need: Need) => `${ids}-${need}`;
  const set = (patch: Edits) =>
    setEdits((current) => ({ ...current, ...patch }));
  /** A name in question that was left as read is accepted by Add. */
  const finalEdits = (): Edits =>
    row.nameInQuestion && edits.name === undefined && named
      ? { ...edits, name: nameValue }
      : edits;

  const field = (need: Need) => {
    switch (need) {
      case "name":
        return (
          <FormField
            key={need}
            label="Name"
            htmlFor={idOf(need)}
            check={row.nameInQuestion && edits.name === undefined}
          >
            <Input
              id={idOf(need)}
              value={nameValue}
              onChange={(event) => set({ name: event.target.value })}
              autoComplete="off"
              maxLength={200}
            />
          </FormField>
        );
      case "style":
        return (
          <FormField key={need} label={spec.style.label} htmlFor={idOf(need)}>
            <select
              id={idOf(need)}
              className={cn(SELECT, edits.style ? "" : "text-ink-3")}
              value={edits.style ?? ""}
              onChange={(event) => {
                feedback("tick");
                set({ style: event.target.value });
              }}
            >
              <option value="">Pick one</option>
              {styleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {spec.style.words(option.value)}
                </option>
              ))}
            </select>
          </FormField>
        );
      case "vintage": {
        const nv = edits.vintage === "NV";
        return (
          <FormField key={need} label="Vintage" htmlFor={idOf(need)}>
            <div className="flex gap-2">
              <Input
                id={idOf(need)}
                inputMode="numeric"
                placeholder="Year"
                value={nv ? "" : yearText}
                disabled={nv}
                onChange={(event) => {
                  setYearText(event.target.value);
                  const year = Number.parseInt(event.target.value, 10);
                  set({
                    vintage:
                      Number.isFinite(year) && year > 1800 && year < 2200
                        ? year
                        : null,
                  });
                }}
                className="tabular flex-1"
              />
              <button
                type="button"
                aria-pressed={nv}
                onClick={() => {
                  feedback("toggle");
                  set({ vintage: nv ? null : "NV" });
                }}
                className={cn(
                  "t-head h-11 shrink-0 rounded-md border px-3.5 text-ink transition-transform active:scale-97 motion-reduce:active:scale-100",
                  nv ? "border-ink bg-sel" : "border-edge-2 bg-transparent",
                )}
              >
                No vintage
              </button>
            </div>
          </FormField>
        );
      }
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && open && !saving) onLater(row, edits);
      }}
      title={title}
      hideTitle
      footer={
        <div className="flex w-full items-center gap-3">
          {/* W1-7 (F-7): the kind sheet's Finish later, outlined (FR-1). */}
          <Button
            variant="outline"
            onClick={() => onLater(row, edits)}
            disabled={saving}
          >
            Finish later
          </Button>
          <Button
            className={cn(
              "flex-1",
              !named &&
                "bg-raised text-ink-3 hover:bg-raised active:scale-100 aria-disabled:opacity-100",
            )}
            aria-disabled={!named || undefined}
            aria-busy={saving || undefined}
            onClick={() => {
              if (!named || saving) {
                feedback("refuse");
                return;
              }
              onAdd(row, finalEdits());
            }}
          >
            {saving ? <Spinner aria-hidden className="size-4" /> : null}
            {saving ? "Adding" : `Add a ${typeWords(type).container}`}
          </Button>
        </div>
      }
    >
      <div data-slot="finish-one" className="flex flex-col gap-5 pb-2">
        <div className="flex items-start gap-3">
          <DraftThumb
            imageUrl={row.imageUrl}
            glyph={
              read ? (
                <TypeGlyph type={type} className="size-8 text-glyph" />
              ) : (
                <Keyboard aria-hidden className="size-7 text-glyph" />
              )
            }
            className="size-[72px] rounded-sm"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="t-title m-0 line-clamp-2 wrap-break-word font-light text-ink">
              {title}
            </p>
            {read && (
              <p className="t-cap m-0 flex items-center gap-1 text-ink-2">
                <AI aria-hidden className="size-3.5" />
                Read from the label
              </p>
            )}
          </div>
        </div>
        {asks.map(field)}
        {error !== null && (
          <p role="alert" className="t-cap m-0 text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" asChild>
            <Link
              href={backLabelResumeHref(row)}
              underline="none"
              onClick={() => feedback("press")}
            >
              <Camera aria-hidden />
              Back label
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link
              href={resumeHref(row)}
              underline="none"
              onClick={() => feedback("press")}
            >
              More fields
            </Link>
          </Button>
          {/* ADD-77: danger is text and outline. Button fires its own cue. */}
          <Button
            variant="outline"
            onClick={() => onDelete(row)}
            disabled={saving}
            className="ml-auto border-danger text-danger"
          >
            Delete draft
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}
