"use client";

import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useClient, useMutation, useQuery } from "urql";
import { Check, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { BandSheet } from "@/components/app/parts/BandSheet";
import { type Band, bandName } from "@/components/app/parts/Rank";
import { formatKitScore } from "@/components/app/parts/Stars";
import { RatingInput } from "@/components/app/RatingInput";
import {
  ResponsiveDialog,
  useHeldDesktop,
} from "@/components/app/ResponsiveDialog";
import { useNavigate } from "@/components/app/useNavigate";
import { gaugeCells } from "@/components/cellar/bottle-state";
import { ApiError } from "@/components/cellar-api/ApiError";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  DeleteDrinkLogMutation,
  DrinkLogEntryFragment,
  LogDrinkMutation,
} from "@/components/drink-log/queries";
import { useServerAnswer } from "@/components/item/parts/server-answer";
import { historyStepFailure } from "@/components/tier-list/history";
import {
  RemoveItemFromTierListMutation,
  ReorderBandMutation,
  UndoTierListEditMutation,
} from "@/components/tier-list/queries";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useReread } from "@/hooks/useReread";
import {
  CellarItemRowFragment,
  SetCellarItemPercentageMutation,
} from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import {
  AddItemReviewMutation,
  UpdateItemReviewMutation,
} from "@/lib/api/items";
import {
  type ApiFailure,
  failureFromTransport,
  unwrapResult,
} from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { PourLevel } from "./PourLevel";
import {
  type BottleLevel,
  FINISHED,
  giveBack,
  giveBackProblem,
  type LevelDeps,
  levelProblem,
  levelStayed,
  pourFrom,
  startPour,
} from "./pour-level-write";
import {
  type BottleBefore,
  bandCounts,
  bandMoveOrder,
  canPourTo,
  clampLevel,
  crossesStop,
  defaultPour,
  GLASS_PRESETS,
  type ListPlacement,
  levelAfterPreset,
  levelStops,
  ownPlacements,
  pourAmount,
  pouredMessage,
  pourLabel,
  pourWords,
  presetAmount,
  rankAfterMove,
  rankOf,
} from "./pour-plan";
import {
  PourBottleLevelQuery,
  PourFollowUpQuery,
  PourTierListBandQuery,
} from "./queries";
import { RatePourProvider, useSayPoured } from "./rate-pour";

export type PourBottle = {
  readonly cellarId: string;
  readonly cellarItemId: string;
  readonly openAt: string | null;
  readonly percentageRemaining: number;
  /**
   * Where the sheet opens: the pour (the default), or "How was it?" after
   * the bottle block's inline Finished (Cellars-Pour `rate`).
   */
  readonly start?: "rate";
  /**
   * The Pour… button that opened it. From `md` the pour is a popover under
   * it (Cellars-desktop `item-pour`, DSA-93); with none, or for "How was
   * it?", it stays the dialog.
   */
  readonly anchor?: HTMLElement | null;
};

export type PourSubject = {
  readonly itemType: ApiItemType;
  readonly itemId: string;
  readonly itemName: string;
};

export type PourSheetHandle = {
  /**
   * R-409: the bottle Finished took is back, so its "How was it?" closes.
   * Stars picked and not saved keep it open: they are the drink's.
   */
  putBack: (cellarItemId: string) => void;
};

type PourSheetProps = {
  ref?: Ref<PourSheetHandle>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bottle: PourBottle;
  subject: PourSubject;
  /** After any write: re-read the page. */
  onChanged?: () => void;
};

type Step = "pour" | "rate" | "band";

const mintId = (): string => crypto.randomUUID();

