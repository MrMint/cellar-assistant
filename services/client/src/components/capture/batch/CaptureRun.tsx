"use client";

import { type ClipboardEvent, useEffect, useRef, useState } from "react";
import { useClient, useQuery } from "urql";
import { DropZone } from "@/components/app/DropZone";
import { ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import {
  AlreadyAddedError,
  DraftClosedError,
  whyRefused,
} from "@/components/common/OnboardingWizard/draft-bottles";
import { TO_FINISH_HREF } from "@/components/common/OnboardingWizard/draft-save";
import {
  SomeStayed,
  UndoUnfinished,
} from "@/components/common/OnboardingWizard/undo-file";
import { useAlreadyAdded } from "@/components/common/OnboardingWizard/use-already-added";
import { useDraftWrite } from "@/components/common/OnboardingWizard/useDraftWrite";
import { ConfirmNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { addNew } from "../which-one/add-new";
import { WhichOneInline } from "../which-one/WhichOneInline";
import { draftHref } from "./capture-deps";
import {
  type CaptureQueue,
  type CaptureRow,
  isToFinish,
  MAX_BATCH,
  runCountLine,
} from "./captures";
import { useFinishedRows } from "./finished-rows";
import { photosOnly } from "./photos-only";
import { CaptureRunToFinishQuery } from "./queries";
import { useCaptureSnapshot, useFinishRun } from "./useCaptures";

/** Photos a drop or a paste may hold. */
export const PHOTO_ACCEPT = ["image/*"] as const;

const kindLabel = (row: CaptureRow): string | undefined =>
  row.itemType === undefined ? undefined : itemTypeLabel(row.itemType);

const joined = (...parts: (string | undefined)[]): string | undefined => {
  const text = parts.filter((part) => part !== undefined && part !== "");
  return text.length === 0 ? undefined : text.join(" · ");
};

export type RowLines = {
  /** The first line: the name read, else what the row is doing. */
  title: string;
  /** Kind · maker, when known. */
  meta?: string;
  /** The status word (the strip's vocabulary), when the row has one. */
  status?: string;
};

/**
 * A row's three lines as Add-desktop `add-run` draws them: name, kind ·
 * maker, then the status word (`which-one/strip.ts`'s vocabulary). A photo
 * still reading, or failed, has no name: its title says what happened.
 */
export const rowLines = (row: CaptureRow): RowLines => {
  const name = row.name ?? row.maker;
  const meta = joined(
    kindLabel(row),
    row.name === undefined ? undefined : row.maker,
  );
  const withMeta = (lines: RowLines): RowLines =>
    meta === undefined ? lines : { ...lines, meta };
  switch (row.status) {
    case "which":
      return withMeta({ title: name ?? row.fileName, status: "Which one?" });
    case "what":
      return withMeta({ title: name ?? row.fileName, status: "What is it?" });
    case "new":
      return withMeta({ title: name ?? row.fileName, status: "New" });
    case "failed":
      return { title: row.reason ?? "Too blurry to read", status: "Failed" };
    case "reading":
      return { title: "Reading the label" };
    case "waiting":
      return row.reason === undefined
        ? { title: "Waiting to send" }
        : { title: "Waiting to send", meta: row.reason };
    case "added":
      return withMeta({ title: name ?? row.fileName, status: "Added" });
    case "undone":
      return withMeta({
        title: name ?? row.fileName,
        status: row.draftDone === true ? "Undone, back in To finish" : "Undone",
      });
    case "over":
      return withMeta({
        title: name ?? row.fileName,
        status: row.reason ?? "Finished",
      });
  }
};

/** The row's accessible name: "Tequila Corralejo, Which one?". */
export const rowLabel = (row: CaptureRow): string => {
  const { title, meta, status } = rowLines(row);
  return [title, status ?? meta].filter(Boolean).join(", ");
};

/** Asks first, then reading, then added: the strip and To finish agree. */
const RANK: Record<CaptureRow["status"], number> = {
  which: 0,
  what: 0,
  new: 0,
  failed: 0,
  reading: 1,
  waiting: 1,
  added: 2,
  undone: 2,
  over: 2,
};

export const runOrder = (rows: readonly CaptureRow[]): CaptureRow[] =>
  rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) => RANK[a.row.status] - RANK[b.row.status] || a.index - b.index,
    )
    .map(({ row }) => row);

