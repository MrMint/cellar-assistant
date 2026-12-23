/**
 * What a batch of bottles says about itself (Finish-many, Select-phone): one
 * vocabulary for To finish, the import, Select and every list a batch
 * touched. Plain functions over the server's counts, no React.
 */
import { formatCount } from "@/components/cellar/list/model";
import { type ApiFailure, SIGNED_OUT_MESSAGE } from "@/lib/api/result";

export type BatchAction =
  | "ADD"
  | "MOVE"
  | "FINISH"
  | "PUT_BACK"
  | "CONFIRM_DRAFTS"
  | "IMPORT"
  | "SET_DRAFTS"
  | "CHECK_IN_NEW";

export type BatchStatus =
  | "COLLECTING"
  | "RUNNING"
  | "STOPPED"
  | "COMPLETED"
  | "FAILED"
  | "UNDOING"
  | "UNDONE";

/** The part of `BottleBatch` these words read. */
export type BatchView = {
  readonly id: string;
  readonly action: BatchAction;
  readonly status: BatchStatus;
  readonly createdAt: string;
  readonly undoableUntil: string | null;
  readonly bottlesTotal: number;
  readonly bottlesDone: number;
  readonly bottlesFailed: number;
  /** Nothing to do for these: already there. */
  readonly bottlesSkipped: number;
  readonly bottlesUndone: number;
  readonly bottlesStayed: number;
  readonly locationsCleared: number;
  /** Where the bottles went; `cellar` is null once it is deleted. */
  readonly cellars: readonly {
    readonly cellar: { readonly id: string; readonly name: string } | null;
    readonly bottles: number;
  }[];
};

/**
 * `failed`: it ended and some didn't go. A stopped one may have failures too;
 * it goes on first (LB3).
 */
export type BatchState =
  "running" | "stopped" | "failed" | "done" | "undoing" | "undone";

export const batchState = (
  batch: Pick<BatchView, "status" | "bottlesFailed">,
): BatchState => {
  switch (batch.status) {
    case "COLLECTING":
    case "RUNNING":
      return "running";
    case "STOPPED":
      return "stopped";
    case "UNDOING":
      return "undoing";
    case "UNDONE":
      return "undone";
    case "FAILED":
      return "failed";
    case "COMPLETED":
      return batch.bottlesFailed > 0 ? "failed" : "done";
  }
};

/** Still changing on the server: the progress is asked for again. */
export const isBatchMoving = (status: BatchStatus): boolean =>
  status === "COLLECTING" || status === "RUNNING" || status === "UNDOING";

type Verb = {
  readonly doing: string;
  readonly done: string;
  readonly rest: string;
  readonly didnt: string;
  readonly undoing: string;
};
const PUT_IN: Verb = {
  doing: "Adding",
  done: "added",
  rest: "Add",
  didnt: "didn’t go in",
  undoing: "Taking out",
};
/** Null: these have words of their own, on the screens that make them. */
const VERBS: Record<BatchAction, Verb | null> = {
  ADD: PUT_IN,
  CONFIRM_DRAFTS: PUT_IN,
  IMPORT: PUT_IN,
  MOVE: {
    doing: "Moving",
    done: "moved",
    rest: "Move",
    didnt: "didn’t move",
    undoing: "Putting back",
  },
  FINISH: {
    doing: "Finishing",
    done: "finished",
    rest: "Finish",
    didnt: "didn’t finish",
    undoing: "Putting back",
  },
  PUT_BACK: {
    doing: "Putting back",
    done: "put back",
    rest: "Put back",
    didnt: "didn’t go back",
    undoing: "Undoing",
  },
  SET_DRAFTS: null,
  CHECK_IN_NEW: null,
};

const verbOf = (batch: BatchView): Verb => VERBS[batch.action] ?? PUT_IN;

/** Whether a line or panel can speak for it. */
export const hasBatchWords = (batch: BatchView): boolean =>
  VERBS[batch.action] !== null;

const bottles = (n: number): string =>
  `${formatCount(n)} ${n === 1 ? "bottle" : "bottles"}`;

const ofTotal = (n: number, total: number): string =>
  `${formatCount(n)} of ${formatCount(total)}`;

