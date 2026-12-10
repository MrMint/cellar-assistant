"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery } from "urql";
import { EmptyState } from "@/components/app/EmptyState";
import { IconButton } from "@/components/app/IconButton";
import {
  Add,
  Cellar,
  Check,
  ChevronRight,
  Decrease,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { useNavigate } from "@/components/app/useNavigate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { addItemHref } from "@/components/item-api/itemTypes";
import { announceSave } from "@/components/pwa/install-prompt";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import {
  AddItemToCellarFromItemMutation,
  ItemAttributesFragment,
  ItemSummaryQuery,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { rememberCapturePrefs } from "@/lib/capture/capture-prefs";
import { feedback, HapticOverlay } from "@/lib/feedback";
import {
  addButtonLabel,
  addedMessage,
  initialCellarId,
  MAX_BOTTLES_AT_ONCE,
  stepperLabel,
  vintageYear,
} from "./add-to-cellar";

type CellarChoice = {
  id: string;
  name: string;
  /** What it holds now, when the caller read it ("29 items" on the row). */
  itemCount?: number | null;
};

/** F-202: the add's vintage strip — this vintage, another, or the NV. */
type VintagePick = "this" | "other" | "nv";

type AddToCellarActionsProps = {
  itemId: string;
  itemType: ApiItemType;
  cellars?: CellarChoice[];
  /** The cellar the page is in, which the sheet opens on (ITM-14). */
  cellarId?: string | null;
};

/**
 * Where a bottle was found, when it was not on a shelf at home — X07's "Add
 * to cellar" from a menu line records the place and the line
 * (`cellar_items.source_*`).
 */
export type AddToCellarSource = {
  readonly placeId: string;
  readonly menuItemId: string;
};

export type AddToCellarSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemId: string;
  itemType: ApiItemType;
  /** The viewer's own and co-owned cellars; `undefined` while loading. */
  cellars: readonly CellarChoice[] | undefined;
  /**
   * The cellar the page is in (a bottle's URL names one). The sheet opens on
   * it, so Add another lands beside the bottle you are looking at (ITM-14,
   * ITM-19); without one, the cellar used last.
   */
  cellarId?: string | null;
  /** Reading the cellars failed: said as such, not as "no cellar yet". */
  loadError?: string | null;
  source?: AddToCellarSource;
};

/**
 * The item page's "Add to Cellar" (N21): a sheet, not a menu of cellars —
 * which cellar, how many, and whether one is already open — then a toast
 * with **Undo** instead of a confirm (design §4.7: reversible actions don't
 * ask first).
 *
 * Each bottle is its own `addItemToCellar` with a client-minted
 * `cellarItemId`, so a retry after a dropped response files the same bottles,
 * not more; Undo removes exactly those ids. A background `refresh()`
 * re-reads "Located in:", as the old page's revalidation did.
 */
export const AddToCellarActions = (props: AddToCellarActionsProps) => {
  const [open, setOpen] = useState(false);
  if (props.cellars === undefined || props.cellars.length === 0) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Add aria-hidden />
        Add to Cellar
      </Button>
      <AddToCellarSheet
        open={open}
        onOpenChange={setOpen}
        itemId={props.itemId}
        itemType={props.itemType}
        cellars={props.cellars}
        cellarId={props.cellarId}
      />
    </>
  );
};

/**
 * "29 bottles" under a cellar's name, when its count was read: one count
 * noun on every screen (F-161, W2-7), never "items". The picker's read has
 * no per-kind counts, so it can't say "bags"; bottles is the shelf's default.
 */
export const itemsLine = (count: number | null | undefined): string | null =>
  count === null || count === undefined
    ? null
    : `${count} ${count === 1 ? "bottle" : "bottles"}`;

