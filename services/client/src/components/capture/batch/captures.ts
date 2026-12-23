/**
 * MC-captures (L24, G-29, G-32): a batch of label photos, read as a client
 * fan-out. Each photo is one `startItemOnboarding` (through `CaptureDeps`),
 * at most {@link MAX_IN_FLIGHT} at once and at most {@link MAX_BATCH} in a
 * batch. An AI quota or a reader that does not answer stops the queue and
 * keeps what is still waiting; `resume()` goes on from there.
 *
 * Framework-free: the dialog's run list (`CaptureRun`), Home's drop
 * (`HomeDrop`) and To finish read it through `useCaptures`. The words
 * and the order are the phone strip's (`which-one/strip.ts`, Capture-Camera
 * § The rule for a read): Which one?, What is it?, New, Failed, Reading,
 * Added; Add-desktop `add-run` adds "Undone".
 */

import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { OnboardingDefaults } from "@/components/common/OnboardingWizard/adapter";
import {
  type MatchedDrink,
  SomeStayed,
} from "@/components/common/OnboardingWizard/undo-file";

/** L24: a batch takes at most this many photos. */
export const MAX_BATCH = 50;
/** L24: at most this many reads run at once. */
export const MAX_IN_FLIGHT = 3;

export type CaptureStatus =
  | "which"
  | "what"
  | "new"
  | "failed"
  | "reading"
  | "waiting"
  | "added"
  | "undone"
  /** Its draft ended with no bottle to take back: `reason` says how. */
  | "over";

export type CaptureRow = {
  /** Local to the run: stable from the drop to the end. */
  readonly id: string;
  readonly status: CaptureStatus;
  /** The dropped file's name: the row's line until something is read. */
  readonly fileName: string;
  /** The photo for the thumb (an object URL), when the browser made one. */
  readonly photo?: string;
  /** The onboarding session the read settled in. */
  readonly onboardingId?: string;
  readonly itemType?: ApiItemType;
  /** The read's (or the added item's) name. */
  readonly name?: string;
  readonly maker?: string;
  /** Added: the catalogue item and the bottle filed. */
  readonly itemId?: string;
  readonly cellarItemId?: string;
  /** The batch a look-alike's bottles went in as: Undo takes that back. */
  readonly batchId?: string;
  /** All of them, when they are more than one and no batch. */
  readonly cellarItemIds?: readonly string[];
  /** The cellar they went in, when the draft's page picked another. */
  readonly cellarId?: string;
  /** Finished on its own page: the draft's `reopenCount` at that finish. */
  readonly reopens?: number;
  /** The catalog's drink it was added as, for its Undo to name (LB55). */
  readonly match?: MatchedDrink;
  /** Added by `Add new`: Undo puts its draft back on To finish. */
  readonly draftDone?: boolean;
  /** New: what `Add new` creates. */
  readonly defaults?: OnboardingDefaults;
  /** Failed or waiting after a stop: what to say. */
  readonly reason?: string;
  /** CAPTURE-11: waiting, but its photo is already a draft in To finish. */
  readonly kept?: boolean;
  /** Reading: its photo is with the server. */
  readonly sent?: boolean;
  /** Undo or Add new is in flight. */
  readonly busy?: boolean;
  /**
   * F-178: the session this row's next read replaces (a failed read's, or
   * one a stop cut short), discarded once the new photo is sent, as the
   * phone's Retake does. Cleared when that read settles.
   */
  readonly replaces?: string;
};

/** What one photo's read came to (`settleRead`). */
export type CaptureOutcome =
  | {
      readonly kind: "added";
      readonly onboardingId: string;
      readonly itemId: string;
      readonly itemType: ApiItemType;
      readonly name: string;
      readonly cellarItemId: string;
    }
  | {
      readonly kind: "which" | "what" | "new";
      readonly onboardingId: string;
      readonly itemType?: ApiItemType;
      readonly name?: string;
      readonly maker?: string;
      readonly defaults?: OnboardingDefaults;
    }
  | {
      readonly kind: "failed";
      readonly onboardingId?: string;
      readonly reason: string;
    }
  /**
   * The quota, or no reader: stop the queue; this photo waits again. A
   * session the read had started is `onboardingId`; resend replaces it.
   */
  | {
      readonly kind: "stop";
      readonly title: string;
      readonly detail: string;
      readonly onboardingId?: string;
      /** The server kept that session, photo and all, in To finish. */
      readonly kept?: boolean;
    };

