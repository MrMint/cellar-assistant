"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useMutation, useQuery } from "urql";
import { ChevronRight, Home, Pour } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  afterHistorySettles,
  onPageEntry,
} from "@/components/app/overlays/layers";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { LEVEL_FILL } from "@/components/cellar/BottleCard";
import {
  addedAt,
  type BlockBottle,
  type BlockRow,
  blockNoun,
  bottleBlock,
  bottleState,
  gaugeCells,
} from "@/components/cellar/bottle-state";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { dateFactOptions, Timestamp } from "@/components/common/Timestamp";
import { typeWords } from "@/components/drink-log/type-words";
import { NOT_YET_LEVEL, putBackMessage } from "@/components/pour/pour-plan";
import { Button } from "@/components/ui/button";
import { useReread } from "@/hooks/useReread";
import {
  CellarItemRowFragment,
  EmptyCellarItemMutation,
  OpenCellarItemMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { gesture } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { AddToCellarSheet } from "./AddToCellarActions";
import { bottleHref } from "./adapter";
import { useFinishToast } from "./FinishBottleDialogs";
import { openedByFinishing } from "./finish-bottle";
import { MyBottleCountsQuery } from "./fragments";
import { type FreshnessItem, localDay, windowLine } from "./freshness";
import { HeldBackNote } from "./HeldBackNote";
import { useItemActions } from "./ItemActions";
import { countedBlock, type YourBottle } from "./item-page-model";
import { LoadingButton } from "./LoadingButton";
import { finishBottle, openBottle } from "./parts/item-writes";
import { useRefreshAfterWrite } from "./parts/pane-refresh";
import { ThisBottleDialog } from "./ThisBottleDialog";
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
  /**
   * Your cellars "Add" files into. None still offers "Add a {noun}": the
   * sheet then draws its no-cellar frame, the way on to New cellar (F-125).
   */
  addableCellars?: readonly { id: string; name: string }[];
  /** The cellar the page is in: the add sheet opens on it (H5-41). */
  cellarId?: string | null;
  /**
   * F-201: the search pane draws Check in in its lead, under the title, so
   * the block leaves its own out (one Check in per pane).
   */
  hideCheckIn?: boolean;
  /**
   * F-267 (Home-desktop `search`): the search pane's lead reads "In your
   * cellars" and its rows first, then the bottle state.
   */
  cellarsFirst?: boolean;
  /**
   * F-270 (Cellars-desktop `shelf-pane`): in a desktop pane, Check in and
   * the lead bottle's act (Pour…) sit side by side under the level.
   */
  paired?: boolean;
  /** The item's shelf-life keys: the lead bottle's drink window (ITEM-7). */
  freshness?: FreshnessItem | null;
  /** The page is about someone else's bottle: yours is "Your bottle". */
  visiting?: boolean;
  /** FRESH-12: the bookmark, beside Add, while you hold none of it. */
  wantToTry?: ReactNode;
};

const asksToPour = (): boolean =>
  new URLSearchParams(window.location.search).get("act") === "pour";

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

/**
 * The row's sub-line (Cellars-Pour L1-14, H5-89): "Opened Dec 2 · Rack A",
 * "Added Oct 9 · Rack A", "Finished May 11". Among several rows the title is
 * the place (CELLAR-36), so the sub-line leaves it out; a finished row never
 * names one.
 */
type RowText = {
  /** The count row's place, ahead of the date so it is never cut off. */
  lead: string | null;
  /** "Opened", "Added", "Finished"; null for a sealed row with no date. */
  label: string | null;
  at: string | null;
  /** "Sealed", "Sealed · Garage", when there is no date. */
  note: string | null;
  where: string | null;
};

const rowText = (
  row: BlockRow,
  first: YourBottle | undefined,
  { severalCellars }: { severalCellars: boolean },
): RowText => {
  const place =
    row.kind === "finished" || row.titleIsPlace
      ? null
      : first?.location?.trim() || null;
  const cellar =
    severalCellars && row.kind !== "finished"
      ? (first?.cellarName ?? null)
      : null;
  const counted = row.bottles.length > 1;
  const lead = counted ? place : null;
  const where = (counted ? null : place) ?? cellar;
  if (row.date !== null) {
    return { lead, label: row.date.label, at: row.date.at, note: null, where };
  }
  const added = first === undefined ? null : addedAt(first);
  if (row.kind === "sealed" && added !== null) {
    return { lead, label: "Added", at: added, note: null, where };
  }
  return {
    lead,
    label: null,
    at: null,
    // An open bottle with no date still says what it is.
    note: row.note ?? (row.kind === "open" ? "Open" : "Finished"),
    // A sealed note names its cellar already.
    where: counted ? null : place,
  };
};

