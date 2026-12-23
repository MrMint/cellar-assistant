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
  /** Nothing to do for these: already there, or a draft gone another way. */
  readonly bottlesSkipped: number;
  readonly bottlesUndone: number;
  readonly bottlesStayed: number;
  /** Drafts and rows, those that hold no bottle included. */
  readonly drinksTotal?: number;
  readonly drinksDone?: number;
  /** Drafts an import put on To finish, and those its undo left there. */
  readonly draftsMade?: number;
  readonly draftsStayed?: number;
  /** Of those, the ones still on To finish, and where the others' bottles are. */
  readonly draftsToFinish?: number;
  readonly stayedDraftCellars?: BatchView["cellars"];
  readonly locationsCleared: number;
  /** Where the bottles went; `cellar` is null once it is deleted. */
  readonly cellars: readonly {
    readonly cellar: { readonly id: string; readonly name: string } | null;
    readonly bottles: number;
  }[];
  /**
   * The undo gave up before it took anything back. The status is FAILED for a
   * run that gave up too, so only one who watched knows: `useBatch` says it.
   */
  readonly undoFailed?: boolean;
  /** A retry changed nothing: what failed is gone. `useBatch` says it. */
  readonly stuck?: boolean;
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

/**
 * An undo that gave up part way (R-328). Its status is FAILED, as a run's is,
 * and `resumeBatch` goes on with the undo.
 */
export const undoGaveUp = (batch: BatchView): boolean =>
  batch.status === "FAILED" &&
  (batch.undoFailed === true || batch.bottlesUndone + batch.bottlesStayed > 0);

/** Still changing on the server: the progress is asked for again. */
export const isBatchMoving = (status: BatchStatus): boolean =>
  status === "COLLECTING" || status === "RUNNING" || status === "UNDOING";

