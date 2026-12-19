"use client";

import { type ReactNode, useState } from "react";
import { useMutation } from "urql";
import { CalendarDays, ICON_STROKE } from "@/components/app/icons";
import { typeWords } from "@/components/drink-log/type-words";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type BottleFreshnessQuery,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import type { ResultOf } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import {
  draftOf,
  type FreshnessBottle,
  type FreshnessDraft,
  type FreshnessItem,
  freshnessFieldText,
  freshnessPatch,
} from "./freshness";

type Data = ResultOf<typeof BottleFreshnessQuery>;
type BottleItem = NonNullable<
  Extract<NonNullable<Data["cellar"]>, { __typename: "Cellar" }>["item"]
>["item"];

/** The item's keys into the shelf-life table (D29), per type. */
export const freshnessItemOf = (item: BottleItem): FreshnessItem | null => {
  if (item === null || item === undefined) return null;
  const type = item.type;
  // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check -- __typename comes from the API; Coffee, and any item type added later, has no style or form key in the shelf-life table, which is what the default returns
  switch (item.__typename) {
    case "Wine":
      return {
        type,
        style: item.wineStyle ?? null,
        form: null,
        vintageYear:
          item.vintage === null || item.vintage === undefined
            ? null
            : Number(String(item.vintage).slice(0, 4)),
      };
    case "Beer":
      return {
        type,
        style: item.beerStyle ?? null,
        form: null,
        vintageYear: null,
      };
    case "Spirit":
      return {
        type,
        style: item.spiritType ?? null,
        form: null,
        vintageYear: null,
      };
    case "Sake":
      return {
        type,
        style: item.category ?? null,
        form: null,
        vintageYear: item.vintageYear ?? null,
      };
    case "Tea":
      return {
        type,
        style: item.teaCategory ?? null,
        form: item.form ?? null,
        vintageYear: null,
      };
    default:
      return { type, style: null, form: null, vintageYear: null };
  }
};

/** The sheet's date fields, in the type's words (W-20): Added, Opened, then
 * the window (Cellars-Pour `freshness`; Bottled is not on the board). */
const fieldsFor = (
  type: string,
): readonly {
  key: "acquiredOn" | "openedOn" | "drinkFrom" | "drinkUntil";
  label: string;
}[] => {
  const words = typeWords(type);
  return [
    { key: "acquiredOn", label: "Added" },
    { key: "openedOn", label: "Opened" },
    { key: "drinkFrom", label: words.windowFrom },
    { key: "drinkUntil", label: words.windowUntil },
  ];
};

/**
 * A date as the board writes it (FI2-26): "Oct 9, 2025", always with its
 * year (F-84: "Dec 2" beside "Oct 9, 2025" read as ambiguous), or a quiet
 * "Choose" when unset — never the browser's mm/dd/yyyy. The day picker is
 * the platform's, opened by a tap anywhere on the field (a transparent date
 * input over the text), so the field stays one 44 px target.
 */
function DayField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const text = freshnessFieldText(value);
  return (
    <div
      data-slot="day-field"
      className="relative flex h-11 items-center rounded-md border border-edge-2 px-3 focus-within:ring-[3px] focus-within:ring-ring/50"
    >
      <span
        aria-hidden
        className={cn(
          "t-body tabular truncate",
          text ? "text-ink" : "text-ink-3",
        )}
      >
        {text || "Choose"}
      </span>
      {/* Cellars-desktop `item-bottle`: the day picker's glyph at the end. */}
      <CalendarDays
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="ml-auto size-5 shrink-0 text-glyph"
      />
      <input
        id={id}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </div>
  );
}

/**
 * "This bottle"'s fields, once the bottle has been read (`ThisBottleDialog`
 * reads it). Phone: the four days two by two, the cellar row, where it
 * lives, the price. From `md` (the 560 dialog, Cellars-desktop
 * `item-bottle`): where it lives and the price join the grid as its third
 * row, and the cellar row follows it.
 */
export function ThisBottleForm({
  bottle,
  itemType,
  cellarId,
  cellarItemId,
  formId,
  cellarRow,
  onSaved,
  onPending,
}: {
  bottle: FreshnessBottle;
  itemType: string;
  cellarId: string;
  cellarItemId: string;
  formId: string;
  /** The "In <cellar>" row (and its Move), the dialog's. */
  cellarRow: ReactNode;
  onSaved: () => void;
  onPending: (pending: boolean) => void;
}) {
  const [draft, setDraft] = useState<FreshnessDraft>(() => draftOf(bottle));
  const [error, setError] = useState<string | null>(null);
  const [, update] = useMutation(UpdateCellarItemMutation);
  const set = (key: keyof FreshnessDraft) => (value: string) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    const result = freshnessPatch(bottle, draft);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (Object.keys(result.patch).length === 0) {
      onSaved();
      return;
    }
    onPending(true);
    setError(null);
    const response = (
      await update({ cellarId, cellarItemId, input: result.patch })
    ).data?.updateCellarItem;
    onPending(false);
    const unwrapped = unwrapResult(response, "CellarItem");
    if (!unwrapped.ok) {
      setError(unwrapped.error.message);
      return;
    }
    onSaved();
  };

  return (
    <form
      id={formId}
      // FI2-26: the sheet's body already insets by 16 px; the fields line up
      // with the title.
      className="flex flex-col gap-4 pb-4 md:pb-0"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        {fieldsFor(itemType).map((field) => (
          <div key={field.key} className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`fresh-${field.key}`}>{field.label}</Label>
            <DayField
              id={`fresh-${field.key}`}
              value={draft[field.key]}
              onChange={set(field.key)}
            />
          </div>
        ))}
        {/* The cellar row: a door to that shelf (Cellars-Pour `freshness`);
            under the grid from md (Cellars-desktop `item-bottle`). */}
        <div className="col-span-2 md:order-last">{cellarRow}</div>
        <div className="col-span-2 flex min-w-0 flex-col gap-1.5 md:col-span-1">
          <Label htmlFor="fresh-location">Where it lives</Label>
          <Input
            id="fresh-location"
            maxLength={80}
            placeholder="Rack B, row 3"
            value={draft.location}
            onChange={(e) => set("location")(e.target.value)}
          />
        </div>
        {/* F-203 (Cellars-desktop `item-bottle`): one Price field, "48 USD" —
            the amount, then its currency in the same box. */}
        <div className="col-span-2 flex min-w-0 flex-col gap-1.5 md:col-span-1">
          <Label htmlFor="fresh-price">Price</Label>
          <div
            data-slot="price-field"
            className="flex h-11 min-w-0 items-center gap-2 rounded-md border border-edge-2 px-3 focus-within:ring-[3px] focus-within:ring-ring/50"
          >
            <input
              id="fresh-price"
              inputMode="decimal"
              placeholder="48"
              value={draft.price}
              onChange={(e) => set("price")(e.target.value)}
              className="t-body tabular h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
            />
            <input
              id="fresh-currency"
              aria-label="Price currency"
              maxLength={3}
              placeholder="USD"
              autoCapitalize="characters"
              value={draft.currency}
              onChange={(e) => set("currency")(e.target.value)}
              className="t-body h-full w-12 shrink-0 bg-transparent text-right text-ink uppercase outline-none placeholder:text-ink-3"
            />
          </div>
        </div>
      </div>
      {error !== null && (
        <p role="alert" className="t-cap text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
