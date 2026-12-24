"use client";

import type { ReactNode } from "react";
import { IconButton } from "@/components/app/IconButton";
import { Close, Warning } from "@/components/app/icons";
import { BatchLine } from "@/components/batch/BatchLine";
import { BatchProgress } from "@/components/batch/BatchProgress";
import {
  canResumeBatch,
  failedWords,
  isBatchMoving,
  resumeWords,
} from "@/components/batch/batch-words";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  againWords,
  checkingWords,
  goneWords,
  isStopped,
  refusedWords,
  untakenWords,
} from "./select-words";
import type { ListLine } from "./useListAdd";
import type { SelectActs } from "./useSelectActs";

/** A line drawn as `BatchLine look="bar"` is, for what is no batch. */
function PlainLine({
  title,
  sub,
  failed = false,
  children,
}: {
  title: string;
  sub?: string | null;
  failed?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label="What happened"
      data-slot="cellar-select-line"
      className="flex min-h-16 items-center gap-1.5 border-edge-2 border-t bg-raised py-2 pr-1.5 pl-4"
    >
      {failed && (
        <Warning aria-hidden className="mr-1 size-6 shrink-0 text-danger" />
      )}
      <div
        role={failed ? "alert" : "status"}
        className="flex min-w-0 flex-1 flex-col gap-px"
      >
        <span className="t-head tabular wrap-break-word text-ink">{title}</span>
        {sub != null && <span className="t-cap tabular text-ink-2">{sub}</span>}
      </div>
      {children}
    </section>
  );
}

/** Whether this screen has a line of its own to say, so its strip is drawn. */
export const hasOwnLine = (acts: SelectActs, list: ListLine | null): boolean =>
  list !== null ||
  acts.act?.phase === "refused" ||
  acts.act?.phase === "lost" ||
  acts.own !== null;

/**
 * What this screen's last act came to, with its Undo (Select-phone `moved`,
 * `finished`, `undone`, `moved-racks`): on the phone it stands on the bar, on
 * a desk under it. It stays until it is closed or the next act.
 */
export function SelectResult({
  acts,
  list,
  listBusy,
  onListDismiss,
  selecting,
  cellarId,
  onSee,
}: {
  acts: SelectActs;
  list: ListLine | null;
  listBusy: boolean;
  onListDismiss: () => void;
  selecting: boolean;
  cellarId: string | null;
  onSee: (batchId: string) => void;
}) {
  if (list !== null) {
    return (
      <PlainLine title={list.title} sub={list.sub} failed={list.failed}>
        {list.undo !== null && (
          <Button
            variant="outline"
            aria-label={`Undo, ${list.title}`}
            disabled={listBusy}
            onClick={list.undo}
          >
            Undo
          </Button>
        )}
        {list.again !== null && (
          <Button className="shrink-0" disabled={listBusy} onClick={list.again}>
            Try again
          </Button>
        )}
        <IconButton aria-label="Close" onClick={onListDismiss}>
          <Close aria-hidden />
        </IconButton>
      </PlainLine>
    );
  }
  const { act, own, last } = acts;
  const untaken =
    acts.untaken === null ? null : (
      <Problem words={untakenWords(acts.untaken)} />
    );
  if (act?.phase === "refused" || act?.phase === "lost") {
    const refused = act.phase === "refused";
    return (
      <>
        <PlainLine
          title={refused ? refusedWords(act) : "Couldn’t reach the server"}
          sub={
            refused ? (act.why ?? "Nothing has changed") : checkingWords(act)
          }
          failed
        >
          <TryAgain acts={acts} />
          {/* A lost one closes itself: what became of it is being asked. */}
          {refused && (
            <IconButton aria-label="Close" onClick={acts.dismiss}>
              <Close aria-hidden />
            </IconButton>
          )}
        </PlainLine>
        {untaken}
      </>
    );
  }
  if (own === null) return null;
  // Nothing went, and nothing can: the batch's own line has no words for it.
  if (own.stuck === true && own.bottlesDone === 0) {
    return (
      <>
        <PlainLine title={failedWords(own) ?? goneWords(acts.gone)} failed>
          <IconButton aria-label="Close" onClick={last.dismiss}>
            <Close aria-hidden />
          </IconButton>
        </PlainLine>
        {untaken}
      </>
    );
  }
  return (
    <>
      <BatchLine
        batch={own}
        look="bar"
        cellarId={cellarId ?? undefined}
        busy={last.busy}
        onUndo={() => void last.undo()}
        onSee={() => onSee(own.id)}
        onDismiss={last.dismiss}
      />
      {/* While selecting, the bar has the progress and what failed. */}
      {!selecting && <GoOn acts={acts} className="px-4 py-2" />}
      {acts.gone > 0 && (selecting || own.stuck !== true) && (
        <Problem words={goneWords(acts.gone)} />
      )}
      {last.problem !== null && <Problem words={last.problem} />}
      {untaken}
    </>
  );
}

/** Goes by the ticks: the same bottles again, or the ones ticked now. */
export function TryAgain({ acts }: { acts: SelectActs }) {
  const { act, again } = acts;
  if (act === null || again === null || again.picks.length === 0) return null;
  return (
    <Button className="tabular shrink-0" onClick={acts.retry}>
      {againWords(act, again)}
    </Button>
  );
}

const Problem = ({ words }: { words: string }) => (
  <p
    role="alert"
    className="t-cap m-0 border-rule border-t bg-raised px-4 py-2 text-ink"
  >
    {words}
  </p>
);

/** A batch still going, what failed of it, or the rest of a stopped one. */
export function GoOn({
  acts,
  className,
}: {
  acts: SelectActs;
  className?: string;
}) {
  const { last, own: batch } = acts;
  if (batch === null) return null;
  return (
    <div className={cn("bg-raised empty:hidden", className)}>
      {isStopped(batch) && canResumeBatch(batch) ? (
        <Button
          variant="outline"
          className="tabular w-full"
          disabled={last.busy !== null}
          onClick={() => void last.resume()}
        >
          {resumeWords(batch)}
        </Button>
      ) : (
        <BatchProgress
          batch={batch}
          busy={last.busy}
          onStop={() => void last.stop()}
          onResume={() => void last.resume()}
        />
      )}
    </div>
  );
}

/**
 * The line of a batch from before, or from somewhere else, on every list it
 * touched (Finish-many `later`): in the page, over the bottles.
 */
export function EarlierBatch({
  acts,
  cellarId,
  onSee,
}: {
  acts: SelectActs;
  cellarId: string | null;
  onSee: (batchId: string) => void;
}) {
  const { last } = acts;
  const { batch } = last;
  if (batch === null || acts.own !== null) return null;
  return (
    <div
      data-slot="cellar-last-batch"
      className="overflow-hidden rounded-md bg-card empty:hidden"
    >
      <BatchLine
        batch={batch}
        cellarId={cellarId ?? undefined}
        busy={last.busy}
        onStop={() => void last.stop()}
        onUndo={() => void last.undo()}
        onSee={() => onSee(batch.id)}
        onDismiss={last.dismiss}
      />
      {!isBatchMoving(batch.status) && canResumeBatch(batch) && (
        <div className="px-4 pb-3">
          <Button
            variant="outline"
            className="tabular w-full md:w-auto"
            disabled={last.busy !== null}
            onClick={() => void last.resume()}
          >
            {resumeWords(batch)}
          </Button>
        </div>
      )}
      {last.problem !== null && (
        <p role="alert" className="t-cap m-0 px-4 pb-3 text-ink">
          {last.problem}
        </p>
      )}
    </div>
  );
}