export type CaptureDeps = {
  /** Send one photo and settle its read into `cellarId`. */
  capture: (
    file: File,
    context: {
      cellarId: string;
      rowId: string;
      photo?: string;
      /** A session of this row's to discard once the photo is sent. */
      replaces?: string;
      /** The photo is up; what is left is reading it. */
      onSent?: () => void;
    },
  ) => Promise<CaptureOutcome>;
  /**
   * Take back the bottle an added row filed, from the batch's cellar, and
   * reopen `draftId`, the draft it finished, when it finished one. With a
   * `batchId` the batch comes out, all of it. Throws {@link SomeStayed}, in
   * words, when it is over but left some in.
   */
  undo: (bottle: {
    cellarId: string;
    cellarItemId?: string;
    cellarItemIds?: readonly string[];
    batchId?: string;
    draftId?: string;
    match?: MatchedDrink;
  }) => Promise<void>;
  /** The thumb's URL; absent where the browser has none (tests). */
  preview?: (file: File) => string | undefined;
  mintId?: () => string;
};

export type CaptureSnapshot = {
  readonly cellarId: string;
  readonly rows: readonly CaptureRow[];
  /** Why the queue stopped, while it is stopped. */
  readonly stopped: {
    readonly title: string;
    readonly detail: string;
    /** CAPTURE-4: it starts again by itself once the connection is back. */
    readonly offline?: boolean;
  } | null;
  /** Photos past {@link MAX_BATCH} that were left out. */
  readonly leftOut: number;
  /** Dropped: nothing is sent again, and nothing more is said of it. */
  readonly over?: true;
};

export type CaptureQueue = {
  /** One cellar can have several, once Done has ended the first (R-594). */
  readonly id: string;
  readonly cellarId: string;
  snapshot: () => CaptureSnapshot;
  subscribe: (listener: () => void) => () => void;
  /** More photos into the same run ("Drop more, or paste"). */
  add: (files: readonly File[]) => void;
  /** After a stop: send what is still waiting. */
  resume: () => void;
  /**
   * CAPTURE-11, Done on a stopped run: send each photo still held only here,
   * so To finish keeps it, read or not. Resolves how many it couldn't.
   */
  keep: () => Promise<number>;
  /**
   * Leave a stopped run: every photo still waiting goes, kept in To finish or
   * not, and nothing is sent again, by a resume or by coming back online.
   */
  drop: () => void;
  /** Undo on an added row: the bottle comes back out. */
  undo: (rowId: string) => Promise<void>;
  /** Replace photo on a failed row: the new file reads in its place. */
  replace: (rowId: string, file: File) => void;
  /** An ask answered elsewhere (Which one?, the draft): the row's new state. */
  settle: (rowId: string, patch: Partial<Omit<CaptureRow, "id">>) => void;
  /** All reads have settled (none reading, none waiting to send). */
  idle: () => Promise<void>;
};

/** What can be done instead, beside the run itself (CAPTURE-25). */
export const RUN_INSTEAD =
  "type it, or press Done to keep the photos in To finish";

const OFFLINE = {
  title: "You're offline",
  detail: "Photos wait here and send when you're back.",
  offline: true,
};

const isImage = (file: File): boolean => file.type.startsWith("image/");

let queuesMade = 0;

