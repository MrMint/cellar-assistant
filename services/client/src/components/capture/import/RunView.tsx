"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useClient, useQuery } from "urql";
import {
  ChevronDown,
  ChevronRight,
  Document,
  ListView,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { BatchPanel } from "@/components/batch/BatchPanel";
import {
  batchState,
  canResumeBatch,
  isBatchMoving,
  problemWords,
  resumeWords,
  undoGaveUp,
} from "@/components/batch/batch-words";
import type { Batch } from "@/components/batch/useBatch";
import { useViewerNow } from "@/components/batch/useViewerNow";
import { formatCount } from "@/components/cellar/list/model";
import { Button } from "@/components/ui/button";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { useReread } from "@/hooks/useReread";
import {
  BatchEntriesQuery,
  type BottleBatch,
  type ImportBottleRow,
  importBottles,
  undoBatch,
} from "@/lib/api/batch";
import { NOT_ADDED, refusalWords } from "./api";
import type { LeftOutRow, Run } from "./kept-file";
import { IMPORT_NAME_MAX, rowsWords } from "./plan";
import { RowLine, rowFacts } from "./RowLine";

/** Rows listed under a running import; the rest are counted. */
const LISTED = 100;

type Entry = { rowIndex: number; code: string | null };

/** The entries of one status, asked for again as the count moves. */
function useEntries(
  id: string | null,
  status: "PENDING" | "FAILED",
  moved: number,
): { entries: Entry[]; total: number } | null {
  const variables = { id: id ?? "", status: [status], first: LISTED };
  const [{ data }] = useQuery({
    query: BatchEntriesQuery,
    variables,
    pause: id === null,
    requestPolicy: "cache-and-network",
  });
  const reread = useReread(BatchEntriesQuery, variables);
  const [asked, setAsked] = useState(moved);
  useEffect(() => {
    if (id === null || asked === moved) return;
    setAsked(moved);
    void reread();
  }, [id, asked, moved, reread]);
  const found = id === null ? null : data?.bottleBatch?.entries;
  if (found == null) return null;
  return {
    total: found.totalCount ?? found.edges.length,
    entries: found.edges.flatMap(({ node }) =>
      node.rowIndex == null
        ? []
        : [{ rowIndex: node.rowIndex, code: node.code }],
    ),
  };
}

/** Why the server didn't take a row. */
const failedWords = (code: string | null): string => {
  switch (code) {
    case "UNKNOWN_STYLE":
      return "Its style isn’t one of this kind’s";
    case "CELLAR_GONE":
      return "You can’t add to this cellar any more";
    default:
      return "Didn’t go in";
  }
};

const nameOf = (row: ImportBottleRow): string => row.name ?? "No name";

const factsOf = (row: ImportBottleRow): string[] =>
  rowFacts({
    itemType: row.itemType ?? null,
    quantity: row.quantity,
    vintage: row.vintage,
    noVintage: row.nonVintage === true,
    style: row.style,
    maker: row.maker,
  });

function Rows({
  title,
  rows,
  more,
}: {
  title: string;
  rows: readonly { row: ImportBottleRow; strong?: string }[];
  more: number;
}) {
  return (
    <section aria-label={title}>
      <h3 className="t-head tabular pt-2 text-ink">{title}</h3>
      <ul>
        {rows.map(({ row, strong }) => (
          <li key={row.rowIndex} className="border-hair border-b last:border-0">
            <RowLine
              itemType={row.itemType ?? null}
              name={nameOf(row)}
              facts={factsOf(row)}
              {...(strong === undefined ? {} : { strong: [strong] })}
            />
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className="t-cap tabular py-3 text-ink-2">
          and {formatCount(more)} more
        </p>
      )}
    </section>
  );
}

/**
 * Finish-many `import-adding`, `import-part` and `import-done`: an import the
 * server runs. It is the same whether it was started here or found on coming
 * back; the rows under it are only known where they were sent from.
 */
export function RunView({
  live,
  batch,
  run,
  returned,
  chip,
  onDone,
  another,
  onOpen,
}: {
  live: Batch;
  batch: BottleBatch;
  /** Null for one found on the server alone. */
  run: Run | null;
  returned: boolean;
  chip: ReactNode;
  /** Done: on to the cellar it went to. */
  onDone: () => void;
  /** Away from an import that has ended, to another file. */
  another: { label: string; onPress: () => void };
  /** A line that opens a page, which this dialog has to leave for. */
  onOpen: (href: string) => void;
}) {
  const state = batchState(batch);
  const undoing = state === "undoing";
  const pending = useEntries(
    run !== null && !undoing && batch.drinksDone < batch.drinksTotal
      ? batch.id
      : null,
    "PENDING",
    batch.drinksDone,
  );
  const failed = useEntries(
    run !== null &&
      !isBatchMoving(batch.status) &&
      !undoGaveUp(batch) &&
      batch.bottlesFailed > 0
      ? batch.id
      : null,
    "FAILED",
    batch.bottlesFailed,
  );
  const sent = new Map(run?.rows.map((row) => [row.rowIndex, row] as const));
  const rowsOf = (entries: readonly Entry[], why: boolean) =>
    entries.flatMap(({ rowIndex, code }) => {
      const row = sent.get(rowIndex);
      return row === undefined
        ? []
        : [{ row, ...(why ? { strong: failedWords(code) } : {}) }];
    });
  const done = (
    <Button className="flex-1" onClick={onDone}>
      Done
    </Button>
  );
  const over = state === "done";
  return (
    <div
      className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-6 pt-2 pb-6 max-md:px-4"
      onClickCapture={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        const href = (event.target as Element)
          .closest("a[href]")
          ?.getAttribute("href");
        if (href == null) return;
        event.preventDefault();
        event.stopPropagation();
        onOpen(href);
      }}
    >
      {chip}
      {batch.bottlesTotal > 0 ? (
        <BatchPanel
          batch={batch}
          surface={false}
          returned={returned}
          busy={live.busy}
          problem={live.problem}
          onStop={() => void live.stop()}
          onUndo={() => void live.undo()}
          onResume={() => void live.resume()}
          cellarHref={(id) => `/cellars/${encodeURIComponent(id)}/items`}
          action={done}
        />
      ) : (
        <DraftsPanel live={live} batch={batch} done={done} />
      )}
      {over && batch.draftsMade > 0 && (
        <Link
          href="/to-finish"
          underline="none"
          className="flex min-h-15 items-center gap-3 rounded-md py-2 active:bg-raised"
        >
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-sm bg-raised"
          >
            <ListView className="size-6 text-glyph" />
          </span>
          <span className="flex min-w-0 grow flex-col">
            <span className="t-body tabular text-ink">
              {formatCount(batch.draftsMade)} to finish
            </span>
            <span className="t-cap text-ink-2">Not ready</span>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
        </Link>
      )}
      {over && run !== null && run.leftOut.length > 0 && (
        <LeftOut cellarId={run.cellarId} rows={run.leftOut} />
      )}
      {!isBatchMoving(batch.status) &&
        run !== null &&
        run.tooLong.length > 0 && (
          <p className="t-cap tabular text-ink">
            {run.tooLong.length === 1
              ? `The name in ${rowsWords(run.tooLong)} is over ${IMPORT_NAME_MAX} characters, so it was left out.`
              : `The names in ${rowsWords(run.tooLong)} are over ${IMPORT_NAME_MAX} characters, so they were left out.`}
          </p>
        )}
      {failed !== null && failed.entries.length > 0 && (
        <Rows
          title={`${formatCount(failed.total)} didn’t go in`}
          rows={rowsOf(failed.entries, true)}
          more={failed.total - failed.entries.length}
        />
      )}
      {pending !== null && pending.entries.length > 0 && (
        <Rows
          title={`${formatCount(pending.total)} ${pending.total === 1 ? "drink" : "drinks"} left`}
          rows={rowsOf(pending.entries, false)}
          more={pending.total - pending.entries.length}
        />
      )}
      {!isBatchMoving(batch.status) && (
        <Button
          variant="outline"
          className="self-center"
          onClick={another.onPress}
        >
          {another.label}
        </Button>
      )}
    </div>
  );
}

/** An import none of whose rows was ready: no bottle goes in. */
function DraftsPanel({
  live,
  batch,
  done,
}: {
  live: Batch;
  batch: BottleBatch;
  done: ReactNode;
}) {
  const { at } = useViewerNow();
  const state = batchState(batch);
  const moving = isBatchMoving(batch.status);
  const count = formatCount(batch.drinksTotal);
  // `canResumeBatch` counts bottles, and a draft holds none.
  const resume =
    canResumeBatch(batch) ||
    ((state === "stopped" || state === "failed") &&
      batch.stuck !== true &&
      batch.drinksDone < batch.drinksTotal);
  const undo =
    !moving &&
    batch.draftsMade > 0 &&
    batch.undoableUntil !== null &&
    !undoGaveUp(batch) &&
    new Date(batch.undoableUntil) > at;
  return (
    <section aria-label="Last batch" className="flex flex-col gap-3">
      <div role="status" aria-live={moving ? "off" : "polite"}>
        <h2 className="t-screen tabular text-ink">
          {state === "undoing"
            ? "Taking them back out"
            : moving
              ? `Sending ${count} to To finish`
              : undoGaveUp(batch)
                ? "The undo stopped part way"
                : `${formatCount(batch.draftsMade)} in To finish`}
        </h2>
        {moving && (
          <p className="t-cap text-ink-2">You can leave. It keeps going.</p>
        )}
        {live.problem !== null && (
          <p className="t-cap text-danger">{live.problem}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {state === "running" && (
          <Button
            variant="outline"
            className="flex-1"
            disabled={live.busy !== null}
            onClick={() => void live.stop()}
          >
            Stop
          </Button>
        )}
        {undo && (
          <Button
            variant="outline"
            className="flex-1"
            disabled={live.busy !== null}
            onClick={() => void live.undo()}
          >
            Undo
          </Button>
        )}
        {resume && (
          <Button
            className="flex-1"
            disabled={live.busy !== null}
            onClick={() => void live.resume()}
          >
            {canResumeBatch(batch)
              ? resumeWords(batch)
              : undoGaveUp(batch)
                ? "Undo the rest"
                : state === "stopped"
                  ? "Send the rest"
                  : "Try again"}
          </Button>
        )}
        {state === "done" && done}
      </div>
    </section>
  );
}

/** "40 left out · You have them already": each can still go in by itself. */
function LeftOut({
  cellarId,
  rows,
}: {
  cellarId: string;
  rows: readonly LeftOutRow[];
}) {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());
  // One id for a row until it is in: a lost answer never adds it twice.
  const [ids, setIds] = useState<ReadonlyMap<number, string>>(new Map());

  const takeOut = async (rowIndex: number, id: string) => {
    const result = await undoBatch(client, id);
    if (!result.ok) {
      notify(problemWords("undo", result.error), {
        tone: "error",
        undo: () => void takeOut(rowIndex, id),
      });
      return;
    }
    setAdded((was) => new Set([...was].filter((each) => each !== rowIndex)));
    refresh();
  };

  const add = async ({ row, toFinish }: LeftOutRow) => {
    if (busy !== null) return;
    const id = ids.get(row.rowIndex) ?? crypto.randomUUID();
    setIds(new Map(ids).set(row.rowIndex, id));
    setBusy(row.rowIndex);
    const result = await importBottles(client, {
      batchId: id,
      cellarId,
      rows: [row],
    });
    setBusy(null);
    if (!result.ok) {
      notify(
        result.error.reason === "BATCH_RUNNING"
          ? problemWords("resume", result.error)
          : refusalWords(result.error, NOT_ADDED),
        { tone: "error" },
      );
      return;
    }
    const forget = () =>
      setIds(
        (was) => new Map([...was].filter(([key]) => key !== row.rowIndex)),
      );
    forget();
    if (batchState(result.data) === "failed") {
      notify(`Couldn’t add ${nameOf(row)}`, { tone: "error" });
      return;
    }
    setAdded((was) => new Set([...was, row.rowIndex]));
    refresh();
    notify(toFinish ? "1 in To finish" : `Added ${nameOf(row)}`, {
      undo: () => void takeOut(row.rowIndex, id),
    });
  };

  return (
    <section aria-label="Left out">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center gap-3 rounded-md py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden
          className="flex size-14 shrink-0 items-center justify-center rounded-sm bg-raised"
        >
          <Document className="size-6 text-glyph" />
        </span>
        <span className="flex min-w-0 grow flex-col">
          <span className="t-body tabular text-ink">
            {formatCount(rows.length)} left out
          </span>
          <span className="t-cap text-ink-2">
            {rows.length === 1
              ? "You have it already"
              : "You have them already"}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={
            open
              ? "size-5 shrink-0 rotate-180 text-ink-2"
              : "size-5 shrink-0 text-ink-2"
          }
        />
      </button>
      {open && (
        <ul>
          {rows.map((left) => {
            const { row, why } = left;
            return (
              <li key={row.rowIndex} className="border-hair border-t">
                <RowLine
                  itemType={left.itemType}
                  name={nameOf(row)}
                  strong={[why]}
                  facts={factsOf(row)}
                  side={
                    added.has(row.rowIndex) ? (
                      "Added"
                    ) : (
                      <Button
                        variant="outline"
                        aria-label={`Add ${nameOf(row)}`}
                        disabled={busy !== null}
                        aria-busy={busy === row.rowIndex || undefined}
                        onClick={() => void add(left)}
                      >
                        Add
                      </Button>
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
