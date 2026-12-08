"use client";

import { useState, useTransition } from "react";
import { useMutation } from "urql";
import { ChevronRight, Home, Pour } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { TypeGlyph } from "@/components/app/TypeChip";
import { LEVEL_FILL } from "@/components/cellar/BottleCard";
import {
  type BlockBottle,
  type BlockRow,
  blockNoun,
  bottleBlock,
  bottleState,
  gaugeCells,
} from "@/components/cellar/bottle-state";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Timestamp } from "@/components/common/Timestamp";
import { typeWords } from "@/components/drink-log/type-words";
import { Button } from "@/components/ui/button";
import {
  OpenCellarItemMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { cn } from "@/lib/utils";
import { AddToCellarSheet } from "./AddToCellarActions";
import { ThisBottleSheet } from "./BottleFreshnessFields";
import { useFinishToast } from "./FinishBottleDialogs";
import { HeldBackNote } from "./HeldBackNote";
import { useItemActions } from "./ItemActions";
import type { YourBottle } from "./item-page-model";
import { LoadingButton } from "./LoadingButton";
import { openBottle } from "./parts/item-writes";
import { useRefreshAfterWrite } from "./parts/pane-refresh";
import { useFinishBottle } from "./useFinishBottle";

export type YourBottlesProps = {
  itemId: string;
  itemType: ApiItemType;
  itemName: string;
  bottles: readonly YourBottle[];
  /** `myBottles.totalCount`, when the API held some back. */
  total?: number | null;
  /** The bottle the URL names (the bottle route), when it is yours. */
  selectedId?: string | null;
  /** Your cellars "Add" files into; none hides Add. */
  addableCellars?: readonly { id: string; name: string }[];
};

/** A bottle's level as a small upright bottle — dashed once it is finished.
 * The visitor's bottle card draws it; the block draws `LevelCells`. */
function LevelGauge({
  type,
  bottle,
}: {
  type: ApiItemType;
  bottle: YourBottle;
}) {
  const state = bottleState(bottle, null);
  const finished = bottle.emptyAt !== null;
  return (
    <span
      aria-hidden
      data-slot="bottle-gauge"
      className={cn(
        "relative flex h-10 w-5 shrink-0 overflow-hidden rounded-md",
        finished ? "border border-dash border-dashed" : "bg-raised",
      )}
    >
      {!finished && (
        <span
          className={cn(
            "absolute inset-0 origin-bottom transition-transform duration-(--ca-dur-medium) ease-standard motion-reduce:transition-none",
            state.kind === "open" ? LEVEL_FILL[type] : "bg-ink-3",
          )}
          style={{ transform: `scaleY(${state.level / 100})` }}
        />
      )}
    </span>
  );
}

/**
 * The block's level (L1-11): ten cells, display only. Only the Pour sheet
 * changes it, so it is an image with the level as its name (A11Y-14: no
 * 12×40 slider thumb here any more).
 */
function LevelCells({ level }: { level: number }) {
  const lit = gaugeCells(level);
  return (
    <div
      role="img"
      aria-label={`${level}% left`}
      data-slot="bottle-level"
      className="grid grid-cols-10 gap-1"
    >
      {Array.from({ length: 10 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: ten fixed cells
          key={i}
          className={cn("h-2 rounded-xs", i < lit ? "bg-ink-2" : "bg-raised")}
        />
      ))}
    </div>
  );
}

/** The row's sub-line: "Opened Dec 2", "Finished May 11", "Sealed". */
function RowSub({ row }: { row: BlockRow }) {
  if (row.date !== null) {
    return (
      <>
        {row.date.label} <Timestamp iso={row.date.at} precision="date" />
      </>
    );
  }
  return <>{row.note}</>;
}

/** Put back on a finished row (ITM-29), with the finish's Undo toast. */
function PutBack({
  bottle,
  levelBeforeEmpty,
  noun,
}: {
  bottle: BlockBottle;
  levelBeforeEmpty: number | null;
  noun: string;
}) {
  const finish = useFinishBottle({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
  });
  useFinishToast(finish, bottle.cellarName ?? undefined);
  const busy = finish.state.phase === "restoring";
  return (
    <LoadingButton
      variant="outline"
      className="relative z-10 shrink-0"
      loading={busy}
      aria-label={`Put this ${noun} back`}
      onClick={() =>
        finish.restore(bottle.percentageRemaining, levelBeforeEmpty)
      }
    >
      {busy ? "Putting back" : "Put back"}
    </LoadingButton>
  );
}

/** "Finished it?" in the block (ITM-28): Not yet, or Finished with Undo. */
function FinishAsk({
  bottle,
  onNotYet,
}: {
  bottle: BlockBottle;
  onNotYet: () => void;
}) {
  const finish = useFinishBottle({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
  });
  useFinishToast(finish, bottle.cellarName ?? undefined);
  const busy = finish.state.phase === "finishing";
  return (
    <div data-slot="finish-ask" className="grid grid-cols-2 gap-3">
      <Button variant="outline" disabled={busy} onClick={onNotYet}>
        Not yet
      </Button>
      <LoadingButton
        loading={busy}
        onClick={() =>
          finish.finishNow({
            percentageRemaining: bottle.percentageRemaining,
            openAt: bottle.openAt,
          })
        }
      >
        {busy ? "Finishing" : "Finished"}
      </LoadingButton>
    </div>
  );
}

/**
 * The item page's bottle block (RA-14; Cellars-Pour's, which Cellars-Bottles
 * copies): no heading. The status on one line in `t-title` ("70% left",
 * "2 sealed", "No beers") beside the one solid **Check in**; the ten-cell
 * level when a bottle is open; a row per bottle (identical sealed ones
 * share one) that opens This bottle, with one ghost act — Open one, Pour…
 * (Steep…, Brew…; none on a single-serve beer) or Put back; then a row per
 * cellar with this item's count there, a door to that shelf.
 *
 * Check in opens the Check in sheet for the lead bottle (O-1: RA-14
 * stands), or with no bottle when you hold none (ITM-37). It is the only
 * logging verb here (ITM-4).
 */
export function YourBottles({
  itemId,
  itemType,
  itemName,
  bottles,
  total,
  addableCellars = [],
}: YourBottlesProps) {
  const actions = useItemActions();
  // F-156: `changed()` refreshes the page; in the desktop pane this re-reads
  // the pane's own query too.
  const refreshAfterWrite = useRefreshAfterWrite();
  const changed = () => {
    actions?.changed();
    refreshAfterWrite();
  };
  const [adding, setAdding] = useState(false);
  const [notYetId, setNotYetId] = useState<string | null>(null);
  const [sheetFor, setSheetFor] = useState<BlockBottle | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [, startOpen] = useTransition();
  const [, openItem] = useMutation(OpenCellarItemMutation);
  const [, updateItem] = useMutation(UpdateCellarItemMutation);

  const noun = blockNoun(itemType);
  const words = typeWords(itemType);
  const canAdd = addableCellars.length > 0;
  // Not yet holds for the bottle it was said of, until another leads.
  const leadId = bottleBlock(itemType, bottles).lead?.id ?? null;
  const block = bottleBlock(itemType, bottles, {
    notYet: notYetId !== null && notYetId === leadId,
  });
  const lead = block.lead;
  const kept = new Map(
    bottles.map((bottle) => [bottle.id, bottle.levelBeforeEmpty ?? null]),
  );

  const onOpenOne = (bottle: BlockBottle) => {
    setOpeningId(bottle.id);
    startOpen(async () => {
      const result = await openBottle(
        { open: openItem, update: updateItem },
        { ...bottle, isOwner: true },
      );
      setOpeningId(null);
      if (!result.ok) {
        notify(`Couldn’t open this ${noun.one}`, {
          tone: "error",
          description: result.message,
        });
        return;
      }
      changed();
      notify(`Opened ${itemName}`, {
        undo: () => {
          void result.undo().then((undone) => {
            if (!undone.ok) {
              notify("Couldn’t undo that", {
                tone: "error",
                description: undone.message,
              });
            }
            changed();
          });
        },
      });
    });
  };

  const actFor = (row: BlockRow) => {
    const first = row.bottles[0];
    if (first === undefined || row.act === null) return null;
    if (row.act === "open") {
      const busy = openingId === first.id;
      return (
        <LoadingButton
          variant="outline"
          className="relative z-10 shrink-0"
          loading={busy}
          disabled={openingId !== null}
          onClick={() => onOpenOne(first)}
        >
          {busy ? "Opening" : "Open one"}
        </LoadingButton>
      );
    }
    if (row.act === "pour") {
      return (
        <Button
          variant="outline"
          className="relative z-10 shrink-0"
          aria-haspopup="dialog"
          onClick={() =>
            actions?.pour({
              cellarId: first.cellarId,
              cellarItemId: first.id,
              openAt: first.openAt,
              percentageRemaining: first.percentageRemaining,
            })
          }
        >
          {words.pour}…
        </Button>
      );
    }
    return (
      <PutBack
        bottle={first}
        levelBeforeEmpty={kept.get(first.id) ?? null}
        noun={noun.one}
      />
    );
  };

  return (
    <section
      id="your-bottles"
      data-slot="your-bottles"
      aria-label={`Your ${noun.many}`}
      className="flex flex-col gap-4 rounded-lg bg-card px-4 py-4"
    >
      <div className="flex min-h-11 items-center gap-3">
        <p
          data-slot="bottle-status"
          className="t-title tabular min-w-0 flex-1 truncate text-ink"
        >
          {block.status}
        </p>
        {!block.asking && (
          <Button
            className="shrink-0"
            aria-haspopup="dialog"
            onClick={() =>
              actions?.logDrink(
                lead === null
                  ? null
                  : { cellarId: lead.cellarId, cellarItemId: lead.id },
              )
            }
          >
            <Pour aria-hidden />
            Check in
          </Button>
        )}
      </div>

      {block.asking && lead !== null && (
        <FinishAsk
          key={lead.id}
          bottle={lead}
          onNotYet={() => setNotYetId(lead.id)}
        />
      )}
      {block.level !== null && !block.asking && (
        <LevelCells level={block.level} />
      )}

      {bottles.length === 0 ? (
        <div data-slot="your-bottles-empty" className="flex">
          {canAdd ? (
            <Button variant="outline" onClick={() => setAdding(true)}>
              Add a {noun.one}
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link href="/cellars" underline="none">
                Make a cellar
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="-mx-4 flex flex-col">
          <ul className="flex flex-col">
            {block.rows.map((row) => {
              const first = row.bottles[0];
              if (first === undefined) return null;
              return (
                <li
                  key={first.id}
                  data-slot="your-bottle"
                  data-kind={row.kind}
                  className="relative flex min-h-16 items-center gap-3 px-4 py-2 has-[>button:first-child:active]:bg-raised"
                >
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left outline-none after:absolute after:inset-0 focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    onClick={() => {
                      setSheetFor(first);
                      setSheetOpen(true);
                    }}
                  >
                    <span
                      aria-hidden
                      className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised"
                    >
                      <TypeGlyph
                        type={itemType}
                        className={cn(
                          "size-5 text-ink-2",
                          row.kind === "finished" && "text-ink-3",
                        )}
                      />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="t-body truncate text-ink">
                        {row.title}
                      </span>
                      <span className="t-cap truncate text-ink-2">
                        <RowSub row={row} />
                        <span className="sr-only">
                          . Dates, price, where it lives
                        </span>
                      </span>
                    </span>
                  </button>
                  {actFor(row)}
                </li>
              );
            })}
          </ul>
          {block.cellars.length > 0 && (
            <ul className="mx-4 flex flex-col border-hair border-t pt-2">
              {block.cellars.map((cellar) => (
                <li key={cellar.id}>
                  <Link
                    href={`/cellars/${cellar.id}`}
                    underline="none"
                    data-slot="bottle-cellar"
                    className="-mx-4 flex min-h-14 items-center gap-3 px-4 py-2 text-ink active:bg-raised"
                  >
                    <span
                      aria-hidden
                      className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised text-ink-2"
                    >
                      <Home className="size-5" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="t-body truncate">{cellar.name}</span>
                      <span className="t-cap tabular text-ink-2">
                        {cellar.count}
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-5 text-ink-3" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <HeldBackNote
            shown={bottles.length}
            total={total}
            noun={noun.many}
            order="first"
          />
        </div>
      )}
      {sheetFor !== null && (
        <ThisBottleSheet
          key={sheetFor.id}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          cellarId={sheetFor.cellarId}
          cellarItemId={sheetFor.id}
          cellarName={sheetFor.cellarName}
          itemType={itemType}
          onSaved={changed}
        />
      )}
      {canAdd && (
        <AddToCellarSheet
          open={adding}
          onOpenChange={setAdding}
          itemId={itemId}
          itemType={itemType}
          cellars={addableCellars}
        />
      )}
    </section>
  );
}

/** Kept for callers that only need the gauge (the visitor's bottle card). */
export { LevelGauge };
