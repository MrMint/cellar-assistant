"use client";

import { type ReactNode, useId, useState } from "react";
import { useMutation } from "urql";
import { AI } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { MorphTitle } from "@/components/app/RouteTransition";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { UpdateItemMutation } from "@/lib/api/items";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import { ItemEditSheet } from "./ItemForm";
import { type CheckField, confirmCheckVariables } from "./item-page-model";
import { useRefreshAfterWrite } from "./parts/pane-refresh";

/** A description longer than this folds to three lines with More (CEL-78). */
export const DESCRIPTION_FOLD = 130;

/**
 * The hero's one meta line (CEL-69, ITM-65): "2019 · Zinfandel · 14.5% ·
 * Ridge" — year, style and strength first, the maker last. Country and region
 * are About's. Blank phrases and a maker the phrases already name drop out.
 */
export const heroMetaLine = (
  phrases: readonly (string | null | undefined)[],
  maker: string | null,
): string => {
  const shown = phrases.filter(
    (phrase): phrase is string =>
      phrase !== null &&
      phrase !== undefined &&
      phrase.trim() !== "" &&
      phrase !== maker,
  );
  return (maker === null ? shown : [...shown, maker]).join(" · ");
};

/**
 * The item page's hero (Cellars-Pour / Cellar-flow, RA-14):
 *
 * - **With a photo** (CEL-78): the photo runs the column's width at 240 under
 *   the bar's glass discs and fades into the page; the owner's "Update photo"
 *   chip sits on it (`ItemImage`). The name sits *below* it, never on it.
 * - **Without one** (ITM-1, CEL-67, ITM-30): no hero at all — a 72×96 plate
 *   beside the name ("Add photo" for the bottle's owner, the type's glyph
 *   alone for anyone else, D19), so the verdict and the bottle block sit
 *   above the fold.
 *
 * Under the name, one meta line (CEL-69); then the description, folded to
 * three lines with More / Less when it runs long (CEL-78); then `after`
 * (RA-11's check card). The heart lives at the end of the stars row now
 * (CEL-70), and the bottle's state is the bottle block's, not a line here
 * (ITM-87).
 *
 * From `md` (and in the desktop pane) the picture is a rounded square beside
 * the words.
 */
