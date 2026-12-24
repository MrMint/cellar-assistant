"use client";

import { useRef, useState } from "react";
import { useClient } from "urql";
import { notify } from "@/components/app/notify";
import { BatchLine } from "@/components/batch/BatchLine";
import { BatchPanel } from "@/components/batch/BatchPanel";
import { batchState, isBatchMoving } from "@/components/batch/batch-words";
import { useBatch } from "@/components/batch/useBatch";
import { useLastBatch } from "@/components/batch/useLastBatch";
import { Button } from "@/components/ui/button";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { useReread } from "@/hooks/useReread";
import {
  type BottleBatch,
  BottleBatchQuery,
  importBottles,
  LastBatchQuery,
  toBatch,
} from "@/lib/api/batch";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { defaultAddCellar } from "../AddDialog";
import { landedHref } from "../batch/landing";
import { NOT_ADDED, refusalWords } from "./api";
import { ImportFrame } from "./ImportFrame";
import type { ImportScreenProps } from "./ImportScreen";
import { fileKept, keepFile, type LoadedFile, type Run } from "./kept-file";
import { useLeaving } from "./leaving";
import { RunView } from "./RunView";
import { ChooseSheet, FileChip, SheetImport } from "./SheetImport";
import { type Sending, type SortedRow, toSend } from "./sort";

/** As `useLastBatch` asks for it. */
const LAST_IMPORT = { cellarId: null, actions: ["IMPORT" as const] };

/** R-390: said until the other one is over. */
const NOT_STARTED = "Another import is running. Yours hasn’t started.";

/** To finish's Add all, the other one the server takes one at a time. */
const LAST_ADD_ALL = { cellarId: null, actions: ["CONFIRM_DRAFTS" as const] };
/** R-436: said until that one is over. */
const NOT_STARTED_ADD_ALL = "To finish is still adding. Yours hasn’t started.";
/** Whatever it was is over by now, or can't be read. */
const NOT_STARTED_UNKNOWN = "Another one was still going. Try again.";

/**
 * Finish-many's import: a file's rows are sorted, one press sends them, and
 * the server puts them in by itself from there (`importBottles`). What is on
 * screen is kept for the tab, so a page closed at any point opens where it
 * was; one whose tab is gone still finds a running import on the server.
 */
