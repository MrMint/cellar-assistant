/**
 * VC-3: the level a pour ends with. A pour takes an amount off what the
 * bottle holds when the write lands, never off the number the sheet opened
 * with: another tab or a co-owner may have poured since.
 *
 * Each write names the level it was worked out from. If the bottle is at
 * another one the server changes nothing; the level is read again and the
 * same amount taken off that, once.
 */
import type { ApiFailure, ApiResult } from "@/lib/api/result";
import { clampLevel } from "./pour-plan";

export type BottleLevel = {
  readonly percentageRemaining: number;
  readonly openAt: string | null;
  readonly emptyAt: string | null;
};

export type LevelWrite = {
  readonly percentageRemaining: number;
  readonly expectedPercentage: number;
  readonly openAt?: string | null;
};

export type LevelDeps = {
  readonly write: (input: LevelWrite) => Promise<ApiResult<BottleLevel>>;
  /** The bottle now, past every cache; a failure when it can't be read. */
  readonly read: () => Promise<ApiResult<BottleLevel>>;
};

/** Where one pour's level stands, kept between its tries. */
export type PourProgress = {
  /** The level the next try works from. */
  readonly from: number;
  /** What tries whose answer was lost turned out to have taken. */
  readonly applied: number;
  /** A write nobody answered: it may have landed. */
  readonly lost: LevelWrite | null;
};

export const startPour = (from: number): PourProgress => ({
  from,
  applied: 0,
  lost: null,
});

export type PourOutcome =
  | {
      readonly ok: true;
      readonly bottle: BottleLevel;
      /** What this pour took in all: what Undo gives back. */
      readonly taken: number;
    }
  | {
      readonly ok: false;
      readonly error: ApiFailure;
      readonly progress: PourProgress;
    };

export const FINISHED: ApiFailure = {
  __typename: "ConflictError",
  code: "CONFLICT",
  reason: "BOTTLE_FINISHED",
  retryAt: null,
  message: "This bottle was finished since you opened it.",
};

/** Takes `amount` off the bottle; `openAt` opens it if it is still sealed. */
export const pourFrom = async (
  { write, read }: LevelDeps,
  { amount, openAt }: { amount: number; openAt?: string },
  progress: PourProgress,
): Promise<PourOutcome> => {
  let { applied } = progress;
  const attempt = async (from: number): Promise<PourOutcome> => {
    const input: LevelWrite = {
      percentageRemaining: clampLevel(from - (amount - applied)),
      expectedPercentage: from,
      ...(openAt === undefined ? {} : { openAt }),
    };
    const written = await write(input);
    return written.ok
      ? {
          ok: true,
          bottle: written.data,
          taken: applied + from - input.percentageRemaining,
        }
      : {
          ok: false,
          error: written.error,
          progress: {
            from,
            applied,
            lost: written.error.code === "TRANSPORT" ? input : null,
          },
        };
  };

  const first = await attempt(progress.from);
  if (first.ok || first.error.reason !== "LEVEL_CHANGED") return first;

  const { lost } = progress;
  const now = await read();
  if (!now.ok) {
    return { ok: false, error: now.error, progress: { ...progress, applied } };
  }
  if (now.data.emptyAt !== null) {
    return { ok: false, error: FINISHED, progress };
  }
  const level = now.data.percentageRemaining;
  // Only after a lost answer: on a first try, the level this pour wanted is
  // somebody else's pour of the same size.
  if (lost !== null && level === lost.percentageRemaining) {
    applied += lost.expectedPercentage - lost.percentageRemaining;
    if (applied === amount) {
      return { ok: true, bottle: now.data, taken: applied };
    }
  }
  return attempt(level);
};

/**
 * Undo: gives back what the pour took, to the level as it is now. `sealed`
 * seals the bottle again, only while nothing was poured since.
 */
export const giveBack = async (
  { write, read }: LevelDeps,
  { taken, left, sealed }: { taken: number; left: number; sealed: boolean },
): Promise<ApiResult<BottleLevel>> => {
  const first = await write({
    percentageRemaining: clampLevel(left + taken),
    expectedPercentage: left,
    ...(sealed ? { openAt: null } : {}),
  });
  if (first.ok || first.error.reason !== "LEVEL_CHANGED") return first;
  const now = await read();
  if (!now.ok) return now;
  if (now.data.emptyAt !== null) return { ok: false, error: FINISHED };
  return write({
    percentageRemaining: clampLevel(now.data.percentageRemaining + taken),
    expectedPercentage: now.data.percentageRemaining,
  });
};

/** What the sheet says when the level didn't save, and whether trying again can help. */
export const levelProblem = (
  error: ApiFailure,
): { words: string; final: boolean } => {
  if (error.reason === "BOTTLE_FINISHED") {
    return {
      words: "This bottle was finished since, so there is no level to change.",
      final: true,
    };
  }
  if (error.code === "NOT_FOUND") {
    return { words: "This bottle isn’t in the cellar any more.", final: true };
  }
  if (error.reason === "LEVEL_CHANGED") {
    return {
      words: "Someone else is pouring this bottle too. The level didn’t save.",
      final: false,
    };
  }
  return { words: "The level didn’t save.", final: false };
};

/** The toast's second line, for a pour checked in on a bottle with no level left to set. */
export const levelStayed = (error: ApiFailure): string =>
  error.reason === "BOTTLE_FINISHED"
    ? "The bottle was finished since, so its level stayed as it is."
    : "The bottle isn’t in the cellar any more, so its level stayed as it is.";

/** Undo's toast, for a level that couldn't be given back. */
export const giveBackProblem = (error: ApiFailure): string => {
  if (error.reason === "BOTTLE_FINISHED") {
    return "The check-in is gone. The bottle was finished since, so its level stayed as it is.";
  }
  if (error.code === "NOT_FOUND") {
    return "The check-in is gone. The bottle isn’t in the cellar any more.";
  }
  if (error.reason === "LEVEL_CHANGED") {
    return "The check-in is gone. The level changed again just now, so it stayed as it is.";
  }
  return "The check-in is gone. The bottle’s level didn’t change.";
};
