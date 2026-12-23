"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useClient, useQuery } from "urql";
import { CountRow } from "@/components/app/CountRow";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, Cellar, Check, ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { useNavigate } from "@/components/app/useNavigate";
import {
  addBatch,
  undoneWords,
} from "@/components/capture/which-one/add-batch";
import { useMakeIt } from "@/components/capture/which-one/use-make-it";
import { useUndoAdd } from "@/components/capture/which-one/use-undo-add";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { addRefusedWords } from "@/components/common/OnboardingWizard/draft-bottles";
import { addItemHref } from "@/components/item-api/itemTypes";
import { announceSave } from "@/components/pwa/install-prompt";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import type { BottleBatch } from "@/lib/api/batch";
import { readFragment } from "@/lib/api/graphql";
import { ItemAttributesFragment, ItemSummaryQuery } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { rememberCapturePrefs } from "@/lib/capture/capture-prefs";
import { feedback, HapticOverlay } from "@/lib/feedback";
import {
  addButtonLabel,
  addedMessage,
  initialCellarId,
  TYPE_A_NUMBER,
  unitCount,
  unitNoun,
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
 * One batch per opened sheet (`addBatch`), its id minted here and kept for a
 * retry, so a dropped response never adds a second set; Undo takes that batch
 * back. A background `refresh()` re-reads "Located in:", as the old page's
 * revalidation did.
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
 * Cellar · 29 items ›") that opens the cellar list in place; the count row
 * (Capture-Quantity `item`, 1 to 99) sits over the primary, which repeats its
 * number with the item's noun ("Add 12 beers"), a dated item its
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
  const [quantity, setQuantity] = useState<number | null>(1);
  const [alreadyOpen, setAlreadyOpen] = useState(false);
  const [pick, setPick] = useState<VintagePick>("this");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const client = useClient();
  const undoAdd = useUndoAdd();
  const openId = useId();
  // One id for what this opened sheet adds, whatever is changed between a
  // failure and its retry: an add that had landed answers with itself, and
  // the number and the cellar are read from that answer.
  const batchId = useRef<string | null>(null);
  /** Went in before its answer was heard, with another number. */
  const [landed, setLanded] = useState<BottleBatch | null>(null);
  // R-422: a lost answer leaves nobody knowing how many are in; it is asked
  // again until it is known, and no number is said meanwhile.
  const [counting, setCounting] = useState(false);
  const makeIt = useMakeIt();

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

  // On opening only: an add refreshes the page, which hands the open sheet its
  // cellars in a new array, and what landed must outlive that (R-342).
  useEffect(() => {
    if (!open) return;
    setCellarId(null);
    setPicking(false);
    setQuantity(1);
    setAlreadyOpen(false);
    setPick("this");
    setError(null);
    setLanded(null);
    batchId.current = null;
  }, [open]);
  // The page's cellar first; the remembered one is this browser's, so it is
  // read after mount. Again only when the one picked is no longer there.
  useEffect(() => {
    if (!open || cellars === undefined) return;
    setCellarId((held) =>
      cellars.some(({ id }) => id === held)
        ? held
        : initialCellarId(pageCellarId, cellars),
    );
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

  const undo = async (id: string) => {
    const toast = notify("Taking them back out…", { tone: "loading" });
    try {
      const out = await undoAdd(id);
      notify(
        out === null
          ? "Nobody heard whether they came back out."
          : undoneWords(out),
        {
          id: toast,
          tone: out === null || out.kept > 0 ? "error" : "success",
          ...(out === null
            ? { actionLabel: "Try again", undo: () => void undo(id) }
            : {}),
        },
      );
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "They stayed in.", {
        id: toast,
        tone: "error",
      });
    }
  };

  /** Where they are, by the answer: an earlier try may have gone elsewhere. */
  const whereIn = (batch: BottleBatch): string =>
    batch.cellars[0]?.cellar?.name ?? cellarName;

  const say = (batch: BottleBatch, unsure = false) => {
    const into = batch.cellars[0]?.cellar?.id ?? cellarId;
    // Remembered for adds with no page cellar (capture, the plain item
    // page); a page's own cellar still wins next time.
    if (into !== null) rememberCapturePrefs({ cellarId: into });
    notify(
      unsure
        ? `Added to ${whereIn(batch)}`
        : addedMessage(batch.bottlesDone, whereIn(batch), itemType),
      { tone: "success", undo: () => void undo(batch.id) },
    );
  };

  /** Closing keeps what is in, and says so. */
  const close = () => {
    if (pending) return;
    if (landed !== null) say(landed, counting);
    setOpen(false);
  };

  const submit = async () => {
    if (cellarId === null || quantity === null) return;
    setPending(true);
    setError(null);
    if (landed !== null) {
      const problem = await makeIt(landed.id, quantity, (count) => {
        setCounting(count === null);
        if (count === null) return;
        if (count === quantity) setError(null);
        setLanded({ ...landed, bottlesDone: count });
        refresh();
      });
      setPending(false);
      if (problem !== null) {
        setError(problem);
        return;
      }
      announceSave();
      say({ ...landed, bottlesDone: quantity });
      setOpen(false);
      return;
    }
    batchId.current ??= crypto.randomUUID();
    const result = await addBatch(client, {
      batchId: batchId.current,
      cellarId,
      item: { id: itemId, type: itemType },
      quantity,
      ...(source === undefined
        ? {}
        : {
            sourceType: "menu_scan" as const,
            sourcePlaceId: source.placeId,
            sourceMenuItemId: source.menuItemId,
          }),
      // "One is already open": the server opens the first (LB21).
      ...(alreadyOpen ? { openAt: new Date().toISOString() } : {}),
    });
    setPending(false);
    if (!result.ok) {
      setError(addRefusedWords(result.error.code));
      return;
    }
    // A bottle saved: the install prompt waits for the first (N15).
    announceSave();
    refresh();
    if (result.data.bottlesDone !== quantity) {
      setLanded(result.data);
      return;
    }
    say(result.data);
    setOpen(false);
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

  // Past one, only the first is the open one.
  const openWords =
    quantity !== null && quantity > 1 ? "One is already open" : "Already open";
  const countLine = itemsLine(chosen?.itemCount);
  const settled =
    landed !== null && !counting && landed.bottlesDone === quantity;
  const primaryLabel = elsewhere
    ? pick === "nv"
      ? "Find the NV"
      : "Find the other vintage"
    : quantity === null
      ? TYPE_A_NUMBER
      : settled
        ? "Done"
        : landed !== null && !pending
          ? `Make it ${quantity}`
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
        if (!next) close();
      }}
      title="Add to cellar"
      footer={
        <div className="flex flex-col gap-2">
          {error !== null && (
            <p role="alert" className="t-cap text-destructive">
              {error}
            </p>
          )}
          {landed !== null && (
            <p role="status" className="t-cap text-ink-2">
              {counting
                ? `Checking how many are in ${whereIn(landed)}.`
                : `${unitCount(itemType, landed.bottlesDone)} went into ${whereIn(landed)} the first time.`}
            </p>
          )}
          {!elsewhere && (
            <CountRow
              value={quantity}
              onChange={setQuantity}
              noun={unitNoun(itemType)}
              busy={pending}
            />
          )}
          {/* F-258 (V3-fid-8): Cancel beside the commit, as the dialog
              draws it; the phone's sheet keeps its one full-width commit. */}
          <div className="flex gap-2 md:justify-end">
            <Button
              variant="outline"
              className="hidden md:inline-flex"
              disabled={pending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              className="w-full md:w-auto"
              onClick={elsewhere ? findElsewhere : settled ? close : submit}
              disabled={
                pending ||
                cellarId === null ||
                (!elsewhere && quantity === null)
              }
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
          disabled={pending || landed !== null || cellars.length < 2}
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
          // above the count. A pick only changes the commit's words.
          <div
            data-slot="add-vintage"
            className="flex flex-col gap-2 border-hair border-b py-3"
          >
            <span className="t-cap text-ink-2" aria-hidden>
              Vintage
            </span>
            <SegmentedControl<VintagePick>
              aria-label="Vintage"
              // R-491: each as wide as its words need, so none is cut.
              className="[&_[data-slot=segment]]:flex-auto"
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
          <label
            htmlFor={openId}
            className="flex min-h-14 items-center justify-between gap-3 py-2"
          >
            <span className="t-body text-ink">{openWords}</span>
            <Switch
              id={openId}
              aria-label={openWords}
              checked={alreadyOpen}
              disabled={pending || landed !== null}
              onCheckedChange={setAlreadyOpen}
            />
          </label>
        )}
      </div>
    </ResponsiveDialog>
  );
};