export function createCaptureQueue(
  cellarId: string,
  deps: CaptureDeps,
): CaptureQueue {
  queuesMade += 1;
  const made = queuesMade;
  const mintId = deps.mintId ?? (() => crypto.randomUUID());
  const files = new Map<string, File>();
  const listeners = new Set<() => void>();
  let idleWaiters: (() => void)[] = [];
  let inFlight = 0;
  let dropped = false;
  let snapshot: CaptureSnapshot = {
    cellarId,
    rows: [],
    stopped: null,
    leftOut: 0,
  };

  const emit = (next: Partial<CaptureSnapshot>) => {
    snapshot = { ...snapshot, ...next };
    listeners.forEach((listener) => {
      listener();
    });
    if (
      inFlight === 0 &&
      (snapshot.stopped !== null ||
        !snapshot.rows.some((row) => row.status === "waiting"))
    ) {
      const waiters = idleWaiters;
      idleWaiters = [];
      for (const resolve of waiters) resolve();
    }
  };

  const patchRow = (rowId: string, patch: Partial<CaptureRow>) =>
    emit({
      rows: snapshot.rows.map((row) =>
        row.id === rowId ? { ...row, ...patch } : row,
      ),
    });

  /** CAPTURE-4: back online, a run that stopped for that goes on. */
  const backOnline = () => {
    if (snapshot.stopped?.offline === true) resume();
  };

  const run = async (rowId: string) => {
    // As it is now: `keep` and `resume` can both hold the same photo (R-3).
    const row = snapshot.rows.find((one) => one.id === rowId);
    const file = files.get(rowId);
    if (row?.status !== "waiting" || file === undefined || dropped) return;
    inFlight += 1;
    patchRow(row.id, {
      status: "reading",
      reason: undefined,
      kept: undefined,
      sent: undefined,
    });
    let outcome: CaptureOutcome;
    let threw = false;
    try {
      outcome = await deps.capture(file, {
        cellarId,
        rowId: row.id,
        onSent: () => patchRow(row.id, { sent: true }),
        ...(row.photo === undefined ? {} : { photo: row.photo }),
        ...(row.replaces === undefined ? {} : { replaces: row.replaces }),
      });
    } catch {
      threw = true;
      outcome = { kind: "failed", reason: "Couldn't send this photo" };
    }
    inFlight -= 1;
    // CAPTURE-4: offline, the photo waits rather than fails.
    const offline =
      (threw || outcome.kind === "stop") && navigator.onLine === false;
    if (offline) {
      outcome = { ...outcome, kind: "stop", ...OFFLINE };
      if (!dropped) {
        window.addEventListener("online", backOnline, { once: true });
      }
    }
    if (outcome.kind === "stop") {
      // L24: the photo goes back to waiting, with what is behind it.
      snapshot = {
        ...snapshot,
        stopped: offline
          ? OFFLINE
          : { title: outcome.title, detail: outcome.detail },
      };
      // A session it started is replaced when it is sent again (F-17).
      const replaces = outcome.onboardingId ?? row.replaces;
      patchRow(row.id, {
        status: "waiting",
        sent: undefined,
        reason: outcome.title,
        ...(replaces === undefined ? {} : { replaces }),
        ...(outcome.kept === true ? { kept: true } : {}),
      });
      return;
    }
    // The send discarded the session it replaced: `replaces` clears.
    if (outcome.kind === "failed") {
      patchRow(row.id, {
        status: "failed",
        reason: outcome.reason,
        // Nothing was sent: the session it would replace is still there.
        ...(outcome.onboardingId === undefined ? {} : { replaces: undefined }),
        ...(outcome.onboardingId === undefined
          ? {}
          : { onboardingId: outcome.onboardingId }),
      });
    } else if (outcome.kind === "added") {
      files.delete(row.id);
      patchRow(row.id, {
        status: "added",
        replaces: undefined,
        onboardingId: outcome.onboardingId,
        itemId: outcome.itemId,
        itemType: outcome.itemType,
        name: outcome.name,
        cellarItemId: outcome.cellarItemId,
      });
    } else {
      files.delete(row.id);
      const { kind, ...rest } = outcome;
      patchRow(row.id, { status: kind, replaces: undefined, ...rest });
    }
    pump();
  };

  const pump = () => {
    if (snapshot.stopped !== null) return;
    let free = MAX_IN_FLIGHT - inFlight;
    for (const row of snapshot.rows) {
      if (free <= 0) break;
      if (row.status !== "waiting") continue;
      free -= 1;
      void run(row.id);
    }
    if (inFlight === 0) emit({});
  };

  const resume = () => {
    if (snapshot.stopped === null || dropped) return;
    emit({
      stopped: null,
      rows: snapshot.rows.map((row) =>
        row.status === "waiting" ? { ...row, reason: undefined } : row,
      ),
    });
    pump();
  };

  /** Waiting, and held nowhere but here. */
  const onlyHere = (row: CaptureRow) =>
    row.status === "waiting" && row.kept !== true;

  const keep = async (): Promise<number> => {
    const held = snapshot.rows.filter(onlyHere);
    const worker = async () => {
      for (let row = held.shift(); row !== undefined; row = held.shift()) {
        await run(row.id);
      }
    };
    await Promise.all(Array.from({ length: MAX_IN_FLIGHT }, worker));
    // Those `Try again` sent meanwhile, too.
    await idle();
    return snapshot.rows.filter(onlyHere).length;
  };

  const add = (incoming: readonly File[]) => {
    const images = incoming.filter(isImage);
    const room = Math.max(0, MAX_BATCH - snapshot.rows.length);
    const taken = images.slice(0, room);
    const rows = taken.map((file): CaptureRow => {
      const id = mintId();
      files.set(id, file);
      const photo = deps.preview?.(file);
      return {
        id,
        status: "waiting",
        fileName: file.name,
        ...(photo === undefined ? {} : { photo }),
      };
    });
    emit({
      rows: [...snapshot.rows, ...rows],
      leftOut: snapshot.leftOut + (images.length - taken.length),
    });
    pump();
  };

  const idle = (): Promise<void> =>
    inFlight === 0 &&
    (snapshot.stopped !== null ||
      !snapshot.rows.some((row) => row.status === "waiting"))
      ? Promise.resolve()
      : new Promise((resolve) => idleWaiters.push(resolve));

  const drop = () => {
    dropped = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", backOnline);
    }
    files.clear();
    emit({
      rows: snapshot.rows.filter((row) => row.status !== "waiting"),
      over: true,
    });
  };

  return {
    id: `${cellarId}-${made}`,
    cellarId,
    snapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    add,
    resume,
    keep,
    drop,
    undo: async (rowId) => {
      const row = snapshot.rows.find((one) => one.id === rowId);
      if (
        row === undefined ||
        row.status !== "added" ||
        (row.cellarItemId === undefined && row.batchId === undefined) ||
        row.busy === true
      ) {
        return;
      }
      patchRow(rowId, { busy: true });
      try {
        await deps.undo({
          cellarId: row.cellarId ?? cellarId,
          ...(row.cellarItemId === undefined
            ? {}
            : { cellarItemId: row.cellarItemId }),
          ...(row.cellarItemIds === undefined
            ? {}
            : { cellarItemIds: row.cellarItemIds }),
          ...(row.batchId === undefined ? {} : { batchId: row.batchId }),
          ...(row.match === undefined ? {} : { match: row.match }),
          ...(row.draftDone === true && row.onboardingId !== undefined
            ? { draftId: row.onboardingId }
            : {}),
        });
        patchRow(rowId, { status: "undone", busy: false });
      } catch (error) {
        patchRow(rowId, {
          busy: false,
          // That Undo is over: some are still in, and can't be asked for again.
          ...(error instanceof SomeStayed
            ? { cellarItemId: undefined, batchId: undefined }
            : {}),
        });
        throw error;
      }
    },
    replace: (rowId, file) => {
      const row = snapshot.rows.find((one) => one.id === rowId);
      if (row === undefined || row.status !== "failed" || !isImage(file)) {
        return;
      }
      files.set(rowId, file);
      const photo = deps.preview?.(file);
      // F-18: the failed read's session goes once the new photo is sent.
      const replaces = row.onboardingId ?? row.replaces;
      emit({
        rows: snapshot.rows.map((one) =>
          one.id === rowId
            ? {
                id: one.id,
                status: "waiting",
                fileName: file.name,
                ...(photo === undefined ? {} : { photo }),
                ...(replaces === undefined ? {} : { replaces }),
              }
            : one,
        ),
      });
      pump();
    },
    settle: (rowId, patch) => patchRow(rowId, patch),
    idle,
  };
}

/** An `over` row's `reason` when it was checked in. */
export const CHECKED_IN = "Checked in";

/** Waits on the person: an ask, a New not yet added, a failed photo. */
export const isToFinish = (row: CaptureRow): boolean =>
  row.status === "which" ||
  row.status === "what" ||
  row.status === "new" ||
  row.status === "failed";

/** `add-run`'s count: "6 photos · 2 to finish · 2 reading · 2 added". */
export const runCountLine = (rows: readonly CaptureRow[]): string => {
  const photos = rows.length;
  const toFinish = rows.filter(isToFinish).length;
  const reading = rows.filter((row) => row.status === "reading").length;
  const waiting = rows.filter((row) => row.status === "waiting").length;
  const added = rows.filter((row) => row.status === "added").length;
  const checkedIn = rows.filter(
    (row) => row.status === "over" && row.reason === CHECKED_IN,
  ).length;
  return [
    `${photos} ${photos === 1 ? "photo" : "photos"}`,
    toFinish > 0 ? `${toFinish} to finish` : null,
    reading > 0 ? `${reading} reading` : null,
    waiting > 0 ? `${waiting} waiting` : null,
    added > 0 ? `${added} added` : null,
    checkedIn > 0 ? `${checkedIn} checked in` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
};