/** How far it is: what was there already is never counted as to do. */
export const batchProgress = (
  batch: BatchView,
): { done: number; total: number; percent: number } => {
  const undoing = batchState(batch) === "undoing";
  const back = batch.bottlesUndone + batch.bottlesStayed;
  const done = undoing ? back : batch.bottlesDone;
  const total = undoing
    ? // Each bottle taken back leaves the done ones.
      batch.bottlesDone + back
    : batch.bottlesTotal - batch.bottlesSkipped;
  return {
    done,
    total,
    percent: total <= 0 ? 0 : Math.min(100, Math.round((done / total) * 100)),
  };
};

/** "26 of 57", or "Moving 26 of 57". */
export const progressWords = (batch: BatchView, short = false): string => {
  const { done, total } = batchProgress(batch);
  if (short) return ofTotal(done, total);
  const verb = verbOf(batch);
  return `${batchState(batch) === "undoing" ? verb.undoing : verb.doing} ${ofTotal(done, total)}`;
};

/** How many a press of the go-on button takes: the rest, or the failed. */
export const batchLeft = (batch: BatchView): number => {
  const { done, total } = batchProgress(batch);
  return batchState(batch) === "stopped"
    ? total - done - batch.bottlesFailed
    : total - done;
};

/** LB3: "Add the other 154" after a Stop, "Try again" after a failure. */
export const resumeWords = (batch: BatchView): string => {
  // Stopped with only failures left: there is no rest to add.
  if (batchState(batch) === "stopped" && batchLeft(batch) > 0) {
    return `${verbOf(batch).rest} the other ${formatCount(batchLeft(batch))}`;
  }
  return "Try again";
};

/** Whether that press also takes the failed ones (`resumeBatch`). */
export const resumeRetries = (batch: BatchView): boolean =>
  resumeWords(batch) === "Try again";

/** "55 didn’t go in"; null when none failed. */
export const failedWords = (batch: BatchView): string | null => {
  const state = batchState(batch);
  const failed =
    state === "failed"
      ? batchLeft(batch)
      : state === "stopped"
        ? batch.bottlesFailed
        : 0;
  return failed > 0 ? `${formatCount(failed)} ${verbOf(batch).didnt}` : null;
};

/** Where a move went, when it went to one cellar that is still there. */
const movedTo = (batch: BatchView): string | null =>
  batch.action === "MOVE" && batch.cellars.length === 1
    ? (batch.cellars[0]?.cellar?.name ?? null)
    : null;

/** The result: "402 bottles added", "Moved 57 to Lake House Fridge". */
const resultWords = (batch: BatchView): string => {
  const n = batch.bottlesDone;
  switch (batch.action) {
    case "MOVE": {
      const to = movedTo(batch);
      return `Moved ${formatCount(n)}${to === null ? "" : ` to ${to}`}`;
    }
    case "FINISH":
      return `Finished ${formatCount(n)}`;
    case "PUT_BACK":
      return `Put back ${formatCount(n)}`;
    default:
      return `${bottles(n)} added`;
  }
};

/** The panel's title in each state. */
export const panelTitle = (batch: BatchView): string => {
  const state = batchState(batch);
  if (state === "running" || state === "undoing") return progressWords(batch);
  if (state === "undone") return undoneWords(batch);
  if (state === "done") return resultWords(batch);
  const { done, total } = batchProgress(batch);
  return `${ofTotal(done, total)} ${verbOf(batch).done}`;
};

const undoneWords = (batch: BatchView): string =>
  verbOf(batch) === PUT_IN
    ? `${bottles(batch.bottlesUndone)} taken out`
    : `${formatCount(batch.bottlesUndone)} back where they were`;

const clock = (iso: string): string =>
  new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

const dayWord = (iso: string, now: Date): "today" | "yesterday" | null => {
  const day = new Date(iso).toDateString();
  if (day === now.toDateString()) return "today";
  const before = new Date(now);
  before.setDate(before.getDate() - 1);
  return day === before.toDateString() ? "yesterday" : null;
};

/** "Today, 3:12 PM", "Yesterday, 3:12 PM"; older: null (a day's Undo is up). */
export const whenWords = (iso: string, now: Date): string | null => {
  const day = dayWord(iso, now);
  if (day === null) return null;
  return `${day === "today" ? "Today" : "Yesterday"}, ${clock(iso)}`;
};

