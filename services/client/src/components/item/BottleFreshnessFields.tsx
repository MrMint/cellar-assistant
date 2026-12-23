"use client";

import { Slider as SliderPrimitive } from "radix-ui";
import { type ReactNode, useRef, useState } from "react";
import { useMutation } from "urql";
import { CalendarDays, ChevronDown, ICON_STROKE } from "@/components/app/icons";
import { typeWords } from "@/components/drink-log/type-words";
import { POUR_LEVEL_CLASSES } from "@/components/pour/PourLevel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type BottleFreshnessQuery,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import type { ResultOf } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  asksLevel,
  currencyOptions,
  draftOf,
  type FreshnessBottle,
  type FreshnessDraft,
  type FreshnessItem,
  freshnessFieldText,
  freshnessPatch,
} from "./freshness";
import { KeptDraftNote } from "./KeptDraftNote";
import { saveWords } from "./save-words";

type Data = ResultOf<typeof BottleFreshnessQuery>;
type BottleItem = NonNullable<
  Extract<NonNullable<Data["cellar"]>, { __typename: "Cellar" }>["item"]
>["item"];

/** The item's keys into the shelf-life table (D29), per type. */
export const freshnessItemOf = (item: BottleItem): FreshnessItem | null => {
  if (item === null || item === undefined) return null;
  const type = item.type;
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

/** The currency last saved on this device, for the next price (ITEM-9). */
const CURRENCY_KEY = "ca.price.currency";

const usualCurrency = (): string => {
  try {
    return globalThis.localStorage?.getItem(CURRENCY_KEY) ?? "USD";
  } catch {
    return "USD";
  }
};

const rememberCurrency = (code: string): void => {
  try {
    globalThis.localStorage?.setItem(CURRENCY_KEY, code);
  } catch {
    // Blocked storage: the next price starts in dollars.
  }
};

/** The price's currency, picked from the real ones (CELLAR-40). */
function CurrencyField({
  stored,
  value,
  onChange,
}: {
  stored: string | null;
  value: string;
  onChange: (code: string) => void;
}) {
  const [options] = useState(() => currencyOptions(stored));
  return (
    <div className="relative -mr-3 flex h-full min-w-11 shrink-0 items-center gap-1 rounded-md pr-3 pl-2 focus-within:ring-[3px] focus-within:ring-ring/50">
      <span aria-hidden className="t-body text-ink">
        {value}
      </span>
      <ChevronDown
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-4 shrink-0 text-glyph"
      />
      <select
        id="fresh-currency"
        aria-label="Price currency"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      >
        {options.map(({ code, name }) => (
          <option key={code} value={code}>
            {code} · {name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** An open bottle's level, set without a pour (ITEM-13). */
function LevelField({
  value,
  onChange,
}: {
  value: number;
  onChange: (level: number) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <Label asChild>
          <span id="fresh-level">How much is left</span>
        </Label>
        <span aria-hidden className="t-body tabular text-ink">
          {value}%
        </span>
      </div>
      <SliderPrimitive.Root
        value={[value]}
        min={1}
        max={100}
        step={1}
        onValueChange={(next) => onChange(next[0] ?? value)}
        className="relative flex h-11 w-full touch-none select-none items-center"
        data-vaul-no-drag=""
      >
        <SliderPrimitive.Track className={POUR_LEVEL_CLASSES.track}>
          <SliderPrimitive.Range className={POUR_LEVEL_CLASSES.range} />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-labelledby="fresh-level"
          aria-valuetext={`${value}% left`}
          className={POUR_LEVEL_CLASSES.thumb}
        />
      </SliderPrimitive.Root>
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
  bottle: current,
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
  // What it opened on: a newer read behind the form is not the person's edit.
  const [bottle] = useState(current);
  const [opened] = useState<FreshnessDraft>(() =>
    draftOf(bottle, usualCurrency()),
  );
  const [draft, setDraft] = useState(opened);
  // XC-2 (L7): only the fields that were changed. The level is left out: kept,
  // it would put back what somebody has poured since.
  const typed = Object.fromEntries(
    Object.entries(draft).filter(
      ([key, value]) =>
        key !== "level" && value !== opened[key as keyof FreshnessDraft],
    ),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const { restored, forget } = useKeptDraft(
    `bottle:${cellarItemId}`,
    Object.keys(typed).length === 0 ? null : typed,
    (kept, now) => {
      const fields = { ...(kept as object | null), ...(now as object | null) };
      setDraft((was) => ({
        ...opened,
        level: was.level,
        ...Object.fromEntries(
          Object.entries(fields).filter(
            ([key, value]) =>
              key in opened && key !== "level" && typeof value === "string",
          ),
        ),
      }));
      return kept !== null;
    },
    formRef,
  );
  // The dates already asked about: saving them again keeps them.
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, update] = useMutation(UpdateCellarItemMutation);
  const set =
    (key: Exclude<keyof FreshnessDraft, "level">) => (value: string) =>
      setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    const result = freshnessPatch(bottle, draft);
    if (!result.ok) {
      feedback("refuse");
      setError(result.error);
      return;
    }
    const dates = `${draft.openedOn} ${draft.acquiredOn}`;
    if (result.ask !== undefined && asked !== dates) {
      feedback("refuse");
      setAsked(dates);
      setError(result.ask);
      return;
    }
    if (Object.keys(result.patch).length === 0) {
      forget();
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
      setError(saveWords(unwrapped.error.code));
      return;
    }
    if (result.patch.priceCurrency)
      rememberCurrency(result.patch.priceCurrency);
    forget();
    onSaved();
  };

  return (
    <form
      ref={formRef}
      id={formId}
      autoComplete="off"
      // FI2-26: the sheet's body already insets by 16 px; the fields line up
      // with the title.
      className="flex flex-col gap-4 pb-4 md:pb-0"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      // The dialog's Cancel, and Discard.
      onReset={(event) => {
        event.preventDefault();
        forget();
        setDraft(opened);
        setError(null);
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
        {asksLevel(bottle, draft) && (
          <div className="col-span-2">
            <LevelField
              value={Math.max(1, draft.level ?? 100)}
              onChange={(level) => setDraft((d) => ({ ...d, level }))}
            />
          </div>
        )}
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
              value={draft.price}
              onChange={(e) => set("price")(e.target.value)}
              className="t-body tabular h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
            />
            <CurrencyField
              stored={bottle.priceCurrency}
              value={draft.currency}
              onChange={set("currency")}
            />
          </div>
        </div>
      </div>
      {error !== null && (
        <p role="alert" className="t-cap text-danger">
          {error}
        </p>
      )}
      {/* Drawn first, but last to focus: a dialog focuses its first control as
          it opens, and Enter on Discard would throw the draft away. */}
      {restored && (
        <KeptDraftNote
          className="order-first"
          onDiscard={() => formRef.current?.reset()}
        />
      )}
    </form>
  );
}