const rowName = (row: CaptureRow): string =>
  row.name ?? row.maker ?? row.fileName;

function Thumb({ row }: { row: CaptureRow }) {
  return (
    <span
      aria-hidden
      className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-raised text-ink-2"
    >
      {row.photo !== undefined ? (
        // biome-ignore lint/performance/noImgElement: a local object URL.
        <img src={row.photo} alt="" className="size-full object-cover" />
      ) : row.itemType !== undefined ? (
        <TypeGlyph type={row.itemType} className="size-5" />
      ) : null}
    </span>
  );
}

export type CaptureRunProps = {
  queue: CaptureQueue;
  /** The run's cellar, for "Added to Home Cellar". */
  cellarName: string;
  /** After Done has landed: the host closes its dialog. */
  onDone?: () => void;
  /** CAPTURE-25: offered beside a stopped run, to type the bottle instead. */
  onType?: () => void;
  className?: string;
};

/**
 * Add-desktop `add-run` and `bulk-drop`: the run inside the Add dialog. The
 * zone shrinks to a strip ("Drop more, or paste"), then the count, then a
 * row per photo, each Which one? / What is it? / New / Failed / Reading /
 * Added with its one verb. Footer: "3 earlier to finish ›" and Done, which
 * lands on the shelf (`landed`, `kept`). `add-which` opens inline from a
 * Which one? row's Finish.
 */