/** Under the running panel; `returned`: the person left and came back. */
export const keepsGoingWords = (
  batch: BatchView,
  returned: boolean,
  now: Date | null,
): string => {
  if (!returned) return "You can leave. It keeps going.";
  const day = now === null ? null : dayWord(batch.createdAt, now);
  return day === null
    ? "It keeps going."
    : `Started ${day === "today" ? "" : "yesterday, "}${clock(batch.createdAt)}. It keeps going.`;
};

/** "31 in Lake House Fridge": what went to other cellars than this list's. */
const elsewhereWords = (
  batch: BatchView,
  cellarId: string | undefined,
): string[] => {
  if (cellarId === undefined || verbOf(batch) !== PUT_IN) return [];
  const others = batch.cellars.filter(
    ({ cellar, bottles: n }) => cellar?.id !== cellarId && n > 0,
  );
  if (others.length > 2) {
    const n = others.reduce((sum, each) => sum + each.bottles, 0);
    return [`${formatCount(n)} in ${others.length} other cellars`];
  }
  return others.map(
    ({ cellar, bottles: n }) =>
      `${formatCount(n)} in ${cellar?.name ?? "a deleted cellar"}`,
  );
};

export type LineWords = { readonly title: string; readonly sub: string | null };

/**
 * The one line a finished batch leaves (`later`, `landed`, `undone`, `moved`,
 * `moved-racks`). `quiet`: the bar beside it says what failed, and it is this
 * minute's, so neither is said here. `cellarId`: the list it stands on. `now`
 * is null where the person's clock isn't known (the server): no time is said.
 */
export const lineWords = (
  batch: BatchView,
  {
    now,
    cellarId,
    quiet = false,
  }: { now: Date | null; cellarId?: string; quiet?: boolean },
): LineWords => {
  const state = batchState(batch);
  if (state === "undone") {
    return {
      title: undoneWords(batch),
      sub:
        batch.bottlesStayed > 0
          ? `${formatCount(batch.bottlesStayed)} stayed, poured or moved since`
          : null,
    };
  }
  const added = verbOf(batch) === PUT_IN;
  const cleared = batch.locationsCleared;
  const facts = [
    ...(batch.action === "MOVE" && batch.bottlesSkipped > 0
      ? [`${formatCount(batch.bottlesSkipped)} already there`]
      : []),
    ...(cleared > 0
      ? [
          `${formatCount(cleared)} ${cleared === 1 ? "location" : "locations"} cleared`,
        ]
      : []),
    ...elsewhereWords(batch, cellarId),
    ...(quiet ? [] : [failedWords(batch) ?? []].flat()),
  ];
  return {
    title: added && state !== "done" ? panelTitle(batch) : resultWords(batch),
    sub:
      facts.length > 0
        ? facts.join(" · ")
        : quiet
          ? null
          : now === null
            ? null
            : whenWords(batch.createdAt, now),
  };
};

/** Undo is on offer: something went in, it stands still, the day isn't up. */
export const canUndoBatch = (batch: BatchView, now: Date): boolean => {
  const state = batchState(batch);
  return (
    (state === "done" || state === "stopped" || state === "failed") &&
    batch.bottlesDone > 0 &&
    batch.undoableUntil !== null &&
    new Date(batch.undoableUntil) > now
  );
};

/** What Undo is called to a screen reader. */
export const undoName = (batch: BatchView): string =>
  verbOf(batch) === PUT_IN
    ? `Undo, take the ${formatCount(batch.bottlesDone)} back out`
    : `Undo, ${resultWords(batch)}`;

/** What a press of Stop, Undo or the go-on button came back with. */
export const problemWords = (
  act: "stop" | "undo" | "resume",
  error: Pick<ApiFailure, "reason">,
): string => {
  switch (error.reason) {
    case "SIGNED_OUT":
      return SIGNED_OUT_MESSAGE;
    case "BATCH_RUNNING":
      // Undo: this one runs. Going on: another confirm or import does.
      return act === "undo"
        ? "It’s still going. Stop it first."
        : "Another one is still going. Try again when it’s done.";
    case "BATCH_EXPIRED":
      return "Too late to undo. It’s been over a day.";
    default:
      return act === "undo"
        ? "Couldn’t undo. Try again."
        : act === "stop"
          ? "Couldn’t stop. Try again."
          : "Couldn’t go on. Try again.";
  }
};