export function FileImport({
  cellars,
  carriedCellarId,
  onLeave,
  onEnd,
  from,
}: Omit<ImportScreenProps, "mode" | "carriedName">) {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const { left, back, land } = useLeaving({ onLeave, onEnd, from });
  const [cellarId, setCellarId] = useState<string | null>(() =>
    defaultAddCellar(cellars, carriedCellarId),
  );
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  /** What the server answered the send with: it is followed from there. */
  const [answered, setAnswered] = useState<BottleBatch | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  /** This visit's send got no answer. */
  const [lost, setLost] = useState(false);
  /** It was running before this visit: the panel says when it began. */
  const [returned, setReturned] = useState(false);
  /** A running import found on the server, looked at until it is put away. */
  const [watching, setWatching] = useState<string | null>(null);
  const [passed, setPassed] = useState<string | null>(null);

  const form = useRef<HTMLFormElement | null>(null);
  const { forget } = useKeptDraft(
    "import-file",
    file === null ? null : keepFile({ file, cellarId, run }),
    (stored) => {
      const kept = fileKept(stored);
      setFile(kept?.file ?? null);
      setRun(kept?.run ?? null);
      setAnswered(null);
      setReturned(kept?.run != null);
      if (kept === null) return false;
      // An import that was sent goes where it was sent.
      const to =
        kept.run?.cellarId ?? (carriedCellarId ? cellarId : kept.cellarId);
      if (to !== null && cellars.some((each) => each.id === to))
        setCellarId(to);
      return true;
    },
    form,
  );

  const rereadLast = useReread(LastBatchQuery, LAST_IMPORT);
  /** To finish's Add all, once it has kept this import from starting. */
  const [addAll, setAddAll] = useState<BottleBatch | null>(null);
  const ahead = useBatch(addAll?.id ?? null, { start: addAll });
  if (
    addAll !== null &&
    (ahead.batch === null ? !ahead.loading : !isBatchMoving(ahead.batch.status))
  ) {
    setAddAll(null);
    if (failed === NOT_STARTED_ADD_ALL) setFailed(null);
  }
  /** An import this visit didn't send, or sent and put away. */
  const found = useLastBatch({ actions: ["IMPORT"] });
  // Not while it is being sent: asked for too soon, it isn't there yet.
  const own = useBatch(run === null || sending ? null : run.id, {
    start: answered,
  });
  const live = run === null ? found : own;
  const batch =
    live.batch === null ||
    live.batch.status === "COLLECTING" ||
    (run === null && live.batch.id === passed)
      ? null
      : live.batch;
  const state = batch === null ? null : batchState(batch);
  // A file open here keeps the screen: the one that runs stands above it.
  const beside = run === null && file !== null;
  if (
    run === null &&
    !beside &&
    batch !== null &&
    isBatchMoving(batch.status) &&
    watching !== batch.id
  ) {
    setWatching(batch.id);
    setReturned(true);
  }
  const going =
    batch !== null &&
    state !== "undone" &&
    (run !== null || (!beside && watching === batch.id));
  const otherRuns = beside && batch !== null && isBatchMoving(batch.status);
  const [otherRan, setOtherRan] = useState(false);
  if (otherRuns !== otherRan) {
    setOtherRan(otherRuns);
    // It is over, so this one can start.
    if (!otherRuns && failed === NOT_STARTED) setFailed(null);
  }
  /** Sent, and nobody knows yet whether it began. */
  const unsent = run !== null && !going && state !== "undone" && !sending;

  const startOver = () => {
    if (batch !== null) setPassed(batch.id);
    setRun(null);
    setAnswered(null);
    setWatching(null);
    setReturned(false);
    setFailed(null);
    setLost(false);
  };
  const forgetFile = () => {
    startOver();
    // The next one goes where the page was opened from (R-435).
    if (cellars.some((each) => each.id === carriedCellarId))
      setCellarId(defaultAddCellar(cellars, carriedCellarId));
    setFile(null);
    forget();
  };

  /** What the server is still at, so this one has to wait for it. */
  const whatRuns = async (): Promise<string> => {
    // One still being sent has not begun, so it holds nothing up.
    const runs = ({ status }: BottleBatch) =>
      isBatchMoving(status) && status !== "COLLECTING";
    const last = (await rereadLast())?.me?.lastBatch;
    if (last != null && runs(toBatch(last))) return NOT_STARTED;
    const { data } = await client.query(LastBatchQuery, LAST_ADD_ALL, {
      requestPolicy: "network-only",
    });
    const adding = data?.me?.lastBatch;
    if (adding == null) return NOT_STARTED_UNKNOWN;
    const batch = toBatch(adding);
    if (!runs(batch)) return NOT_STARTED_UNKNOWN;
    setAddAll(batch);
    return NOT_STARTED_ADD_ALL;
  };

  const send = async (next: Run) => {
    if (sending) return;
    setSending(true);
    setFailed(null);
    setLost(false);
    setRun(next);
    setReturned(false);
    const result = await importBottles(client, {
      batchId: next.id,
      cellarId: next.cellarId,
      rows: next.rows,
    });
    const words = result.ok
      ? null
      : result.error.reason === "BATCH_RUNNING"
        ? await whatRuns()
        : refusalWords(result.error, NOT_ADDED);
    setSending(false);
    if (result.ok) {
      setAnswered(result.data);
      setRun({ ...next, started: true });
      if (!isBatchMoving(result.data.status)) refresh();
      return;
    }
    const { error } = result;
    if (left.current)
      notify("The import didn’t go through", {
        tone: "error",
        description: "Open Import a spreadsheet to try again.",
      });
    // No answer: it may have begun, so the same rows wait under the same id.
    if (error.code === "TRANSPORT") {
      setLost(true);
      return;
    }
    setRun(null);
    setFailed(words);
  };

  const add = (
    { rows, leftOut }: Sending,
    more: { tooLong: number[]; why: (row: SortedRow) => string },
  ) => {
    if (cellarId === null) return;
    void send({
      id: crypto.randomUUID(),
      cellarId,
      rows,
      leftOut: leftOut.map((row) => ({
        row: toSend(row),
        itemType: row.itemType,
        why: more.why(row),
        toFinish: row.need !== null,
      })),
      tooLong: more.tooLong,
      started: false,
    });
  };

  const [looking, setLooking] = useState(false);
  /** Back to the rows, once it is sure that none of them went in. */
  const reopenRows = async () => {
    if (run === null || looking) return;
    setLooking(true);
    const { data, error } = await client.query(
      BottleBatchQuery,
      { id: run.id },
      { requestPolicy: "network-only" },
    );
    setLooking(false);
    if (error !== undefined || data === undefined) {
      setFailed("Couldn’t check whether it started. Try again.");
      return;
    }
    const found = data.bottleBatch;
    if (found === null || found.status === "COLLECTING") startOver();
    else setAnswered(toBatch(found));
  };

  const close = (toAdd: boolean) => {
    if (left.current) return;
    left.current = true;
    // Seen to its end: the next visit starts with no file.
    if (going && state === "done") forget();
    onEnd?.();
    back(toAdd, cellarId ?? undefined);
  };
  const open = (href: string) => {
    if (going && state === "done") forget();
    land(href, href);
  };

  const nameOfCellar = (id: string | undefined) =>
    cellars.find((each) => each.id === id)?.name ??
    batch?.cellars.find(({ cellar }) => cellar?.id === id)?.cellar?.name;
  const into = nameOfCellar(run?.cellarId ?? batch?.cellars[0]?.cellar?.id);
  const undone =
    state !== "undone" || batch === null ? null : (
      <BatchLine batch={batch} onDismiss={startOver} />
    );

  /** Another import, by where it goes: the server keeps no file's name. */
  const running =
    batch === null ? null : (
      <section aria-label="The import that is running">
        <h3 className="t-head pb-2 text-ink">
          {into === undefined
            ? "Another import is running"
            : `An import to ${into} is running`}
        </h3>
        <BatchLine
          batch={batch}
          busy={live.busy}
          onStop={() => void live.stop()}
        />
      </section>
    );

  const adding =
    addAll === null || ahead.batch === null ? null : (
      <section aria-label="What To finish is adding">
        <h3 className="t-head pb-2 text-ink">To finish is adding drinks</h3>
        <BatchLine
          batch={ahead.batch}
          busy={ahead.busy}
          onStop={() => void ahead.stop()}
        />
      </section>
    );

  const opener = nameOfCellar(carriedCellarId);
  const backLabel =
    from === "type"
      ? "Back to Type it"
      : from === "cellar"
        ? `Back to ${opener ?? "the cellar"}`
        : "Back to Add";

  return (
    <ImportFrame
      title="Import a spreadsheet"
      wide
      backLabel={backLabel}
      onClose={close}
    >
      {going && batch !== null ? (
        <RunView
          key={batch.id}
          live={live}
          batch={batch}
          run={run}
          returned={returned}
          chip={
            run !== null && file !== null ? (
              // In a column: it is as tall as it needs.
              <div className="flex shrink-0">
                <FileChip
                  file={file}
                  {...(into === undefined ? {} : { into: `To ${into}` })}
                />
              </div>
            ) : null
          }
          onDone={() => {
            const to = run?.cellarId ?? batch.cellars[0]?.cellar?.id;
            open(to === undefined ? "/" : landedHref(to, []));
          }}
          another={{ label: "Import another file", onPress: forgetFile }}
          onOpen={open}
        />
      ) : unsent && run !== null ? (
        <div className="flex flex-col gap-4 px-6 pt-2 pb-6 max-md:px-4">
          {file !== null && (
            <div className="flex">
              <FileChip file={file} />
            </div>
          )}
          {own.loading && !lost ? (
            <p role="status" className="t-body text-ink-2">
              Checking how far it is…
            </p>
          ) : (
            <Unsent
              // It began, and the server keeps an import for a week.
              old={run.started}
              words={failed}
              looking={looking}
              onRows={() => void reopenRows()}
              onAgain={() => void send(run)}
              onAnother={forgetFile}
            />
          )}
        </div>
      ) : file === null ? (
        <>
          {batch !== null && (
            <div className="px-6 pt-2 max-md:px-4">
              {state === "stopped" || state === "failed" ? (
                <BatchPanel
                  batch={batch}
                  returned
                  surface={false}
                  busy={live.busy}
                  problem={live.problem}
                  onUndo={() => void live.undo()}
                  onResume={() => void live.resume()}
                />
              ) : (
                <BatchLine
                  batch={batch}
                  busy={live.busy}
                  onUndo={() => void live.undo()}
                />
              )}
            </div>
          )}
          <ChooseSheet
            cellars={cellars}
            cellarId={cellarId}
            onCellarChange={setCellarId}
            onFile={setFile}
          />
        </>
      ) : (
        <SheetImport
          cellars={cellars}
          cellarId={cellarId}
          onCellarChange={(next) => {
            setFailed(null);
            setCellarId(next);
          }}
          file={file}
          onFile={(next) => {
            setFailed(null);
            setFile(next);
          }}
          busy={sending}
          failed={failed}
          onAdd={add}
          before={otherRuns ? running : (adding ?? undone)}
        />
      )}
    </ImportFrame>
  );
}

/** An import nobody can show: it never began, or it is long over. */
function Unsent({
  old,
  words,
  looking,
  onRows,
  onAgain,
  onAnother,
}: {
  old: boolean;
  words: string | null;
  looking: boolean;
  onRows: () => void;
  onAgain: () => void;
  onAnother: () => void;
}) {
  // Sent again, the server would take an old one for a new one.
  if (old)
    return (
      <section className="flex flex-col gap-3">
        <div role="status">
          <h2 className="t-screen text-ink">This import is over</h2>
          <p className="t-cap text-ink-2">
            It is over a week old, so what it added isn’t kept here.
          </p>
        </div>
        <Button variant="outline" onClick={onAnother}>
          Import another file
        </Button>
      </section>
    );
  return (
    <section className="flex flex-col gap-3">
      <div role="alert">
        <h2 className="t-screen text-ink">The import didn’t go through</h2>
        <p className="t-cap text-ink-2">
          {words ?? "Try again. Nothing goes in twice."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="flex-1"
          aria-busy={looking || undefined}
          disabled={looking}
          onClick={onRows}
        >
          Back to the rows
        </Button>
        <Button className="flex-1" disabled={looking} onClick={onAgain}>
          Try again
        </Button>
      </div>
    </section>
  );
}