/**
 * The Pour sheet (X03): **open + log + level** in one thumb-zone action from
 * the bottle — the bottle page's ActionBar and the cellar's bottle cards.
 *
 * 1. **Pour.** The liquid in the bottle's silhouette is the control
 *    (`PourLevel`; a plain slider under reduced motion). Per-type glass
 *    presets move it — a glass of wine is 150 ml of 750 — and "The rest"
 *    empties it. Who and when are not asked here (RA-14, ITM-57): they are
 *    the Check in sheet's. The button writes `logDrink` (with the bottle) and
 *    then one `setCellarItemPercentage` — the level, and `openAt` for a
 *    sealed bottle, which is how the first pour opens it — worked out from
 *    the level the bottle is at then (VC-3, `pour-level-write.ts`). A toast
 *    offers Undo: the log deleted and what it took given back.
 * 2. **The last pour** (level 0) writes 0% and closes, with Undo; the
 *    bottle block then asks "Finished it?" in the card (Cellars-Pour
 *    `last-pour`, FI2-7). Its Finished opens this sheet on step 3
 *    (`bottle.start`).
 * 3. **Rate** — the review (one per item, D5), not this log: the N30
 *    `RatingInput`, prefilled with your rating if you have one.
 * 4. **A band from that rating** (`bandForScore`, X23's rule) for each of
 *    your tier lists the item is on: "Move to Outstanding" in one tap,
 *    with Undo through the list's own history.
 *
 * A failed write says "The level didn't save." under the presets and the
 * primary turns into Try again (`pour-error`, FI2-20).
 *
 * Retrying after a failure is safe: the log's id is minted once per opening,
 * so a second "Pour" is the same log (§8.4) and then the level it missed.
 */
export function PourSheet(props: PourSheetProps) {
  return (
    <RatePourProvider>
      <Pouring {...props} />
    </RatePourProvider>
  );
}

