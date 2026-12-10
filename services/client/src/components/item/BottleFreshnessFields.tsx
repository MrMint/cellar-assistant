"use client";

import { useState } from "react";
import { useMutation, useQuery } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { ChevronRight, Home } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { blockNoun } from "@/components/cellar/bottle-state";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { typeWords } from "@/components/drink-log/type-words";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BottleFreshnessFragment,
  BottleFreshnessQuery,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { type ResultOf, readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import {
  draftOf,
  type FreshnessBottle,
  type FreshnessDraft,
  type FreshnessItem,
  freshnessDayText,
  freshnessPatch,
} from "./freshness";
import { LoadingButton } from "./LoadingButton";

type Data = ResultOf<typeof BottleFreshnessQuery>;
type BottleItem = NonNullable<
  Extract<NonNullable<Data["cellar"]>, { __typename: "Cellar" }>["item"]
>["item"];

/** The item's keys into the shelf-life table (D29), per type. */
export const freshnessItemOf = (item: BottleItem): FreshnessItem | null => {
  if (item === null || item === undefined) return null;
  const type = item.type as ApiItemType;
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
 * A date as the board writes it (FI2-26): "Oct 9, 2025", or a quiet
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
  const text = freshnessDayText(value, new Date());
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

/** The fields, once the bottle has been read. */
function ThisBottleForm({
  bottle,
  itemType,
  cellarId,
  cellarItemId,
  cellarName,
  formId,
  onSaved,
  onPending,
}: {
  bottle: FreshnessBottle;
  itemType: string;
  cellarId: string;
  cellarItemId: string;
  cellarName: string | null;
  formId: string;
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
      className="flex flex-col gap-4 pb-4"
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
      </div>
      {/* The cellar row: a door to that shelf (Cellars-Pour `freshness`). */}
      <Link
        href={`/cellars/${cellarId}`}
        underline="none"
        className="-mx-4 flex min-h-12 items-center gap-3 px-4 py-1 text-ink active:bg-raised"
      >
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised text-ink-2"
        >
          <Home className="size-5" />
        </span>
        <span className="t-body min-w-0 flex-1 truncate">
          In {cellarName ?? "your cellar"}
        </span>
        <ChevronRight aria-hidden className="size-5 text-ink-3" />
      </Link>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fresh-location">Where it lives</Label>
        <Input
          id="fresh-location"
          maxLength={80}
          placeholder="Rack B, row 3"
          value={draft.location}
          onChange={(e) => set("location")(e.target.value)}
        />
      </div>
      <div className="flex gap-3">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="fresh-price">Price</Label>
          <Input
            id="fresh-price"
            inputMode="decimal"
            value={draft.price}
            onChange={(e) => set("price")(e.target.value)}
          />
        </div>
        <div className="flex w-28 flex-col gap-1.5">
          <Label htmlFor="fresh-currency">Currency</Label>
          <Input
            id="fresh-currency"
            maxLength={3}
            placeholder="EUR"
            autoCapitalize="characters"
            value={draft.currency}
            onChange={(e) => set("currency")(e.target.value)}
          />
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

/**
 * "This bottle" (Cellars-Pour `freshness`, ITM-74): the sheet a bottle row
 * opens — Added, Opened, the drinking window, the cellar row, where it
 * lives and the price, then Cancel and Save. Only what changed is sent.
 * Reads the bottle when it opens; the block above holds no freshness card
 * (ITM-26) and no prose.
 */
export function ThisBottleSheet({
  open,
  onOpenChange,
  cellarId,
  cellarItemId,
  cellarName,
  itemType,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cellarId: string;
  cellarItemId: string;
  cellarName: string | null;
  itemType: string;
  /** After a save that wrote something: the page re-reads. */
  onSaved?: () => void;
}) {
  const [{ data, error }] = useQuery({
    query: BottleFreshnessQuery,
    variables: { cellarId, cellarItemId },
    pause: !open,
  });
  const [pending, setPending] = useState(false);
  // A fresh draft each time it opens; the sheet stays mounted to animate out.
  const [opened, setOpened] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpened((n) => n + 1);
  }
  const formId = `this-bottle-${cellarItemId}`;
  const cellar = data?.cellar?.__typename === "Cellar" ? data.cellar : null;
  const node = cellar?.item ?? null;
  const bottle: FreshnessBottle | null =
    node === null
      ? null
      : (() => {
          const f = readFragment(BottleFreshnessFragment, node);
          return {
            openAt: (f.openAt as string | null) ?? null,
            emptyAt: (f.emptyAt as string | null) ?? null,
            packagedOn: (f.packagedOn as string | null) ?? null,
            acquiredOn: (f.acquiredOn as string | null) ?? null,
            drinkFrom: (f.drinkFrom as string | null) ?? null,
            drinkUntil: (f.drinkUntil as string | null) ?? null,
            priceAmount: f.priceAmount ?? null,
            priceCurrency: f.priceCurrency ?? null,
            location: f.location ?? null,
          };
        })();
  const noun = blockNoun(itemType);

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`This ${noun.one}`}
      footer={
        // CROSS-LOT form-sheet footer: the quiet way out left, primary right.
        <div className="flex w-full items-center gap-3">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <LoadingButton
            type="submit"
            form={formId}
            className="min-w-0 flex-1"
            loading={pending}
            disabled={bottle === null}
          >
            {pending ? "Saving" : "Save"}
          </LoadingButton>
        </div>
      }
    >
      {bottle !== null ? (
        <ThisBottleForm
          key={opened}
          bottle={bottle}
          itemType={itemType}
          cellarId={cellarId}
          cellarItemId={cellarItemId}
          cellarName={cellarName}
          formId={formId}
          onPending={setPending}
          onSaved={() => {
            onOpenChange(false);
            onSaved?.();
          }}
        />
      ) : error !== undefined ? (
        <p role="alert" className="t-body pb-4 text-ink-2">
          Couldn’t load this {noun.one}. Close the sheet and try again.
        </p>
      ) : (
        <div aria-busy className="h-64" />
      )}
    </BottomSheet>
  );
}