type Verb = {
  readonly doing: string;
  readonly done: string;
  readonly rest: string;
  readonly didnt: string;
  readonly undoing: string;
  /** All of them were so already: there was nothing to do. */
  readonly already: string | null;
};
const PUT_IN: Verb = {
  doing: "Adding",
  done: "added",
  rest: "Add",
  didnt: "didn’t go in",
  undoing: "Taking out",
  // R-431: a draft put in another way and one deleted are counted alike.
  already: null,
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
    already: "already there",
  },
  FINISH: {
    doing: "Finishing",
    done: "finished",
    rest: "Finish",
    didnt: "didn’t finish",
    undoing: "Putting back",
    already: "already finished",
  },
  PUT_BACK: {
    doing: "Putting back",
    done: "put back",
    rest: "Put back",
    didnt: "didn’t go back",
    undoing: "Undoing",
    already: "already back",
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

/**
 * An import none of whose rows was ready (R-335): no bottle goes in, so its
 * drafts are what it says, sends and takes back.
 */
const draftsAlone = (batch: BatchView): boolean =>
  batch.action === "IMPORT" &&
  batch.bottlesTotal === 0 &&
  (batch.drinksTotal ?? 0) > 0;

/** How far it is: what was there already is never counted as to do. */
export const batchProgress = (
  batch: BatchView,
): { done: number; total: number; percent: number } => {
  const undoing = batchState(batch) === "undoing" || undoGaveUp(batch);
  const back = batch.bottlesUndone + batch.bottlesStayed;
  const drafts = batch.drinksTotal ?? 0;
  const alone = draftsAlone(batch);
  const done = alone
    ? undoing
      ? drafts - (batch.draftsMade ?? 0)
      : (batch.drinksDone ?? 0)
    : undoing
      ? back
      : batch.bottlesDone;
  const total = alone
    ? drafts
    : undoing
      ? // Each bottle taken back leaves the done ones.
        batch.bottlesDone + back
      : batch.bottlesTotal - batch.bottlesSkipped;
  return {
    done,
    total,
    percent: total <= 0 ? 0 : Math.min(100, Math.round((done / total) * 100)),
  };
};

/** "26 of 57", or "Moving 26 of 57", "Adding 60 of 297 bottles". */
export const progressWords = (batch: BatchView, short = false): string => {
  if (draftsAlone(batch)) {
    return batchState(batch) === "undoing"
      ? "Taking them back out"
      : `Sending ${formatCount(batch.drinksTotal ?? 0)} to To finish`;
  }
  const { done, total } = batchProgress(batch);
  if (short) return ofTotal(done, total);
  const verb = verbOf(batch);
  const words = `${batchState(batch) === "undoing" ? verb.undoing : verb.doing} ${ofTotal(done, total)}`;
  // Beside a count of drinks, it says that it counts bottles (R-396).
  return verb === PUT_IN
    ? `${words} ${total === 1 ? "bottle" : "bottles"}`
    : words;
};

/** How many a press of the go-on button takes: the rest, or the failed. */
export const batchLeft = (batch: BatchView): number => {
  const { done, total } = batchProgress(batch);
  return batchState(batch) === "stopped"
    ? total - done - batch.bottlesFailed
    : total - done;
};

/** The actions whose drinks may hold no bottle: a draft, or one in no cellar. */
const MAKES_DRINKS: readonly BatchAction[] = ["CONFIRM_DRAFTS", "IMPORT"];

/** Drinks it hasn't made, whether they hold bottles or not. */
const drinksLeft = (batch: BatchView): number =>
  MAKES_DRINKS.includes(batch.action)
    ? (batch.drinksTotal ?? 0) - (batch.drinksDone ?? 0)
    : 0;

/** Stopped with every bottle in: what is left are drinks that hold none. */
const onlyDrinksLeft = (batch: BatchView): boolean =>
  batchState(batch) === "stopped" &&
  (draftsAlone(batch) || batchLeft(batch) <= 0) &&
  batch.bottlesFailed === 0 &&
  drinksLeft(batch) > 0;

/** LB32: "50 bottles not added", for a stopped one; drinks when they hold none. */
export const notAddedWords = (batch: BatchView): string | null => {
  if (batchState(batch) !== "stopped") return null;
  const left = draftsAlone(batch) ? 0 : batchLeft(batch);
  const [n, one] = left > 0 ? [left, "bottle"] : [drinksLeft(batch), "drink"];
  return n > 0
    ? `${formatCount(n)} ${n === 1 ? one : `${one}s`} not added`
    : null;
};

/**
 * LB3: "Add the other 154" after a Stop, "Try again" after a failure, "Undo
 * the other 100" after an undo that gave up. With no bottle among what is
 * left there is no number to say: "Send the rest", to To finish.
 */
export const resumeWords = (batch: BatchView): string => {
  if (undoGaveUp(batch)) {
    const left = draftsAlone(batch) ? 0 : batchLeft(batch);
    return left > 0 ? `Undo the other ${formatCount(left)}` : "Undo the rest";
  }
  if (onlyDrinksLeft(batch)) {
    return batch.action === "IMPORT" ? "Send the rest" : "Add the rest";
  }
  // Stopped with only failures left: there is no rest to add.
  if (batchState(batch) === "stopped" && batchLeft(batch) > 0) {
    return `${verbOf(batch).rest} the other ${formatCount(batchLeft(batch))}`;
  }
  return "Try again";
};

/** Whether that press also takes the failed ones (`resumeBatch`). */
export const resumeRetries = (batch: BatchView): boolean =>
  resumeWords(batch) === "Try again" || onlyDrinksLeft(batch);

/** Whether that press can change anything: when not, it isn't offered. */
export const canResumeBatch = (batch: BatchView): boolean => {
  const state = batchState(batch);
  return (
    (state === "stopped" || state === "failed") &&
    batch.stuck !== true &&
    (undoGaveUp(batch) ||
      batchLeft(batch) + batch.bottlesFailed > 0 ||
      drinksLeft(batch) > 0)
  );
};

/**
 * "55 didn’t go in", and why once a retry has changed nothing; null when none
 * failed.
 */
export const failedWords = (batch: BatchView): string | null => {
  if (undoGaveUp(batch)) return "The undo stopped part way";
  const state = batchState(batch);
  const failed =
    state === "failed"
      ? batchLeft(batch)
      : state === "stopped"
        ? batch.bottlesFailed
        : 0;
  if (failed <= 0) return null;
  const didnt = draftsAlone(batch) ? "didn’t get there" : verbOf(batch).didnt;
  const words = `${formatCount(failed)} ${didnt}`;
  return batch.stuck === true ? `${words}, no longer there` : words;
};

/** Where a move went, when it went to one cellar that is still there. */
const movedTo = (batch: BatchView): string | null =>
  batch.action === "MOVE" && batch.cellars.length === 1
    ? (batch.cellars[0]?.cellar?.name ?? null)
    : null;

/** It ended and there was nothing to do: every one was skipped. */
export const wasAllThere = (batch: BatchView): boolean =>
  batchState(batch) === "done" &&
  batch.bottlesDone === 0 &&
  batch.bottlesSkipped > 0;

/** The result: "402 bottles added", "Moved 57 to Lake House Fridge". */
const resultWords = (batch: BatchView): string => {
  if (draftsAlone(batch)) {
    return `${formatCount(batch.draftsMade ?? 0)} in To finish`;
  }
  const n = batch.bottlesDone;
  if (wasAllThere(batch)) {
    const { already } = verbOf(batch);
    return already === null
      ? "Nothing left to add"
      : `${formatCount(batch.bottlesSkipped)} ${already}`;
  }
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
  if (state === "done" || draftsAlone(batch)) return resultWords(batch);
  if (undoGaveUp(batch)) {
    const { total } = batchProgress(batch);
    return `${ofTotal(batch.bottlesUndone, total)} ${backWords(batch)}`;
  }
  const { done, total } = batchProgress(batch);
  return `${ofTotal(done, total)} ${verbOf(batch).done}`;
};

const backWords = (batch: BatchView): string => {
  if (verbOf(batch) === PUT_IN) return "taken out";
  // Put back was undone: they are finished, as before it.
  if (batch.action === "PUT_BACK") return "finished again";
  return batch.bottlesUndone === 1
    ? "back where it was"
    : "back where they were";
};

/** The drafts an undo left that To finish still has. */
const draftsWaiting = (batch: BatchView): number =>
  batch.draftsToFinish ?? batch.draftsStayed ?? 0;

const undoneWords = (batch: BatchView): string => {
  if (draftsAlone(batch)) {
    if (batch.draftsStayed !== batch.drinksTotal)
      return "Taken out of To finish";
    return draftsWaiting(batch) === batch.drinksTotal
      ? "Still in To finish"
      : "Nothing taken out";
  }
  return verbOf(batch) === PUT_IN
    ? `${bottles(batch.bottlesUndone)} ${backWords(batch)}`
    : `${formatCount(batch.bottlesUndone)} ${backWords(batch)}`;
};

/** "5 bottles stayed in My Cellar": of drafts put in a cellar since (R-389). */
const filedWords = ({ stayedDraftCellars = [] }: BatchView): string | null => {
  const n = stayedDraftCellars.reduce((sum, each) => sum + each.bottles, 0);
  if (n === 0) return null;
  const [first, ...others] = stayedDraftCellars;
  const where =
    others.length > 0
      ? ` in ${stayedDraftCellars.length} cellars`
      : first?.cellar == null
        ? ""
        : ` in ${first.cellar.name}`;
  return `${bottles(n)} stayed${where}`;
};

/** What an undo left, and where it is: bottles, and drafts worked on since. */
const stayedWords = (batch: BatchView): string | null => {
  const drafts = draftsWaiting(batch);
  const filed = filedWords(batch);
  const stayed = [
    ...(batch.bottlesStayed > 0
      ? [`${formatCount(batch.bottlesStayed)} stayed, poured or moved since`]
      : []),
    ...(filed === null ? [] : [filed]),
    ...(drafts === 0
      ? []
      : draftsAlone(batch) && filed === null
        ? [`${formatCount(drafts)} stayed, changed since`]
        : [`${formatCount(drafts)} stayed in To finish, changed since`]),
  ];
  return stayed.length === 0 ? null : stayed.join(" · ");
};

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
    return { title: undoneWords(batch), sub: stayedWords(batch) };
  }
  const added = verbOf(batch) === PUT_IN;
  const cleared = batch.locationsCleared;
  const facts = [
    ...(batch.action === "MOVE" &&
    batch.bottlesSkipped > 0 &&
    !wasAllThere(batch)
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
    title:
      (added && state !== "done") || undoGaveUp(batch)
        ? panelTitle(batch)
        : resultWords(batch),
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

/** What an Undo would take: all that went in, or what the last one left. */
const undoCount = (batch: BatchView): number =>
  batchState(batch) === "undone" ? batch.bottlesStayed : batch.bottlesDone;

/** The same of an import's drafts, which hold no bottle. */
const undoDrafts = (batch: BatchView): number =>
  (batchState(batch) === "undone" ? batch.draftsStayed : batch.draftsMade) ?? 0;

/**
 * Undo is on offer: something went in, it stands still, the day isn't up. An
 * undone batch has it again where the server says so: what kept its bottles
 * is over (a later batch, undone since).
 */
export const canUndoBatch = (batch: BatchView, now: Date): boolean => {
  return (
    !isBatchMoving(batch.status) &&
    undoCount(batch) + undoDrafts(batch) > 0 &&
    batch.undoableUntil !== null &&
    new Date(batch.undoableUntil) > now
  );
};

/** What Undo is called to a screen reader. */
export const undoName = (batch: BatchView): string =>
  undoCount(batch) === 0 && undoDrafts(batch) > 0
    ? `Undo, take the ${formatCount(undoDrafts(batch))} back out of To finish`
    : verbOf(batch) === PUT_IN
      ? `Undo, take the ${formatCount(undoCount(batch))} back out`
      : batchState(batch) === "undone"
        ? `Undo the other ${formatCount(undoCount(batch))}`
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
