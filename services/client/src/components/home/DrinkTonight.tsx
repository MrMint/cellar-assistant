"use client";

import { useSyncExternalStore } from "react";
import { ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { ShellBlocks } from "@/components/app/LoadingShell";
import { Photo } from "@/components/app/parts/Photo";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { Skeleton } from "@/components/ui/skeleton";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { DrinkTonightSheet } from "./DrinkTonightSheet";
import {
  type TonightAnswer,
  type TonightBottle,
  tonightLine,
} from "./drink-tonight";
import { useTonight } from "./useTonight";

/** The row and its skeleton: 64 tall, taller only for larger text. */
const ROW_CLASS =
  "flex min-h-16 w-full items-center gap-3 rounded-md bg-card p-[5px] pr-3";

/**
 * Drink tonight on Home (Drink-tonight `home`): the first pick's photo and
 * name over how many more there are. It opens the sheet, or the dialog from
 * `md`. With nothing that fits it is not there; with everything put away it
 * stays, as the way back.
 */
export function DrinkTonight({ first }: { first: TonightAnswer }) {
  const tonight = useTonight(first);
  const { picks, skipped, open, setOpen } = tonight;
  const lead = picks[0];
  const line = tonightLine(picks.length);
  const row = lead !== undefined || skipped > 0;
  return (
    <>
      {row && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={
            lead === undefined
              ? "Drink tonight, all skipped until tomorrow"
              : `${line}: ${lead.name}`
          }
          data-slot="drink-tonight-row"
          onClick={() => {
            feedback("press");
            setOpen(true);
          }}
          className={cn(
            ROW_CLASS,
            "relative text-left text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
          )}
        >
          <Thumb bottle={lead} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-head truncate">
              {lead?.name ?? "Drink tonight"}
            </span>
            <span className="t-cap truncate text-ink-2">{line}</span>
          </span>
          <ChevronRight
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-4 shrink-0 text-ink-3"
          />
          <HapticOverlay />
        </button>
      )}
      {(row || open) && <DrinkTonightSheet tonight={tonight} />}
    </>
  );
}

function Thumb({ bottle }: { bottle: TonightBottle | undefined }) {
  const Glyph = itemTypeTokens[bottle?.type ?? "WINE"].glyph;
  return (
    <span
      aria-hidden
      className="relative flex size-13.5 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised"
    >
      <Photo
        url={bottle?.photoUrl}
        sizes="54px"
        placeholder={getNextPlaceholder(bottle?.placeholder)}
        className="object-cover"
        fallback={
          <Glyph strokeWidth={ICON_STROKE} className="size-6 text-glyph" />
        }
      />
    </span>
  );
}

const noSubscribe = () => () => {};

/**
 * The row while the picks are on their way. Coming from another page its
 * place is held. In the server's HTML nothing is drawn, for there may be no
 * row, and `HomeSlot` draws nothing under it until that is known (T3).
 */
export function DrinkTonightPending() {
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  if (!inBrowser) return <span hidden data-tonight-pending />;
  return (
    <ShellBlocks>
      <div className={ROW_CLASS}>
        <Skeleton className="size-13.5 shrink-0 rounded-sm" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
    </ShellBlocks>
  );
}
