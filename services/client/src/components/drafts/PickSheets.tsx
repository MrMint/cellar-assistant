"use client";

import { type ReactNode, useState } from "react";
import { Cellar } from "@/components/app/icons";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { TypeGlyph } from "@/components/app/TypeChip";
import { KIND_SHEET_ORDER } from "@/components/capture/which-one/KindSheet";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEnum } from "@/hooks/useEnum";
import type { SetDraftsInput } from "@/lib/api/batch";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { DraftCellar } from "./FinishOneSheet";
import { asksStyle, PICK_WORDS, type PickOf, yearsFrom } from "./finish-many";

/** One answer, for `setDrafts`, and the words the toast says it in. */
export type Answer = {
  readonly set: Omit<SetDraftsInput, "batchId" | "draftIds">;
  readonly words: string;
};

const CELL =
  "t-head flex items-center justify-center rounded-lg border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100 [@media(hover:hover)]:hover:bg-raised";
const ROW =
  "flex min-h-14 w-full items-center gap-4 rounded-lg px-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised";

function Choice({
  className,
  onPick,
  children,
}: {
  className: string;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        feedback("detent");
        onPick();
      }}
    >
      {children}
    </button>
  );
}

/** Finish-many `year-pick`: No vintage, then the years back from this one. */
function Years({ onAnswer }: { onAnswer: (answer: Answer) => void }) {
  return (
    <div className="flex flex-col gap-3 pb-4">
      <Choice
        className={cn(CELL, "min-h-12")}
        onPick={() =>
          onAnswer({ set: { year: { nonVintage: true } }, words: "No vintage" })
        }
      >
        No vintage
      </Choice>
      <fieldset
        aria-label="Year"
        className="m-0 grid min-w-0 grid-cols-4 gap-2 border-0 p-0"
      >
        {yearsFrom(new Date(clockNow()).getFullYear()).map((year) => (
          <Choice
            key={year}
            className={cn(CELL, "tabular min-h-12")}
            onPick={() =>
              onAnswer({ set: { year: { vintage: year } }, words: `${year}` })
            }
          >
            {year}
          </Choice>
        ))}
      </fieldset>
    </div>
  );
}

function Styles({
  kind,
  onAnswer,
}: {
  kind: "WINE" | "SPIRIT";
  onAnswer: (answer: Answer) => void;
}) {
  const { options, loading, error } = useEnum(
    kind === "WINE" ? "wineStyle" : "spiritType",
  );
  if (options.length === 0) {
    return (
      <p role="status" className="t-body m-0 flex items-center gap-2 pb-4">
        {loading ? <Spinner aria-hidden /> : null}
        {loading
          ? "Loading"
          : error === null
            ? "None to pick"
            : "Couldn’t load these. Close this and try again."}
      </p>
    );
  }
  return (
    <div className="flex flex-col pb-4">
      {options.map(({ value, label }) => (
        <Choice
          key={value}
          className={cn(ROW, "t-body text-ink")}
          onPick={() =>
            onAnswer({
              set: { kind: { itemType: kind, style: value } },
              words: label,
            })
          }
        >
          {label}
        </Choice>
      ))}
    </div>
  );
}

const hasStyle = (kind: ApiItemType): kind is "WINE" | "SPIRIT" =>
  asksStyle(kind) && (kind === "WINE" || kind === "SPIRIT");

/**
 * One pick for many (Finish-many `year-pick`, `kind-pick`): the pick is the
 * answer and writes at once. A wine or a spirit goes on to its style, which it
 * can't go in without.
 */
export function PickSheet({
  pick,
  subject,
  sureKind,
  cellars,
  onOpenChange,
  onAnswer,
}: {
  /** Null while it is closed. */
  pick: PickOf | null;
  /** "22 drinks", or the one drink's name. */
  subject: string;
  /** The one drink's own kind, when only its style is missing. */
  sureKind: ApiItemType | null;
  cellars: readonly DraftCellar[];
  onOpenChange: (open: boolean) => void;
  onAnswer: (answer: Answer) => void;
}) {
  const [picked, setPicked] = useState<ApiItemType | null>(null);
  const kind = picked ?? sureKind;
  const style =
    pick === "kind" && kind !== null && hasStyle(kind) ? kind : null;
  const close = () => {
    setPicked(null);
    onOpenChange(false);
  };
  const answer = (answered: Answer) => {
    close();
    onAnswer(answered);
  };
  // Kept while the sheet closes, so it doesn't empty on its way down.
  const [last, setLast] = useState({ pick: pick ?? "year", subject });
  if (pick !== null && (last.pick !== pick || last.subject !== subject)) {
    setLast({ pick, subject });
  }
  const word =
    style === null
      ? PICK_WORDS[last.pick]
      : style === "WINE"
        ? "Wine style"
        : "Spirit type";
  return (
    <ResponsiveDialog
      open={pick !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={`${word} for ${last.subject}`}
    >
      {last.pick === "year" ? (
        <Years onAnswer={answer} />
      ) : last.pick === "cellar" ? (
        <div className="flex flex-col pb-4">
          {cellars.map(({ id, name }) => (
            <Choice
              key={id}
              className={ROW}
              onPick={() => answer({ set: { cellarId: id }, words: name })}
            >
              <Cellar aria-hidden className="size-5 shrink-0 text-glyph" />
              <span className="t-body min-w-0 wrap-break-word text-ink">
                {name}
              </span>
            </Choice>
          ))}
        </div>
      ) : style !== null ? (
        <div className="flex flex-col gap-2">
          <Styles kind={style} onAnswer={answer} />
          {sureKind === null && (
            <Button
              variant="outline"
              className="mb-4 self-start"
              onClick={() => setPicked(null)}
            >
              Another kind
            </Button>
          )}
        </div>
      ) : (
        <fieldset
          aria-label="Kind"
          className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0 pb-4"
        >
          {KIND_SHEET_ORDER.map((each) => (
            <Choice
              key={each}
              className={cn(CELL, "min-h-19 flex-col gap-1.5")}
              onPick={() =>
                hasStyle(each)
                  ? setPicked(each)
                  : answer({
                      set: { kind: { itemType: each } },
                      words: itemTypeLabel(each),
                    })
              }
            >
              <TypeGlyph type={each} className="size-6 text-glyph" />
              {itemTypeLabel(each)}
            </Choice>
          ))}
        </fieldset>
      )}
    </ResponsiveDialog>
  );
}