function Pouring({
  ref,
  open,
  onOpenChange,
  bottle,
  subject,
  onChanged,
}: PourSheetProps) {
  const type = subject.itemType;
  const startStep: Step = bottle.start ?? "pour";
  const unsaved = useRef(false);
  useImperativeHandle(
    ref,
    () => ({
      putBack: (id) => {
        if (startStep !== "rate" || id !== bottle.cellarItemId) return;
        if (!unsaved.current) onOpenChange(false);
      },
    }),
    [startStep, bottle.cellarItemId, onOpenChange],
  );

  // What the bottle was when the sheet opened: what the level starts from.
  const [before, setBefore] = useState<BottleBefore>({
    percentageRemaining: clampLevel(bottle.percentageRemaining),
    openAt: bottle.openAt,
  });
  const from = before.percentageRemaining;
  const [step, setStep] = useState<Step>(startStep);
  const [level, setLevel] = useState(() => defaultPour(type, from));
  const [logId, setLogId] = useState(mintId);
  const [error, setError] = useState<ApiFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const progress = useRef(startPour(from));

  const client = useClient();
  const { cellarId, cellarItemId } = bottle;
  const [, setPercentage] = useMutation(SetCellarItemPercentageMutation);
  const levels = useMemo(
    (): LevelDeps => ({
      write: async (input) => {
        const written = unwrapResult(
          (await setPercentage({ cellarId, cellarItemId, ...input })).data
            ?.setCellarItemPercentage,
          "CellarItem",
        );
        return written.ok
          ? {
              ok: true,
              data: readFragment(CellarItemRowFragment, written.data),
            }
          : written;
      },
      read: async () => {
        const answer = await client
          .query(
            PourBottleLevelQuery,
            { cellarId, cellarItemId },
            { requestPolicy: "network-only" },
          )
          .toPromise();
        const cellar = unwrapResult(answer.data?.cellar, "Cellar");
        if (!cellar.ok) return cellar;
        const item = cellar.data.item;
        return item == null
          ? {
              ok: false,
              error: { ...FINISHED, code: "NOT_FOUND", reason: null },
            }
          : { ok: true, data: item };
      },
    }),
    [cellarId, cellarItemId, client, setPercentage],
  );

  // VC-3: what the page holds may be old, so the sheet reads the level as it
  // opens. An amount already picked is kept, off the new level.
  const picked = useRef(false);
  const pressed = useRef(false);
  const pick = (next: number) => {
    picked.current = true;
    setLevel(next);
  };
  const freshen = (read: BottleLevel) => {
    if (pressed.current) return;
    if (read.emptyAt !== null) {
      setError(FINISHED);
      return;
    }
    const now = clampLevel(read.percentageRemaining);
    progress.current = startPour(read.percentageRemaining);
    setBefore({ percentageRemaining: now, openAt: read.openAt });
    if (now === from) return;
    setLevel(
      !picked.current
        ? defaultPour(type, now)
        : level === 0
          ? 0
          : clampLevel(now - (from - level)),
    );
  };
  const onFresh = useRef(freshen);
  onFresh.current = freshen;
  useEffect(() => {
    if (!open || startStep !== "pour") return;
    let live = true;
    void levels.read().then((read) => {
      if (live && read.ok) onFresh.current(read.data);
    });
    return () => {
      live = false;
    };
  }, [open, startStep, levels]);

  // A fresh pour every time the sheet opens.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      const snapshot = {
        percentageRemaining: clampLevel(bottle.percentageRemaining),
        openAt: bottle.openAt,
      };
      setBefore(snapshot);
      setStep(startStep);
      setLevel(defaultPour(type, snapshot.percentageRemaining));
      setLogId(mintId());
      setError(null);
      progress.current = startPour(bottle.percentageRemaining);
      picked.current = false;
      pressed.current = false;
    }
    wasOpen.current = open;
  }, [open, bottle.percentageRemaining, bottle.openAt, type, startStep]);
  const [, logDrink] = useMutation(LogDrinkMutation);
  const [, deleteDrinkLog] = useMutation(DeleteDrinkLogMutation);

  const sayPoured = useSayPoured();

  const undoPour = useCallback(
    async (
      id: string,
      /** What the pour took, or null when it only checked in (R-133). */
      pour: { taken: number; left: number; sealed: boolean } | null,
    ) => {
      const removed = unwrapResult(
        (await deleteDrinkLog({ id })).data?.deleteDrinkLog,
        "DeletedDrinkLogPayload",
      );
      const restored = pour === null ? null : await giveBack(levels, pour);
      onChanged?.();
      if (!removed.ok || restored?.ok === false) {
        notify("Couldn't undo all of that pour", {
          tone: "error",
          description: !removed.ok
            ? removed.error.message
            : restored?.ok === false
              ? giveBackProblem(restored.error)
              : undefined,
        });
        return;
      }
      notify(pour === null ? "Check-in removed" : "Pour undone");
    },
    [deleteDrinkLog, onChanged, levels],
  );

  const pour = async () => {
    pressed.current = true;
    setBusy(true);
    setError(null);
    const logged = unwrapResult(
      (
        await logDrink({
          id: logId,
          input: {
            item: { type, id: subject.itemId },
            bottle: {
              cellarId: bottle.cellarId,
              cellarItemId: bottle.cellarItemId,
            },
          },
        })
      ).data?.logDrink,
      "LoggedDrinkPayload",
    );
    if (!logged.ok) {
      setBusy(false);
      setError(logged.error);
      return;
    }
    const at = readFragment(DrinkLogEntryFragment, logged.data.entry).createdAt;

    // The last of it writes 0% too: the bottle block then asks "Finished
    // it?" in the card (FI2-7), never this sheet.
    const saved = await pourFrom(
      levels,
      {
        amount: from - level,
        ...(before.openAt === null ? { openAt: at } : {}),
      },
      progress.current,
    );
    setBusy(false);
    // R-133: checked in, and no trying again can set the level. It is done.
    if (!saved.ok && !levelProblem(saved.error).final) {
      progress.current = saved.progress;
      // The drink is logged; the level is not. "Pour" again is the same log
      // (its id) and then the level.
      setError(saved.error);
      onChanged?.();
      return;
    }
    onOpenChange(false);
    onChanged?.();
    const id = logId;
    let message = "Checked in";
    let description: string | undefined;
    let undone: Parameters<typeof undoPour>[1] = null;
    if (saved.ok) {
      const { percentageRemaining: left, openAt } = saved.bottle;
      message = pouredMessage(type, clampLevel(left));
      undone = {
        taken: saved.taken,
        left,
        // Sealed again only if it was this pour that opened it.
        sealed:
          before.openAt === null &&
          openAt !== null &&
          Date.parse(openAt) === Date.parse(at),
      };
    } else description = levelStayed(saved.error);
    // ITEM-11: the pour's own entry, so rating the glass is not a second.
    sayPoured(
      message,
      {
        tone: "success",
        description,
        undo: () => void undoPour(id, undone),
      },
      { entryId: id, at, subject, onChanged },
    );
  };

  // After the last pour: your rating and the lists it is on.
  const followUpFor = { type: subject.itemType, itemId: subject.itemId };
  const asking = open && (step === "rate" || step === "band");
  const [followUp] = useQuery({
    query: PourFollowUpQuery,
    variables: followUpFor,
    requestPolicy: "network-only",
    pause: !asking,
  });
  // H-171: `useQuery` keeps its last answer through a close and a change of
  // drink, so each opening waits for the server's. A read after that one (the
  // rating just saved) replaces it in place.
  const [asked, setAsked] = useState({
    asking: false,
    answered: false,
    opening: 0,
  });
  const heard = useServerAnswer(PourFollowUpQuery, followUpFor, {
    showing: `${subject.itemType}:${subject.itemId}:${asked.opening}`,
    pause: !asking,
    requestPolicy: "network-only",
  });
  if (asking !== asked.asking) {
    setAsked({
      asking,
      answered: !asking && asked.answered,
      opening: asked.opening + (asking ? 1 : 0),
    });
  } else if (
    asking &&
    !asked.answered &&
    !followUp.fetching &&
    heard !== null
  ) {
    setAsked({ ...asked, answered: true });
  }
  const rereadFollowUp = useReread(PourFollowUpQuery, followUpFor);
  const followed = unwrapResult(followUp.data?.item, "QueryItemSuccess");
  const followItem = asked.answered && followed.ok ? followed.data.data : null;
  const kept = followItem?.myReview?.score ?? null;
  const placements = ownPlacements(
    followItem?.tierListEntries.edges.map((edge) => edge.node) ?? [],
    followUp.data?.me?.id ?? null,
  ).filter((placement) => isBand(placement.band));

  const { verb, doing } = pourWords(type);
  const title = step === "pour" ? verb : "How was it?";

  // R-276: the shape it opened in, so turning the phone keeps the amount.
  const desktop = useHeldDesktop(open);
  const anchor = bottle.anchor ?? null;
  const popover = desktop && anchor !== null && startStep === "pour";
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor]);

  const moveLevel = (next: number) => {
    if (crossesStop(level, next, levelStops(type, from))) feedback("detent");
    pick(next);
  };

  const submitLabel = busy
    ? doing
    : error !== null
      ? "Try again"
      : pourLabel(type, from, level);
  const levelLine =
    from === 0
      ? "left · the last of it"
      : level >= from
        ? "left · slide the level down"
        : `left · ${doing.toLowerCase()} ${pourAmount(type, from, level)}`;
  const problem = error === null ? null : levelProblem(error);
  const stuck = busy || problem?.final === true || !canPourTo(from, level);
  const levelError = problem !== null && (
    <p
      role="alert"
      className="t-cap m-0 flex items-center gap-1.5 text-danger"
      data-slot="pour-level-error"
    >
      <ErrorIcon aria-hidden className="size-4 shrink-0" />
      {problem.words}
    </p>
  );

  if (popover) {
    return (
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          onOpenChange(next);
        }}
      >
        <PopoverAnchor virtualRef={anchorRef} />
        <PopoverContent
          align="end"
          sideOffset={8}
          aria-label={verb}
          data-slot="pour-popover"
          collisionPadding={8}
          // A short window has room on neither side: the panel takes what
          // there is and scrolls.
          className="flex max-h-(--radix-popover-content-available-height) w-70 flex-col gap-3 overflow-y-auto p-4"
          onCloseAutoFocus={(event) => {
            // No trigger of its own: focus goes back to the Pour… button.
            event.preventDefault();
            anchorRef.current?.focus();
          }}
        >
          <p className="m-0 flex flex-col" aria-live="polite">
            <span className="t-title tabular font-light text-ink">
              {level}%
            </span>
            <span className="t-cap text-ink-2">{levelLine}</span>
          </p>
          <PourCells from={from} level={level} />
          <GlassPresets
            type={type}
            from={from}
            level={level}
            onPick={pick}
            compact
          />
          {levelError}
          <Button
            className="w-full"
            disabled={stuck}
            aria-busy={busy || undefined}
            onClick={() => void pour()}
            data-slot="pour-submit"
          >
            {busy && <Spinner aria-hidden />}
            {submitLabel}
          </Button>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <>
      <ResponsiveDialog
        open={open && step !== "band"}
        onOpenChange={(next) => {
          if (busy) return;
          onOpenChange(next);
        }}
        dismissible={!busy}
        title={title}
        description={
          step === "rate"
            ? kept === null
              ? subject.itemName
              : `${subject.itemName} · you gave it ${formatKitScore(kept)}`
            : undefined
        }
        footer={
          step === "pour" ? (
            // F-44: the CROSS-LOT form-sheet footer, as Check in's: the quiet
            // way out left, the primary right; from md both sit right.
            <div className="flex w-full items-center gap-3 md:justify-end">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                className="min-w-0 flex-1 md:flex-none"
                disabled={stuck}
                aria-busy={busy || undefined}
                onClick={() => void pour()}
                data-slot="pour-submit"
              >
                {busy && <Spinner aria-hidden />}
                {submitLabel}
              </Button>
            </div>
          ) : null
        }
      >
        {open && step === "pour" && (
          <div className="flex flex-col gap-4 pb-2" data-slot="pour-sheet">
            <p className="m-0 flex flex-col" aria-live="polite">
              <span className="t-score tabular text-ink">{level}%</span>
              <span className="t-cap text-ink-2">{levelLine}</span>
            </p>
            <PourLevel
              type={type}
              from={from}
              value={level}
              onChange={moveLevel}
            />
            <GlassPresets type={type} from={from} level={level} onPick={pick} />

            {levelError}
          </div>
        )}

        {open && step === "rate" && (
          <RateStep
            subject={subject}
            loading={!asked.answered}
            reviewId={followItem?.myReview?.id ?? null}
            kept={kept}
            onRated={() => {
              void rereadFollowUp();
              // R-447: the page under it shows the rating.
              onChanged?.();
              if (placements.length > 0) setStep("band");
              else onOpenChange(false);
            }}
            onKeep={() => {
              if (placements.length > 0) setStep("band");
              else onOpenChange(false);
            }}
            onSkip={() => onOpenChange(false)}
            unsaved={unsaved}
          />
        )}
      </ResponsiveDialog>

      {step === "band" && (
        <BandStep
          open={open}
          placements={placements}
          subject={subject}
          onChanged={() => onChanged?.()}
          onDone={() => onOpenChange(false)}
        />
      )}
    </>
  );
}