export function CaptureRun({
  queue,
  cellarName,
  onDone,
  onType,
  className,
}: CaptureRunProps) {
  const snapshot = useCaptureSnapshot(queue);
  const rows = snapshot?.rows ?? [];
  const navigate = useNavigate();
  const finish = useFinishRun();
  const confirmOnboarding = useDraftWrite(ConfirmNeedsDetailsDraftMutation);
  const refresh = useBackgroundRefresh();
  const finished = useFinishedRows(queue);
  const [asking, setAsking] = useState<string | null>(null);
  const replacing = useRef<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // What already waited in To finish before this run ("3 earlier").
  const client = useClient();
  const alreadyAdded = useAlreadyAdded();
  const [{ data }] = useQuery({
    query: CaptureRunToFinishQuery,
    variables: { cellarId: queue.cellarId },
    requestPolicy: "cache-first",
  });
  const earlier = useRef<number | null>(null);
  if (earlier.current === null && data !== undefined && finished.isLooked) {
    earlier.current = Math.max(
      0,
      data.toFinishCount - rows.filter(isToFinish).length,
    );
  }

  // The live region says one line per change, not the whole list.
  const count = runCountLine(rows);
  const [announced, setAnnounced] = useState(count);
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(count), 400);
    return () => clearTimeout(timer);
  }, [count]);

  // `add-run`: "3 earlier to finish ›"; `bulk-drop`, nothing earlier: "4 to finish ›".
  const runToFinish = rows.filter(isToFinish).length;
  const footerLink =
    earlier.current !== null && earlier.current > 0
      ? `${earlier.current} earlier to finish`
      : runToFinish > 0
        ? `${runToFinish} to finish`
        : null;

  const askingRow = rows.find(
    (row) => row.id === asking && row.status === "which",
  );

  const onPaste = (event: ClipboardEvent) => {
    if (event.clipboardData.files.length === 0) return;
    event.preventDefault();
    const files = photosOnly(event.clipboardData.files);
    if (files.length === 0) return;
    queue.add(files);
    notify(`${files.length} ${files.length === 1 ? "photo" : "photos"} pasted`);
  };

  // CAPTURE-11: a stopped run's photos are kept in To finish first; what
  // can't be is said, and leaving without it takes a second press.
  const [keeping, setKeeping] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const stopped = snapshot?.stopped != null;
  useEffect(() => {
    if (!stopped) setUnsent(0);
  }, [stopped]);
  const done = async () => {
    if (keeping) return;
    if (stopped && unsent === 0) {
      setKeeping(true);
      const left = await queue.keep();
      setKeeping(false);
      setUnsent(left);
      if (left > 0) return;
    }
    // R-621: what was finished elsewhere isn't kept in To finish.
    await finished.settled();
    finish(queue, onDone === undefined);
    onDone?.();
  };

  const undo = async (row: CaptureRow) => {
    try {
      await queue.undo(row.id);
      refresh();
      feedback("success");
    } catch (error) {
      if (error instanceof SomeStayed) refresh();
      feedback("refuse");
      notify(
        error instanceof Error ? error.message : "That bottle stayed in.",
        {
          tone: "error",
          ...(error instanceof UndoUnfinished
            ? { actionLabel: "Try again", undo: () => void undo(row) }
            : {}),
        },
      );
    }
  };

  const addAsNew = async (row: CaptureRow) => {
    if (
      row.busy === true ||
      row.defaults === undefined ||
      row.itemType === undefined ||
      row.onboardingId === undefined
    ) {
      return;
    }
    queue.settle(row.id, { busy: true });
    try {
      const made = await addNew({
        confirm: (variables) => confirmOnboarding(variables),
        onboardingId: row.onboardingId,
        itemType: row.itemType,
        defaults: row.defaults,
        cellarId: queue.cellarId,
      });
      feedback("success");
      queue.settle(row.id, {
        status: "added",
        busy: false,
        draftDone: true,
        itemId: made.itemId,
        ...(made.cellarItemId === undefined
          ? {}
          : { cellarItemId: made.cellarItemId }),
      });
    } catch (caught) {
      const error = await whyRefused(client, row.onboardingId, caught);
      feedback("refuse");
      queue.settle(row.id, { busy: false });
      if (error instanceof AlreadyAddedError) {
        alreadyAdded.say(error);
        return;
      }
      if (error instanceof DraftClosedError) finished.look();
      notify(error instanceof Error ? error.message : "It wasn't added.", {
        tone: "error",
      });
    }
  };

  const verb = (row: CaptureRow) => {
    const name = rowName(row);
    switch (row.status) {
      case "which":
        return (
          <Button
            variant="outline"
            aria-label={`Finish ${name}`}
            onClick={() => setAsking(row.id)}
          >
            Finish
          </Button>
        );
      case "what":
        return row.onboardingId === undefined ? null : (
          <Button
            variant="outline"
            aria-label={`Finish ${name}`}
            onClick={() =>
              navigate.push(
                draftHref(queue.cellarId, row.onboardingId ?? "", row.itemType),
              )
            }
          >
            Finish
          </Button>
        );
      case "new":
        return (
          <Button
            variant="outline"
            aria-label={`Add new, ${name}`}
            aria-busy={row.busy === true || undefined}
            onClick={() => void addAsNew(row)}
          >
            Add new
          </Button>
        );
      case "failed":
        return (
          <Button
            variant="outline"
            aria-label={`Replace photo, ${rowLines(row).title.toLowerCase()}`}
            onClick={() => {
              replacing.current = row.id;
              picker.current?.click();
            }}
          >
            Replace photo
          </Button>
        );
      case "added":
        return row.cellarItemId === undefined &&
          row.batchId === undefined ? null : (
          <Button
            variant="outline"
            aria-label={`Undo adding ${name}`}
            aria-busy={row.busy === true || undefined}
            onClick={() => void undo(row)}
          >
            Undo
          </Button>
        );
      case "reading":
        return <Spinner aria-hidden className="mr-3 size-4 text-ink-2" />;
      case "undone":
      case "over":
      case "waiting":
        return null;
    }
  };

  if (askingRow?.onboardingId !== undefined) {
    const row = askingRow;
    return (
      <div className={cn("flex min-h-0 flex-col overflow-y-auto", className)}>
        <WhichOneInline
          onboardingId={row.onboardingId ?? ""}
          cellarId={queue.cellarId}
          cellarName={cellarName}
          {...(row.photo === undefined ? {} : { photo: row.photo })}
          read={{
            ...(row.itemType === undefined ? {} : { itemType: row.itemType }),
            ...(row.maker === undefined ? {} : { maker: row.maker }),
            ...(row.name === undefined ? {} : { name: row.name }),
          }}
          onAdded={(filed) => {
            queue.settle(row.id, {
              status: "added",
              itemId: filed.item.id,
              itemType: filed.item.type,
              name: filed.item.name,
              // R-34: the answer finished the draft, so Undo reopens it.
              draftDone: true,
              ...(filed.cellarItemId === undefined
                ? {}
                : { cellarItemId: filed.cellarItemId }),
              ...(filed.batchId === undefined
                ? {}
                : { batchId: filed.batchId }),
            });
            notify(`Added ${filed.item.name}`);
          }}
          // Its bottle is in already; the look says which, for Undo.
          onFinished={() => {
            queue.settle(row.id, { status: "added" });
            finished.look();
          }}
          onNoneOfThese={() => {
            queue.settle(row.id, { status: "what" });
            navigate.push(
              draftHref(queue.cellarId, row.onboardingId ?? "", row.itemType),
            );
          }}
          onBack={() => setAsking(null)}
        />
      </div>
    );
  }

  return (
    <div
      data-slot="capture-run"
      onPaste={onPaste}
      className={cn("flex min-h-0 flex-col gap-3", className)}
    >
      <DropZone
        accept={PHOTO_ACCEPT}
        onFiles={(files) => queue.add(files)}
        label={(n) => `Drop ${n} ${n === 1 ? "photo" : "photos"}`}
        name="Drop more photos, or paste"
        className="min-h-14 flex-row justify-start gap-2 p-3"
      >
        <span className="t-body flex-1 text-left text-ink-2">
          Drop more, or paste
        </span>
        <Button
          variant="outline"
          onClick={() => {
            replacing.current = null;
            picker.current?.click();
          }}
        >
          Choose photos
        </Button>
      </DropZone>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          const id = replacing.current;
          replacing.current = null;
          event.target.value = "";
          const [first] = files;
          if (id !== null) {
            if (first !== undefined && photosOnly([first]).length > 0)
              queue.replace(id, first);
          } else if (files.length > 0) queue.add(photosOnly(files));
        }}
      />
      {snapshot?.stopped != null && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-lg bg-card px-4 py-3"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-body text-ink">{snapshot.stopped.title}</span>
            <span className="t-cap text-ink-2">
              {unsent > 0
                ? `${unsent} ${unsent === 1 ? "photo isn't" : "photos aren't"} sent yet. Press Done again to leave without ${unsent === 1 ? "it" : "them"}.`
                : snapshot.stopped.detail}
            </span>
          </span>
          <span className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={() => queue.resume()}>
              Try again
            </Button>
            {onType !== undefined && (
              <Button variant="outline" onClick={onType}>
                Type it
              </Button>
            )}
          </span>
        </div>
      )}
      <p className="t-cap tabular text-ink-2">{count}</p>
      <p aria-live="polite" className="sr-only">
        {announced}
      </p>
      {(snapshot?.leftOut ?? 0) > 0 && (
        <p className="t-cap text-ink-2">
          {`${MAX_BATCH} photos at a time: ${snapshot?.leftOut} left out. Drop them once these are read.`}
        </p>
      )}
      <ul
        aria-label="Photos"
        className="flex min-h-32 flex-1 flex-col overflow-y-auto rounded-lg bg-card"
      >
        {runOrder(rows).map((row, index) => {
          const lines = rowLines(row);
          return (
            <li
              key={row.id}
              aria-label={rowLabel(row)}
              className={cn(
                "flex min-h-16 items-center gap-3 py-2 pr-2 pl-2",
                index > 0 && "border-rule border-t",
              )}
            >
              <Thumb row={row} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="t-body truncate text-ink">{lines.title}</span>
                {lines.meta !== undefined && (
                  <span className="t-cap truncate text-ink-2">
                    {lines.meta}
                  </span>
                )}
                {lines.status !== undefined && (
                  <span
                    className={cn(
                      "t-cap truncate",
                      row.status === "failed"
                        ? "text-danger"
                        : isToFinish(row)
                          ? "font-semibold text-ink"
                          : "text-ink-2",
                    )}
                  >
                    {lines.status}
                  </span>
                )}
              </span>
              {verb(row)}
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between gap-3">
        {footerLink !== null ? (
          <Link
            href={TO_FINISH_HREF}
            className="t-body inline-flex min-h-11 items-center gap-1 text-ink"
          >
            {footerLink}
            <ChevronRight
              aria-hidden
              className="size-4"
              strokeWidth={ICON_STROKE}
            />
          </Link>
        ) : (
          <span />
        )}
        <Button aria-busy={keeping || undefined} onClick={() => void done()}>
          {keeping ? "Keeping your photos…" : "Done"}
        </Button>
      </div>
    </div>
  );
}