export function ItemHero({
  name,
  meta,
  picture,
  plate,
  description,
  after,
  bleed = true,
  pane = false,
}: {
  name: string;
  /** The finished meta line (`heroMetaLine`). */
  meta: string;
  /** The photo (`ItemImage` or the bottle's capture tile), or null for none. */
  picture: ReactNode | null;
  /** With no photo: the 72×96 plate beside the name. */
  plate?: ReactNode;
  /** The item's description; nothing when it has none. */
  description?: string | null;
  /** Under the words: the check card (RA-11). */
  after?: ReactNode;
  /** Runs edge to edge under the bar on a phone; off in the desktop pane. */
  bleed?: boolean;
  /** In the desktop pane, whose own photo is the picture: words only (F-5). */
  pane?: boolean;
}) {
  const bare = picture === null;
  return (
    <header
      data-testid="item-hero"
      data-bare={bare ? "" : undefined}
      className={cn(
        "flex flex-col gap-4",
        !pane && !bare && "md:flex-row md:items-end md:gap-6",
        // A bare hero leaves the bar's 56 px clear (the discs sit on it).
        !pane && bare && bleed && "pt-12 md:pt-0",
      )}
    >
      {!pane && !bare && (
        <div
          data-slot="item-hero-picture"
          className={
            bleed
              ? "relative -mx-4 -mt-4 overflow-hidden md:mx-0 md:mt-0 md:w-64 md:shrink-0 md:rounded-lg"
              : "relative w-40 shrink-0 overflow-hidden rounded-lg"
          }
        >
          {picture}
          {bleed && (
            // The fade into the page under the photo (phone only).
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[88px] bg-linear-to-b from-transparent to-background md:hidden"
            />
          )}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex items-center gap-4">
          {!pane && bare && plate}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {/* B05: where a card's title lands (named for this page's path). */}
            <MorphTitle>
              <h1
                data-slot="item-title"
                className="min-w-0 break-words font-light text-[34px] text-ink leading-[38px] tracking-[-0.025em]"
              >
                {name}
              </h1>
            </MorphTitle>
            {meta !== "" && (
              <p
                data-slot="item-subtitle"
                className="t-cap tabular truncate text-ink-2"
              >
                {meta}
              </p>
            )}
          </div>
        </div>
        {description != null && description.trim() !== "" && (
          <HeroDescription text={description.trim()} />
        )}
        {after}
      </div>
    </header>
  );
}

/** CEL-78: three lines and More, when it runs past `DESCRIPTION_FOLD`. */
function HeroDescription({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const folds = text.length > DESCRIPTION_FOLD;
  return (
    <div className="-mt-2 flex flex-col items-start">
      <p
        id={id}
        data-slot="item-description"
        className={cn(
          "t-body whitespace-pre-line text-ink-2",
          folds && !open && "line-clamp-3",
        )}
      >
        {text}
      </p>
      {folds && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((was) => !was)}
          className="t-head -mt-1.5 -mb-3 -ml-2.5 inline-flex min-h-11 items-center rounded-md px-2.5 text-act-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-raised"
        >
          {open ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

/**
 * RA-11 (ADD-68): the check card under the title, for the item's creator —
 * the label read's guesses asked one at a time: "Read from the label · 1 of
 * 2", then "Style · Geuze" with Change and Looks right. Looks right records
 * the guess as confirmed (`updateItem`'s `confirmedFields`, changing no
 * value); Change opens the Edit item sheet. A missing optional field is
 * asked here too once the read reports one; today the API names only
 * guesses (`Item.unconfirmedFields`).
 */
export function CheckCard({
  itemId,
  type,
  fields,
}: {
  itemId: string;
  type: ApiItemType;
  fields: readonly CheckField[];
}) {
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [, updateItem] = useMutation(UpdateItemMutation);
  const refresh = useRefreshAfterWrite();
  const left = fields.filter((field) => !settled.has(field.key));
  const field = left[0];
  if (field === undefined) return null;
  const position = fields.length - left.length + 1;
  const head =
    fields.length > 1
      ? `Read from the label · ${position} of ${fields.length}`
      : "Read from the label";

  const confirm = async () => {
    const variables = confirmCheckVariables(
      { itemId, type, unconfirmed: fields.map((one) => one.key) },
      field.key,
    );
    if (variables === null) return;
    setBusy(true);
    const response = await updateItem(variables);
    setBusy(false);
    const saved = response.error
      ? {
          ok: false as const,
          message: failureFromTransport(response.error).message,
        }
      : (() => {
          const result = unwrapResult(
            response.data?.updateItem,
            "MutationUpdateItemSuccess",
          );
          return result.ok
            ? { ok: true as const }
            : { ok: false as const, message: result.error.message };
        })();
    if (!saved.ok) {
      notify("Couldn’t save that", {
        tone: "error",
        description: saved.message,
      });
      return;
    }
    setSettled((was) => new Set([...Array.from(was), field.key]));
    if (left.length === 1) refresh();
  };

  return (
    <section
      aria-label={head}
      data-testid="check-card"
      className="flex flex-col gap-3 rounded-lg border border-edge bg-card px-4 pt-3 pb-4"
    >
      <p className="t-micro tabular flex min-h-6 items-center gap-1.5 text-ink-2">
        <AI aria-hidden className="size-3.5 text-act-ink" />
        {head}
      </p>
      <p className="t-head tabular text-ink">
        {field.label} · {field.value}
      </p>
      <div className="flex gap-3">
        <Button
          variant="outline"
          className="w-28 flex-none border-ink-2"
          aria-label={`Change the ${field.label.toLowerCase()}`}
          onClick={() => setEditing(true)}
        >
          Change
        </Button>
        <Button
          className="flex-1"
          aria-label={`${field.label} ${field.value}: looks right`}
          aria-busy={busy || undefined}
          disabled={busy}
          onClick={() => void confirm()}
        >
          {busy ? "Saving" : "Looks right"}
        </Button>
      </div>
      <ItemEditSheet
        open={editing}
        onOpenChange={setEditing}
        itemId={itemId}
        type={type}
      />
    </section>
  );
}