const isBand = (band: number): band is Band =>
  band === 1 || band === 2 || band === 3 || band === 4 || band === 5;

/**
 * The popover's level (Cellars-desktop `item-pour`): the block's ten cells,
 * what stays lit, and what this pour takes outlined in the action ink.
 */
function PourCells({ from, level }: { from: number; level: number }) {
  const kept = gaugeCells(level);
  const had = gaugeCells(from);
  return (
    <div aria-hidden data-slot="pour-cells" className="grid grid-cols-10 gap-1">
      {Array.from({ length: 10 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: ten fixed cells
          key={i}
          className={cn(
            "h-2 rounded-xs",
            i < kept
              ? "bg-ink-2"
              : i < had
                ? "border border-act-ink"
                : "bg-raised",
          )}
        />
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Glass presets                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The type's three pours and "The rest", as full-width rows with the amount
 * at the right (Cellars-Pour 04): one is on when the level sits exactly
 * there. A tap ticks and moves the level on its spring.
 */
function GlassPresets({
  type,
  from,
  level,
  onPick,
  compact = false,
}: {
  type: ApiItemType;
  from: number;
  level: number;
  onPick: (level: number) => void;
  /**
   * The popover's rows (Cellars-desktop `item-pour`): "Glass 150 ml" with a
   * radio mark at the right, no box around each.
   */
  compact?: boolean;
}) {
  const rows = [
    ...GLASS_PRESETS[type]
      .filter((preset) => levelAfterPreset(type, from, preset) > 0)
      .map((preset) => ({
        id: preset.id,
        label: preset.label,
        to: levelAfterPreset(type, from, preset),
        amount: presetAmount(type, preset),
      })),
    ...(from > 0
      ? [
          {
            id: "rest",
            label: "The rest",
            to: 0,
            amount: pourAmount(type, from, 0),
          },
        ]
      : []),
  ];
  return (
    <div
      role="radiogroup"
      aria-label="How much"
      className={cn("flex flex-col", compact ? "gap-0" : "gap-2")}
    >
      {rows.map((row) => {
        const on = level === row.to;
        if (compact) {
          return (
            // biome-ignore lint/a11y/useSemanticElements: a row that moves the level, styled as the board's option row.
            <button
              key={row.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-preset={row.id}
              onClick={() => {
                feedback("tick");
                onPick(row.to);
              }}
              className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-md px-2 text-left text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-raised"
            >
              <span className="t-body min-w-0 truncate">
                {row.label} <span className="tabular">{row.amount}</span>
              </span>
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-edge-2",
                )}
              >
                {on && (
                  <Check strokeWidth={ICON_STROKE + 1} className="size-3" />
                )}
              </span>
            </button>
          );
        }
        return (
          // biome-ignore lint/a11y/useSemanticElements: a row that moves the level, styled as the board's option row.
          <button
            key={row.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-preset={row.id}
            onClick={() => {
              feedback("tick");
              onPick(row.to);
            }}
            className={cn(
              "flex min-h-11 items-center justify-between gap-3 rounded-md border px-4 text-left outline-none transition-transform active:scale-[.97] focus-visible:ring-[3px] focus-visible:ring-ring/50",
              on ? "border-edge-2 bg-sel text-ink" : "border-edge-2 text-ink-2",
            )}
          >
            <span className="t-head min-w-0 truncate">{row.label}</span>
            <span className="t-cap tabular shrink-0 text-ink-2">
              {row.amount}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* After the last pour: rate, then the band                                    */
/* -------------------------------------------------------------------------- */

/**
 * "How was it?" — the review (one per item, D5), not this glass. Stars and
 * the score; Skip, and the primary: "Keep 4.0" for the rating you have,
 * "Save 2.5" once the stars change.
 */
function RateStep({
  subject,
  loading,
  reviewId,
  kept,
  onRated,
  onKeep,
  onSkip,
  unsaved,
}: {
  subject: PourSubject;
  loading: boolean;
  reviewId: string | null;
  kept: number | null;
  onRated: () => void;
  onKeep: () => void;
  onSkip: () => void;
  /** Told whether stars are picked that no Save has taken. */
  unsaved: RefObject<boolean>;
}) {
  const [score, setScore] = useState<number | null>(null);
  const [error, setError] = useState<ApiFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = score ?? kept;
  const changed = score !== null && score !== kept;
  useEffect(() => {
    unsaved.current = changed;
    return () => {
      unsaved.current = false;
    };
  }, [changed, unsaved]);

  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, updateReview] = useMutation(UpdateItemReviewMutation);

  const save = async () => {
    if (score === null) return;
    setSaving(true);
    setError(null);
    const saved =
      reviewId === null
        ? unwrapResult(
            (
              await addReview({
                itemId: subject.itemId,
                type: subject.itemType,
                input: { reviewId: crypto.randomUUID(), score },
              })
            ).data?.addItemReview,
            "ItemReview",
          )
        : unwrapResult(
            (
              await updateReview({
                itemId: subject.itemId,
                type: subject.itemType,
                reviewId,
                input: { score },
              })
            ).data?.updateItemReview,
            "ItemReview",
          );
    setSaving(false);
    if (!saved.ok) {
      setError(saved.error);
      return;
    }
    notify(`Rated ${formatKitScore(score)} · ${subject.itemName}`, {
      tone: "success",
    });
    onRated();
  };

  return (
    <div className="flex flex-col gap-5 pb-2" data-slot="pour-rate">
      {loading ? (
        <Spinner aria-label="Loading your rating" />
      ) : (
        <RatingInput
          label={`Rate ${subject.itemName}`}
          value={shown}
          onChange={(next) => setScore(next)}
        />
      )}
      {error !== null && <ApiError error={error} />}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" disabled={saving} onClick={onSkip}>
          Skip
        </Button>
        <Button
          disabled={shown === null || saving || loading}
          aria-busy={saving || undefined}
          onClick={() => (changed ? void save() : onKeep())}
        >
          {saving && <Spinner aria-hidden />}
          {shown === null
            ? "Save"
            : changed
              ? `Save ${formatKitScore(shown)}`
              : `Keep ${formatKitScore(shown)}`}
        </Button>
      </div>
    </div>
  );
}

/**
 * The band step: F2b's `BandSheet` for each of your lists the drink is on,
 * one after another, showing where it really sits (ruling 3: a list's band
 * is the list's, not the stars'). Choosing a band moves it to that band's
 * end with `reorderTierListBand` and toasts "Moved to Very good · #27 ·
 * Earl Grey" with Undo through the list's own history (D4).
 */
function BandStep({
  open,
  placements,
  subject,
  onChanged,
  onDone,
}: {
  open: boolean;
  placements: readonly ListPlacement[];
  subject: PourSubject;
  onChanged: () => void;
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);
  const placement = placements[index];
  const next = () => {
    if (index + 1 < placements.length) setIndex(index + 1);
    else onDone();
  };
  if (placement === undefined) return null;
  return (
    <ListBand
      // A fresh sheet (and read) per list.
      key={placement.tierListId}
      open={open}
      placement={placement}
      subject={subject}
      onChanged={onChanged}
      onClose={next}
    />
  );
}

function ListBand({
  open,
  placement,
  subject,
  onChanged,
  onClose,
}: {
  open: boolean;
  placement: ListPlacement;
  subject: PourSubject;
  /** Its place on the list moved, went or came back. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const [{ data, error: readError, fetching }] = useQuery({
    query: PourTierListBandQuery,
    variables: { tierListId: placement.tierListId },
    requestPolicy: "network-only",
  });
  const [, reorder] = useMutation(ReorderBandMutation);
  const [, removeEntry] = useMutation(RemoveItemFromTierListMutation);
  const [, undoEdit] = useMutation(UndoTierListEditMutation);
  const navigate = useNavigate();

  const list = unwrapResult(data?.tierList, "TierList");
  // `reorderTierListBand` takes the band's whole membership; past one page
  // the sheet cannot know it, nor the rank, so the list page places it.
  const tooLong = list.ok && list.data.items.pageInfo.hasNextPage;
  const items =
    list.ok && !tooLong ? list.data.items.edges.map((edge) => edge.node) : null;
  const band = isBand(placement.band) ? placement.band : 1;

  // A list it could not read (offline, a refused read) says so, rather than
  // leaving the sheet open with nothing in it (F-158).
  const failure = fetching
    ? null
    : readError !== undefined
      ? failureFromTransport(readError).message
      : data !== undefined && !list.ok
        ? list.error.message
        : null;

  // A long list is the list page's to place, and an unreadable one cannot be
  // placed here: on to the next list, once.
  const skipped = useRef(false);
  useEffect(() => {
    if ((tooLong || failure !== null) && !skipped.current) {
      skipped.current = true;
      if (failure !== null)
        notify(`Couldn’t open ${placement.name}`, {
          tone: "error",
          description: failure,
        });
      onClose();
    }
  }, [tooLong, failure, onClose, placement.name]);

  if (items === null) return null;
  const counts = bandCounts(items);
  const rank = rankOf(items, placement.entryId) ?? 1;
  const listHref = `/tier-lists/${placement.tierListId}`;

  // D4: an Undo names the edit it takes back, by the `seq` its write answered
  // with, so a newer edit from another device is never the one undone (H-30).
  // An answer without one (an older API, mid-deploy) offers no Undo.
  const undoFor = (seq: number | null | undefined, what: string) =>
    seq == null
      ? undefined
      : () => {
          void (async () => {
            const undone = unwrapResult(
              (
                await undoEdit({
                  tierListId: placement.tierListId,
                  expectedSeq: seq,
                })
              ).data?.undoTierListEdit,
              "TierListHistoryStep",
            );
            if (!undone.ok)
              notify(`Couldn’t undo that ${what}`, {
                tone: "error",
                description: historyStepFailure("undo", undone.error),
              });
            else onChanged();
          })();
        };

  const move = async (to: Band) => {
    const order = bandMoveOrder(items, placement.entryId, to);
    if (order === null) return;
    const moved = unwrapResult(
      (
        await reorder({
          tierListId: placement.tierListId,
          band: to,
          orderedIds: order,
          // H5-165: the history's Undo names the row that moved.
          movedId: placement.entryId,
        })
      ).data?.reorderTierListBand,
      "ReorderBandPayload",
    );
    if (!moved.ok) {
      notify(`Couldn’t move it on ${placement.name}`, {
        tone: "error",
        description: moved.error.message,
      });
      return;
    }
    onChanged();
    const landed = rankAfterMove(items, placement.entryId, to);
    notify(`Moved to ${bandName(to)} · #${landed} · ${subject.itemName}`, {
      tone: "success",
      undo: undoFor(moved.data.seq, "move"),
    });
  };

  // RSH-17: a removal is reversible, so it goes at once with Undo on the
  // toast (design §4.7), never behind a confirm.
  const remove = async () => {
    const removed = unwrapResult(
      (
        await removeEntry({
          tierListId: placement.tierListId,
          id: placement.entryId,
        })
      ).data?.removeTierListItem,
      "RemovedTierListItem",
    );
    if (!removed.ok) {
      notify(`Couldn’t remove it from ${placement.name}`, {
        tone: "error",
        description: removed.error.message,
      });
      return;
    }
    onChanged();
    // BandSheet has already closed itself (and moved on to the next list).
    notify(`Removed from ${placement.name}`, {
      undo: undoFor(removed.data.seq, "removal"),
    });
  };

  return (
    <BandSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      subject={subject.itemName}
      rank={rank}
      band={band}
      listType={subject.itemType}
      listName={placement.name}
      counts={counts}
      onChoose={(to) => void move(to)}
      onExactPosition={() => navigate.push(listHref)}
      onRemove={() => void remove()}
    />
  );
}