function RowSub({ text }: { text: RowText }) {
  return (
    <>
      {text.lead !== null && `${text.lead} · `}
      {text.label !== null && text.at !== null ? (
        <>
          {text.label} <Timestamp iso={text.at} precision="date" />
        </>
      ) : (
        text.note
      )}
      {text.where !== null && ` · ${text.where}`}
    </>
  );
}

/**
 * ITEM-7: when to drink a bottle ("Drink by Jan 2016, typical for this
 * style"), or null. The words turn on the viewer's day.
 */
const windowOf = (
  bottle: YourBottle | undefined,
  item: FreshnessItem | null,
  today: string | null,
): string | null =>
  bottle === undefined || item === null
    ? null
    : windowLine(
        {
          openAt: bottle.openAt,
          emptyAt: bottle.emptyAt,
          packagedOn: bottle.packagedOn ?? null,
          acquiredOn: bottle.acquiredOn ?? null,
          drinkFrom: bottle.drinkFrom ?? null,
          drinkUntil: bottle.drinkUntil ?? null,
          priceAmount: null,
          priceCurrency: null,
          location: null,
        },
        item,
        today ?? "1970-01-01",
      );

/** `ready` is false until the viewer's day is known; the line keeps its height. */
function WindowLine({ line, ready }: { line: string; ready: boolean }) {
  return (
    <span
      data-slot="bottle-window"
      className={cn("t-cap tabular text-ink-2", !ready && "invisible")}
    >
      {line}
    </span>
  );
}

/**
 * The row's name, as the board writes it (W2-15): "This bottle, opened Dec 2
 * · Rack A. Dates, price, where it lives". The date is the viewer's local
 * day, so the name is set after mount; until then the row is named by its
 * text.
 */
const useRowName = (
  title: string,
  text: RowText,
  window: string | null,
): string | undefined => {
  const [name, setName] = useState<string | undefined>(undefined);
  useEffect(() => {
    let sub = text.note ?? "";
    if (text.label !== null && text.at !== null) {
      const date = new Date(text.at);
      const day = Number.isNaN(date.getTime())
        ? ""
        : // after mount only (useEffect): the viewer's zone cannot mismatch SSR.
          new Intl.DateTimeFormat(
            undefined,
            dateFactOptions(date, new Date()),
          ).format(date);
      sub = `${text.label} ${day}`.trim();
    }
    if (text.lead !== null) sub = `${text.lead} · ${sub}`;
    if (text.where !== null) sub = `${sub} · ${text.where}`;
    if (window !== null) sub = `${sub}. ${window}`;
    const lowered = sub.charAt(0).toLowerCase() + sub.slice(1);
    setName(`${title}, ${lowered}. Dates, price, where it lives`);
  }, [title, text.lead, text.label, text.at, text.note, text.where, window]);
  return name;
};

function BottleRowButton({
  title,
  text,
  window,
  ready,
  glyph,
  onOpen,
}: {
  title: string;
  text: RowText;
  /** VA-2: this row's own drink-by line, when the bottles' differ. */
  window: string | null;
  ready: boolean;
  glyph: ReactNode;
  onOpen: () => void;
}) {
  const name = useRowName(title, text, ready ? window : null);
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={name}
      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left outline-none after:absolute after:inset-0 focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
      onClick={onOpen}
    >
      {glyph}
      <span className="flex min-w-0 flex-col">
        <span className="t-body truncate text-ink">{title}</span>
        <span className="t-cap tabular truncate text-ink-2">
          <RowSub text={text} />
        </span>
        {window !== null && <WindowLine line={window} ready={ready} />}
      </span>
    </button>
  );
}

/**
 * "Finished it?" in the block (ITM-28, FI2-7). Not yet keeps a drop, with
 * Undo; Finished empties it with N13a's Undo toast and then opens the Pour
 * sheet on "How was it?" (Cellars-Pour `rate`). It stays mounted once the
 * question is answered: the toast and its Undo are its own (R-277).
 */