/**
 * The sheet itself, controlled — for a caller that owns the trigger: the item
 * menu's "Add another", Your bottles, and X07's menu line actions. With no
 * cellar of the viewer's it says so instead of offering nothing.
 *
 * Cellars-Bottles `add` / `wine` / `add-busy`: the cellar is one row ("Home
 * Cellar · 29 items ›") that opens the cellar list in place; the stepper and
 * the primary use the item's noun ("Beers", "Add a beer"), a dated item its
 * vintage ("Add the 2019"), under the board's vintage strip (F-202: this
 * vintage / Other vintage / NV), whose other picks turn the commit into
 * "Find the …", which opens the add flow for that other wine. A busy
 * primary reads "Adding" (D20). The
 * add ends at its toast (ITM-96): Add photo lives in the item menu.
 */
export const AddToCellarSheet = ({
  open,
  onOpenChange: setOpen,
  itemType,
  itemId,
  cellars,
  cellarId: pageCellarId = null,
  loadError = null,
  source,
}: AddToCellarSheetProps) => {
  const refresh = useBackgroundRefresh();
  const navigate = useNavigate();
  const [cellarId, setCellarId] = useState<string | null>(
    initialCellarId(pageCellarId, cellars ?? []),
  );
  const [picking, setPicking] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [alreadyOpen, setAlreadyOpen] = useState(false);
  const [pick, setPick] = useState<VintagePick>("this");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, addItemToCellar] = useMutation(AddItemToCellarFromItemMutation);
  const [, removeItemFromCellar] = useMutation(RemoveItemFromCellarMutation);
  const openId = useId();
  const quantityId = useId();
  // The ids one attempt minted, kept for a retry of the *same* ask (cellar,
  // count, open): a "Try again" after a dropped response re-sends them, so
  // the server files those bottles once instead of a second set.
  const minted = useRef<{ key: string; ids: string[] } | null>(null);

  // The vintage the primary names (ITM-18); read once the sheet opens, and
  // the plain noun until it lands.
  const [summary] = useQuery({
    query: ItemSummaryQuery,
    variables: { itemId, type: itemType },
    pause: !open,
  });
  const read = unwrapResult(summary.data?.item, "QueryItemSuccess");
  const attributes = read.ok
    ? (readFragment(ItemAttributesFragment, read.data.data) as {
        vintage?: string | null;
        vintageYear?: number | null;
      })
    : null;
  const vintage = vintageYear(
    attributes?.vintage ?? attributes?.vintageYear ?? null,
  );

  // The page's cellar first; the remembered one is this browser's, so it is
  // read after mount.
  useEffect(() => {
    if (!open || cellars === undefined) return;
    setCellarId(initialCellarId(pageCellarId, cellars));
    setPicking(false);
    setQuantity(1);
    setAlreadyOpen(false);
    setPick("this");
    setError(null);
    minted.current = null;
  }, [open, cellars, pageCellarId]);

  if (cellars === undefined || cellars.length === 0) {
    return (
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title="Add to cellar"
      >
        {loadError === null && cellars !== undefined ? (
          // F-125 (Cellars-Bottles `nocellar`): the empty frame, one solid
          // way on — New cellar, then back here to add.
          <EmptyState
            className="pt-2"
            illustration={<Cellar aria-hidden strokeWidth={1.5} />}
            title="No cellar yet"
            description="Make one, then add this."
            action={
              <Button asChild>
                <Link href="/cellars/add" underline="none">
                  Make a cellar
                </Link>
              </Button>
            }
          />
        ) : (
          <p className="t-body pb-4 text-ink-2">
            {loadError !== null ? (
              <span role="alert" className="text-destructive">
                Couldn&apos;t read your cellars: {loadError}
              </span>
            ) : (
              <span className="inline-flex items-center gap-2">
                <Spinner aria-hidden /> Finding your cellars…
              </span>
            )}
          </p>
        )}
      </ResponsiveDialog>
    );
  }

  const chosen = cellars.find((cellar) => cellar.id === cellarId);
  const cellarName = chosen?.name ?? "your cellar";

  const undo = async (filed: readonly string[], target: string) => {
    const toast = notify("Taking them back out…", { tone: "loading" });
    const results = await Promise.all(
      filed.map((cellarItemId) =>
        removeItemFromCellar({ cellarId: target, cellarItemId }),
      ),
    );
    const failed = results.filter(
      (response) =>
        !unwrapResult(response.data?.removeItemFromCellar, "RemovedCellarItem")
          .ok,
    ).length;
    refresh();
    notify(
      failed === 0
        ? "Removed again"
        : `${failed} of ${filed.length} couldn't be removed. Remove them from the cellar.`,
      { id: toast, tone: failed === 0 ? "success" : "error" },
    );
  };

  const submit = async () => {
    if (cellarId === null) return;
    const target = cellarId;
    setPending(true);
    setError(null);
    const key = `${target}:${quantity}:${alreadyOpen}`;
    if (minted.current?.key !== key) {
      minted.current = {
        key,
        ids: Array.from({ length: quantity }, () => crypto.randomUUID()),
      };
    }
    const { ids } = minted.current;
    const now = new Date().toISOString();
    const results = await Promise.all(
      ids.map((cellarItemId, index) =>
        addItemToCellar({
          cellarId: target,
          input: {
            cellarItemId,
            item: { id: itemId, type: itemType },
            ...(source === undefined
              ? {}
              : {
                  sourceType: "menu_scan" as const,
                  sourcePlaceId: source.placeId,
                  sourceMenuItemId: source.menuItemId,
                }),
            // "Already open": the first bottle is the open one.
            ...(alreadyOpen && index === 0 ? { openAt: now } : {}),
          },
        }),
      ),
    );
    const filed: string[] = [];
    let refusal: string | null = null;
    results.forEach((response, index) => {
      const result = unwrapResult(response.data?.addItemToCellar, "CellarItem");
      if (result.ok) filed.push(ids[index] ?? "");
      else refusal ??= result.error.message;
    });
    setPending(false);
    if (filed.length === 0) {
      setError(refusal ?? "The bottle could not be added.");
      return;
    }
    // A bottle saved: the install prompt waits for the first (N15).
    announceSave();
    minted.current = null;
    // Remembered for adds with no page cellar (capture, the plain item
    // page); a page's own cellar still wins next time.
    rememberCapturePrefs({ cellarId: target });
    setOpen(false);
    refresh();
    notify(addedMessage(filed.length, cellarName, itemType), {
      tone: "success",
      ...(refusal === null
        ? {}
        : {
            description: `${quantity - filed.length} could not be added: ${refusal}`,
          }),
      undo: () => {
        void undo(filed, target);
      },
    });
  };

  // F-202: another vintage, or the NV, is another wine, so its commit hands
  // over to Add rather than filing this one.
  const elsewhere = vintage !== null && pick !== "this";
  const findElsewhere = () => {
    setOpen(false);
    navigate.push(addItemHref(itemType, cellarId ?? undefined));
  };

  if (picking) {
    return (
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) setPicking(false);
          setOpen(next);
        }}
        title="Add to"
      >
        <ul
          aria-label="Cellars"
          data-slot="add-cellar-list"
          className="mb-2 flex flex-col divide-y divide-hair overflow-hidden rounded-lg bg-card"
        >
          {cellars.map((cellar) => {
            const selected = cellar.id === cellarId;
            const line = itemsLine(cellar.itemCount);
            return (
              <li key={cellar.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    feedback("tick");
                    setCellarId(cellar.id);
                    setPicking(false);
                  }}
                  className="relative flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-raised"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-body truncate text-ink">
                      {cellar.name}
                    </span>
                    {line !== null && (
                      <span className="t-cap tabular text-ink-2">{line}</span>
                    )}
                  </span>
                  {selected && (
                    <Check aria-hidden className="size-5 text-act-ink" />
                  )}
                  <HapticOverlay />
                </button>
              </li>
            );
          })}
        </ul>
      </ResponsiveDialog>
    );
  }

  const countLine = itemsLine(chosen?.itemCount);
  const primaryLabel = elsewhere
    ? pick === "nv"
      ? "Find the NV"
      : "Find the other vintage"
    : addButtonLabel({
        type: itemType,
        count: quantity,
        vintage,
        busy: pending,
      });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
      title="Add to cellar"
      footer={
        <div className="flex flex-col gap-2">
          {error !== null && (
            <p role="alert" className="t-cap text-destructive">
              {error}
            </p>
          )}
          {/* F-258 (V3-fid-8): Cancel beside the commit, as the dialog
              draws it; the phone's sheet keeps its one full-width commit. */}
          <div className="flex gap-2 md:justify-end">
            <Button
              variant="outline"
              className="hidden md:inline-flex"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="w-full md:w-auto"
              onClick={elsewhere ? findElsewhere : submit}
              disabled={pending || cellarId === null}
              aria-busy={pending || undefined}
            >
              {pending && <Spinner aria-hidden />}
              {primaryLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col pb-2">
        <button
          type="button"
          disabled={pending || cellars.length < 2}
          aria-label={`Into ${cellarName}${countLine === null ? "" : `, ${countLine}`}${cellars.length < 2 ? "" : ". Change"}`}
          onClick={() => {
            feedback("tick");
            setPicking(true);
          }}
          className="relative flex min-h-14 w-full items-center gap-3 border-hair border-b py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-100"
          data-slot="add-cellar-row"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised">
            <Cellar aria-hidden className="size-5 text-ink-2" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-body truncate text-ink">{cellarName}</span>
            {countLine !== null && (
              <span className="t-cap tabular text-ink-2">{countLine}</span>
            )}
          </span>
          {cellars.length > 1 && (
            <ChevronRight aria-hidden className="size-5 text-ink-2" />
          )}
          {cellars.length > 1 && <HapticOverlay />}
        </button>

        {vintage !== null && (
          // F-202 (Cellars-desktop `item-add`): the board's vintage strip
          // above Bottles. A pick only changes the commit's words.
          <div
            data-slot="add-vintage"
            className="flex flex-col gap-2 border-hair border-b py-3"
          >
            <span className="t-cap text-ink-2" aria-hidden>
              Vintage
            </span>
            <SegmentedControl<VintagePick>
              aria-label="Vintage"
              value={pick}
              onValueChange={setPick}
              options={[
                { value: "this", label: vintage, disabled: pending },
                { value: "other", label: "Other vintage", disabled: pending },
                {
                  value: "nv",
                  label: "NV",
                  ariaLabel: "NV, non-vintage",
                  disabled: pending,
                },
              ]}
            />
          </div>
        )}

        {elsewhere ? (
          <p className="t-cap py-3 text-ink-2">
            {pick === "nv"
              ? "The NV is its own wine: find it in Add, or add it there."
              : "Another vintage is its own wine: find it in Add, or add it there."}
          </p>
        ) : (
          <>
            <div className="flex min-h-14 items-center justify-between gap-3 border-hair border-b py-1">
              <span id={quantityId} className="t-body text-ink">
                {stepperLabel(itemType)}
              </span>
              <fieldset
                aria-labelledby={quantityId}
                className="m-0 flex items-center gap-1 border-0 p-0"
              >
                <IconButton
                  aria-label="One fewer"
                  variant="secondary"
                  size="sm"
                  disabled={pending || quantity <= 1}
                  onClick={() => setQuantity((n) => Math.max(1, n - 1))}
                >
                  <Decrease />
                </IconButton>
                <output
                  aria-live="polite"
                  className="tabular w-8 text-center t-head"
                >
                  {quantity}
                </output>
                <IconButton
                  aria-label="One more"
                  variant="secondary"
                  size="sm"
                  disabled={pending || quantity >= MAX_BOTTLES_AT_ONCE}
                  onClick={() =>
                    setQuantity((n) => Math.min(MAX_BOTTLES_AT_ONCE, n + 1))
                  }
                >
                  <Add />
                </IconButton>
              </fieldset>
            </div>

            <label
              htmlFor={openId}
              className="flex min-h-14 items-center justify-between gap-3 py-2"
            >
              <span className="t-body text-ink">Already open</span>
              <Switch
                id={openId}
                aria-label="Already open"
                checked={alreadyOpen}
                disabled={pending}
                onCheckedChange={setAlreadyOpen}
              />
            </label>
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
};