function FinishAsk({
  bottle,
  asking,
  gone,
  onNotYet,
  onFinished,
  onPutBack,
}: {
  bottle: BlockBottle;
  asking: boolean;
  /** The page has it as finished. */
  gone: boolean;
  onNotYet: () => void;
  onFinished: () => void;
  /** Its Undo went through (R-409). */
  onPutBack: () => void;
}) {
  const finish = useFinishBottle({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
    onUndone: onPutBack,
  });
  useFinishToast(finish, bottle.cellarName ?? undefined);
  const phase = finish.state.phase;
  const busy = phase === "finishing";
  const told = useRef(phase);
  useEffect(() => {
    const was = told.current;
    told.current = phase;
    if (phase === "finished" && was === "finishing") onFinished();
  }, [phase, onFinished]);
  // Put back some other way: this Undo would now change it again.
  const { dismiss } = finish;
  const wasGone = useRef(gone);
  useEffect(() => {
    if (wasGone.current && !gone && phase === "finished") dismiss();
    wasGone.current = gone;
  }, [gone, phase, dismiss]);
  if (!asking) return null;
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
 * (Steep…, Brew…; Finish on a single-serve beer) or Put back; then a row per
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
  cellarId = null,
  selectedId = null,
  hideCheckIn = false,
  cellarsFirst = false,
  paired = false,
  freshness = null,
  visiting = false,
  wantToTry = null,
}: YourBottlesProps) {
  const navigate = useNavigate();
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
  const [finishingId, setFinishingId] = useState<string | null>(null);
  // When a row's own act last ran: a quick second tap lands on the row once
  // the button is gone, and must not open the sheet (RESILIENCE-19).
  const actedAt = useRef(Number.NEGATIVE_INFINITY);
  const [puttingBackId, setPuttingBackId] = useState<string | null>(null);
  const [, startOpen] = useTransition();
  const [, openItem] = useMutation(OpenCellarItemMutation);
  const [, updateItem] = useMutation(UpdateCellarItemMutation);
  const [, emptyItem] = useMutation(EmptyCellarItemMutation);

  const noun = blockNoun(itemType);
  const words = typeWords(itemType);
  // Not yet holds for the bottle it was said of, until another leads.
  const leadId = bottleBlock(itemType, bottles).lead?.id ?? null;
  const read = bottleBlock(itemType, bottles, {
    notYet: notYetId !== null && notYetId === leadId,
    visiting,
  });
  // R-399: the rows stop at a page; what is said of all of them doesn't.
  const partial = (total ?? 0) > bottles.length;
  const countOfItem = { itemId, type: itemType };
  const recount = useReread(MyBottleCountsQuery, countOfItem);
  const [{ data: counted }] = useQuery({
    query: MyBottleCountsQuery,
    variables: countOfItem,
    pause: !partial,
    requestPolicy: "cache-and-network",
  });
  // Opened, finished, moved or added since: they are counted again.
  const drawn = `${total} ${bottles.map(({ id, cellarId: at, openAt, emptyAt }) => `${id} ${at} ${openAt} ${emptyAt}`).join()}`;
  const countedFor = useRef(drawn);
  useEffect(() => {
    if (countedFor.current === drawn) return;
    countedFor.current = drawn;
    if (partial) void recount();
  }, [drawn, partial, recount]);
  const counts =
    counted?.item?.__typename === "QueryItemSuccess"
      ? (counted.item.data?.myBottleCounts.edges.map(({ node }) => node) ??
        null)
      : null;
  const block = partial
    ? countedBlock(
        read,
        counts,
        noun,
        new Map(addableCellars.map(({ id, name }) => [id, name])),
      )
    : read;
  const heldNow =
    partial && counts !== null
      ? counts.reduce((sum, count) => sum + count.sealed + count.open, 0)
      : bottles.filter((bottle) => bottle.emptyAt === null).length;
  const lead = block.lead;
  const asking = block.asking ? lead : null;
  const [asked, setAsked] = useState<{
    itemId: string;
    bottles: readonly BlockBottle[];
  }>({ itemId, bottles: [] });
  if (asked.itemId !== itemId) setAsked({ itemId, bottles: [] });
  else if (
    asking !== null &&
    !asked.bottles.some((bottle) => bottle.id === asking.id)
  ) {
    setAsked({ itemId, bottles: [...asked.bottles, asking] });
  }
  const hasOpen = block.rows.some((row) => row.kind === "open");
  const byId = new Map(bottles.map((bottle) => [bottle.id, bottle]));
  const severalCellars =
    new Set(
      bottles
        .filter((bottle) => bottle.emptyAt === null)
        .map((bottle) => bottle.cellarId),
    ).size > 1;

  // The viewer's day, set after mount so the server and browser agree.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(localDay(new Date())), []);
  // VA-2: the block's line speaks for every bottle still here. When they
  // differ, each row says its own and the block says none.
  const windowFor = (bottle: BlockBottle) =>
    windowOf(byId.get(bottle.id), freshness, today);
  const windows = new Set(
    bottles.filter((bottle) => bottle.emptyAt === null).map(windowFor),
  );
  const sharedWindow = windows.size === 1 ? [...windows][0] : null;

  const setLevel = async (
    bottle: BlockBottle,
    input: {
      percentageRemaining?: number;
      emptyAt?: string | null;
      openAt?: string | null;
    },
  ) =>
    unwrapResult(
      (
        await updateItem({
          cellarId: bottle.cellarId,
          cellarItemId: bottle.id,
          input,
        })
      ).data?.updateCellarItem,
      "CellarItem",
    );

  const failed = (title: string, message?: string) =>
    notify(title, { tone: "error", description: message });

  /**
   * Put back on a finished row (ITM-29, W2-14): this bottle, back at the
   * level it had (else a drop), with Undo that finishes it again on the day
   * it was finished. The write names no level: the server puts back the one it
   * kept, which may have changed since this page read it (VP-2), or a drop.
   * One that finishing opened comes back sealed, as Undo gives it (R-278).
   */
  const onPutBack = async (bottle: BlockBottle) => {
    setPuttingBackId(bottle.id);
    const sealed = bottle.openAt === null || openedByFinishing(bottle);
    const saved = await setLevel(bottle, {
      emptyAt: null,
      ...(openedByFinishing(bottle) ? { openAt: null } : {}),
    });
    setPuttingBackId(null);
    if (!saved.ok) {
      // XC-1: someone put it back first; the block reads it as it is now.
      if (saved.error.code === "CONFLICT") {
        changed();
        notify("Already put back", { description: saved.error.message });
        return;
      }
      failed(`Couldn’t put this ${noun.one} back`, saved.error.message);
      return;
    }
    const { percentageRemaining: level } = readFragment(
      CellarItemRowFragment,
      saved.data,
    );
    changed();
    const undoPutBack = async () => {
      const undone = unwrapResult(
        (
          await emptyItem({
            cellarId: bottle.cellarId,
            cellarItemId: bottle.id,
          })
        ).data?.emptyCellarItem,
        "CellarItem",
      );
      if (!undone.ok) {
        changed();
        failed("Couldn’t undo that", undone.error.message);
        return;
      }
      // Finishing keeps the level for a later Put back and stamps today; the
      // second write puts back the dates and the level it had.
      const dated = await setLevel(bottle, {
        emptyAt: bottle.emptyAt,
        percentageRemaining: bottle.percentageRemaining,
        ...(sealed ? { openAt: bottle.openAt } : {}),
      });
      changed();
      if (!dated.ok) {
        failed(
          "Finished again, but dated today",
          "Couldn’t bring back the day it was first finished.",
        );
      } else notify("Change undone");
    };
    notify(
      sealed && level === 100 ? "Put back · sealed" : putBackMessage(level),
      { undo: () => void undoPutBack() },
    );
  };

  /** Not yet on "Finished it?": it keeps a drop, with Undo (Cellars-Pour). */
  const onNotYet = async (bottle: BlockBottle) => {
    setNotYetId(bottle.id);
    const before = bottle.percentageRemaining;
    const saved = await setLevel(bottle, {
      percentageRemaining: NOT_YET_LEVEL,
    });
    if (!saved.ok) {
      setNotYetId(null);
      failed("Couldn’t keep it", saved.error.message);
      return;
    }
    changed();
    const undoNotYet = async () => {
      const undone = await setLevel(bottle, { percentageRemaining: before });
      setNotYetId(null);
      changed();
      if (!undone.ok) failed("Couldn’t undo that", undone.error.message);
      else notify("Change undone");
    };
    notify("Kept · a drop left", { undo: () => void undoNotYet() });
  };

  /** Finished in the block: on to "How was it?" in the Pour sheet. */
  const leadForRate = lead;
  const onFinished = useCallback(() => {
    if (leadForRate === null) return;
    actions?.pour({
      cellarId: leadForRate.cellarId,
      cellarItemId: leadForRate.id,
      openAt: leadForRate.openAt,
      percentageRemaining: 0,
      start: "rate",
    });
  }, [actions, leadForRate]);

  /** Finish on an open beer: one write, no check-in, with Undo (ITEM-6). */
  const onFinish = async (bottle: BlockBottle) => {
    actedAt.current = performance.now();
    setFinishingId(bottle.id);
    const result = await finishBottle(
      { empty: emptyItem, update: updateItem },
      { ...bottle, isOwner: true },
    );
    setFinishingId(null);
    actedAt.current = performance.now();
    if (!result.ok) {
      failed(`Couldn’t finish this ${noun.one}`, result.message);
      return;
    }
    changed();
    notify("Marked finished", {
      undo: () => {
        void result.undo().then((undone) => {
          if (!undone.ok) failed("Couldn’t undo that", undone.message);
          changed();
        });
      },
    });
  };

  const onOpenOne = (bottle: BlockBottle) => {
    actedAt.current = performance.now();
    setOpeningId(bottle.id);
    startOpen(async () => {
      const result = await openBottle(
        { open: openItem, update: updateItem },
        { ...bottle, isOwner: true },
      );
      setOpeningId(null);
      actedAt.current = performance.now();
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

  // T1: Drink tonight's link (`?act=pour`, `drinkHref`) names the bottle in the
  // address. An open one has Pour up; any other act is brought into view and
  // focused, and waits for the tap, for it would write. The address then
  // drops the request, so a reload or Back doesn't ask again.
  const actButton = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  const asksFor = block.rows.find((row) =>
    row.bottles.some((bottle) => bottle.id === selectedId),
  );
  const startAct = () => {
    const asked = asksFor?.bottles.find((bottle) => bottle.id === selectedId);
    if (asksFor?.act === "pour" && asked !== undefined) {
      pour(asked, actButton.current);
      return;
    }
    (actButton.current ?? section.current)?.scrollIntoView({ block: "center" });
    actButton.current?.focus({ preventScroll: true });
  };
  const start = useRef(startAct);
  start.current = startAct;
  useEffect(() => {
    if (selectedId === null || !asksToPour()) return;
    onPageEntry(() => {
      if (!asksToPour()) return;
      const address = new URL(window.location.href);
      address.searchParams.delete("act");
      // A string: the service worker can't clone a URL (V2-8).
      window.history.replaceState(null, "", address.toString());
      start.current();
    });
  }, [selectedId]);

  const pour = (bottle: BlockBottle, anchor: HTMLElement | null) =>
    actions?.pour({
      cellarId: bottle.cellarId,
      cellarItemId: bottle.id,
      openAt: bottle.openAt,
      percentageRemaining: bottle.percentageRemaining,
      // From md the pour is a popover under this button (DSA-93).
      ...(anchor === null ? {} : { anchor }),
    });

  const actFor = (row: BlockRow) => {
    const first = row.bottles[0];
    if (first === undefined || row.act === null) return null;
    const ref = row === asksFor ? actButton : undefined;
    if (row.act === "open") {
      const busy = openingId === first.id;
      return (
        <LoadingButton
          variant="outline"
          className="relative z-10 shrink-0"
          loading={busy}
          disabled={openingId !== null}
          ref={ref}
          data-item-key="p"
          onClick={() => onOpenOne(first)}
        >
          {busy ? "Opening" : hasOpen ? "Open another" : "Open one"}
        </LoadingButton>
      );
    }
    if (row.act === "finish") {
      const busy = finishingId === first.id;
      return (
        <LoadingButton
          variant="outline"
          className="relative z-10 shrink-0"
          loading={busy}
          disabled={finishingId !== null}
          ref={ref}
          data-item-key="p"
          onClick={() => void onFinish(first)}
        >
          {busy ? "Finishing" : "Finish"}
        </LoadingButton>
      );
    }
    if (row.act === "pour") {
      return (
        <Button
          variant="outline"
          className="relative z-10 shrink-0"
          aria-haspopup="dialog"
          ref={ref}
          data-item-key="p"
          onClick={(event) => pour(first, event.currentTarget)}
        >
          {words.pour}…
        </Button>
      );
    }
    const busy = puttingBackId === first.id;
    return (
      <LoadingButton
        variant="outline"
        className="relative z-10 shrink-0"
        loading={busy}
        disabled={puttingBackId !== null}
        aria-label={`Put this ${noun.one} back`}
        onClick={() => void onPutBack(first)}
      >
        {busy ? "Putting back" : "Put back"}
      </LoadingButton>
    );
  };

  const checkIn =
    block.asking || hideCheckIn ? null : (
      <Button
        className="shrink-0"
        aria-haspopup="dialog"
        data-item-key="c"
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
    );
  // F-270 (Cellars-desktop `shelf-pane`): in a pane the lead bottle's act
  // (Pour…, Open one) sits beside Check in under the level, not in its row.
  const pairedRow = paired
    ? (block.rows.find((row) => row.bottles[0]?.id === lead?.id) ?? null)
    : null;
  const pairedAct =
    pairedRow === null || block.asking ? null : actFor(pairedRow);

  const state = (
    <>
      <div className="flex min-h-11 items-center gap-3">
        <p
          data-slot="bottle-status"
          // F-120: the state line is 26/30 at weight 300 (KIT light type).
          className="tabular min-w-0 flex-1 truncate font-light text-[26px] text-ink leading-[30px] tracking-[-0.015em]"
        >
          {block.status}
        </p>
        {!paired && checkIn}
      </div>

      {asked.bottles.map((bottle) => (
        <FinishAsk
          key={bottle.id}
          bottle={asking?.id === bottle.id ? asking : bottle}
          asking={asking?.id === bottle.id}
          gone={(byId.get(bottle.id)?.emptyAt ?? null) !== null}
          onNotYet={() => onNotYet(bottle)}
          onFinished={onFinished}
          onPutBack={() => actions?.putBack(bottle.id)}
        />
      ))}
      {block.level !== null && !block.asking && (
        <LevelCells level={block.level} />
      )}
      {sharedWindow && !block.asking && (
        <WindowLine line={sharedWindow} ready={today !== null} />
      )}
      {paired && (checkIn !== null || pairedAct !== null) && (
        <div data-slot="bottle-acts" className="flex flex-wrap gap-3">
          {checkIn}
          {pairedAct}
        </div>
      )}
    </>
  );

  const rows =
    bottles.length === 0 ? (
      <div data-slot="your-bottles-empty" className="flex flex-wrap gap-3">
        {/* With no cellar the sheet is the door to one (F-125). */}
        <Button
          variant="outline"
          aria-haspopup="dialog"
          onClick={() => setAdding(true)}
        >
          Add a {noun.one}
        </Button>
        {wantToTry}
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
                <BottleRowButton
                  title={row.title}
                  text={rowText(row, byId.get(first.id), {
                    severalCellars,
                  })}
                  window={windows.size > 1 ? windowFor(first) : null}
                  ready={today !== null}
                  onOpen={() => {
                    if (
                      openingId !== null ||
                      finishingId !== null ||
                      performance.now() - actedAt.current < gesture.holdMs
                    ) {
                      return;
                    }
                    setSheetFor(first);
                    setSheetOpen(true);
                  }}
                  glyph={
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
                  }
                />
                {row === pairedRow && pairedAct !== null ? null : actFor(row)}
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
                    {cellar.count !== "" && (
                      <span className="t-cap tabular text-ink-2">
                        {cellar.count}
                      </span>
                    )}
                  </span>
                  <ChevronRight aria-hidden className="size-5 text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {wantToTry !== null && <div className="px-4 pt-2">{wantToTry}</div>}
        <HeldBackNote
          shown={bottles.length}
          total={total}
          noun={noun.many}
          order="first"
        />
      </div>
    );

  return (
    <section
      ref={section}
      id="your-bottles"
      data-slot="your-bottles"
      aria-label="In your cellar"
      className="flex flex-col gap-4 rounded-lg bg-card px-4 py-4"
    >
      {cellarsFirst ? (
        <>
          <h3 className="t-head m-0 text-ink">In your cellars</h3>
          {rows}
          {state}
        </>
      ) : (
        <>
          {state}
          {rows}
        </>
      )}
      {sheetFor !== null && (
        <ThisBottleDialog
          key={sheetFor.id}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          bottle={sheetFor}
          itemType={itemType}
          cellars={addableCellars}
          others={heldNow - (sheetFor.emptyAt === null ? 1 : 0)}
          onSaved={changed}
          onMoved={(to) => {
            // The bottle's URL names its cellar: follow it there, once the
            // closing sheet's own history Back has landed, or that Back
            // would cancel the replace (ITEM-4).
            if (sheetFor.id !== selectedId) {
              changed();
              return;
            }
            afterHistorySettles(() => {
              navigate.replace(bottleHref(to, itemType, sheetFor.id));
              changed();
            });
          }}
        />
      )}
      <AddToCellarSheet
        open={adding}
        onOpenChange={setAdding}
        itemId={itemId}
        itemType={itemType}
        cellars={addableCellars}
        cellarId={cellarId}
      />
    </section>
  );
}

/** Kept for callers that only need the gauge (the visitor's bottle card). */
export { LevelGauge };
