import { describe, expect, test } from "bun:test";
import {
  type BatchView,
  batchLeft,
  batchProgress,
  batchState,
  canResumeBatch,
  canUndoBatch,
  failedWords,
  hasBatchWords,
  keepsGoingWords,
  lineWords,
  panelTitle,
  progressWords,
  resumeRetries,
  resumeWords,
  undoName,
  whenWords,
} from "./batch-words";
import { batchOf, HOME, LAKE, NOW, STARTED } from "./fixture";

const words = (batch: BatchView, extra = {}) =>
  lineWords(batch, { now: NOW, ...extra });

describe("a batch that puts drinks in (Finish-many)", () => {
  test("adding: how far, and that it keeps going", () => {
    const batch = batchOf({ status: "RUNNING", bottlesDone: 226 });
    expect(panelTitle(batch)).toBe("Adding 226 of 402 bottles");
    expect(keepsGoingWords(batch, false, NOW)).toBe(
      "You can leave. It keeps going.",
    );
    expect(batchProgress(batch).percent).toBe(56);
    expect(canUndoBatch(batch, NOW)).toBe(false);
  });

  test("back: when it started, by the person's clock", () => {
    const batch = batchOf({ status: "RUNNING", bottlesDone: 311 });
    expect(keepsGoingWords(batch, true, NOW).replace(/\s/g, " ")).toBe(
      "Started 3:12 PM. It keeps going.",
    );
  });

  test("stopped: the rest by its number, not Try again (LB3)", () => {
    const batch = batchOf({ status: "STOPPED", bottlesDone: 248 });
    expect(panelTitle(batch)).toBe("248 of 402 added");
    expect(resumeWords(batch)).toBe("Add the other 154");
    expect(resumeRetries(batch)).toBe(false);
    expect(failedWords(batch)).toBeNull();
    expect(undoName(batch)).toBe("Undo, take the 248 back out");
  });

  test("stopped with failures: they are said, and not in the rest", () => {
    const batch = batchOf({
      status: "STOPPED",
      bottlesDone: 248,
      bottlesFailed: 4,
    });
    expect(resumeWords(batch)).toBe("Add the other 150");
    expect(failedWords(batch)).toBe("4 didn’t go in");
    const onlyFailed = batchOf({
      status: "STOPPED",
      bottlesDone: 398,
      bottlesFailed: 4,
    });
    expect(resumeWords(onlyFailed)).toBe("Try again");
    expect(resumeRetries(onlyFailed)).toBe(true);
  });

  test("part-failed: how many didn't go in, and Try again", () => {
    const batch = batchOf({ bottlesDone: 347, bottlesFailed: 55 });
    expect(batchState(batch)).toBe("failed");
    expect(panelTitle(batch)).toBe("347 of 402 added");
    expect(failedWords(batch)).toBe("55 didn’t go in");
    expect(resumeWords(batch)).toBe("Try again");
    // The whole run fell over: what never got its turn didn't go in either.
    const fell = batchOf({ status: "FAILED", bottlesDone: 300 });
    expect(failedWords(fell)).toBe("102 didn’t go in");
    expect(batchLeft(fell)).toBe(102);
  });

  test("done, later, landed", () => {
    const batch = batchOf();
    expect(panelTitle(batch)).toBe("402 bottles added");
    const { title, sub } = words(batch);
    expect(title).toBe("402 bottles added");
    expect(sub?.replace(/\s/g, " ")).toBe("Today, 3:12 PM");
    expect(words(batch, { cellarId: HOME.id }).sub).toBe(
      "31 in Lake House Fridge",
    );
    expect(panelTitle(batchOf({ bottlesTotal: 1, bottlesDone: 1 }))).toBe(
      "1 bottle added",
    );
  });

  test("undone: what came out, and what stayed", () => {
    const batch = batchOf({
      status: "UNDONE",
      bottlesDone: 0,
      bottlesUndone: 398,
      bottlesStayed: 4,
      undoableUntil: null,
    });
    expect(words(batch)).toEqual({
      title: "398 bottles taken out",
      sub: "4 stayed, poured or moved since",
    });
    expect(canUndoBatch(batch, NOW)).toBe(false);
  });

  test("undoing counts against all it takes back", () => {
    const batch = batchOf({
      status: "UNDOING",
      bottlesDone: 300,
      bottlesUndone: 100,
      bottlesStayed: 2,
    });
    expect(progressWords(batch)).toBe("Taking out 102 of 402 bottles");
  });
});

describe("Select's batches", () => {
  const move = (over: Partial<BatchView> = {}) =>
    batchOf({
      action: "MOVE",
      bottlesTotal: 57,
      bottlesDone: 57,
      cellars: [{ cellar: LAKE, bottles: 57 }],
      ...over,
    });

  test("moving, in the bar and on a list", () => {
    const batch = move({ status: "RUNNING", bottlesDone: 26 });
    expect(progressWords(batch)).toBe("Moving 26 of 57");
    expect(progressWords(batch, true)).toBe("26 of 57");
  });

  test("moved: to where, and the locations it cleared", () => {
    expect(
      words(
        move({ bottlesTotal: 69, bottlesSkipped: 12, locationsCleared: 5 }),
      ),
    ).toEqual({
      title: "Moved 57 to Lake House Fridge",
      sub: "12 already there · 5 locations cleared",
    });
    expect(words(move({ locationsCleared: 1 })).sub).toBe("1 location cleared");
    expect(words(move(), { quiet: true }).sub).toBeNull();
    expect(
      words(move({ cellars: [{ cellar: null, bottles: 57 }] })).title,
    ).toBe("Moved 57");
  });

  test("stopped and part-failed", () => {
    const stopped = move({ status: "STOPPED", bottlesDone: 40 });
    expect(words(stopped).title).toBe("Moved 40 to Lake House Fridge");
    expect(resumeWords(stopped)).toBe("Move the other 17");
    const failed = move({ bottlesDone: 54, bottlesFailed: 3 });
    expect(failedWords(failed)).toBe("3 didn’t move");
    // On a list the line says it; beside the bar, the bar does.
    expect(words(failed).sub).toBe("3 didn’t move");
    expect(words(failed, { quiet: true }).sub).toBeNull();
    expect(undoName(failed)).toBe("Undo, Moved 54 to Lake House Fridge");
  });

  test("undone", () => {
    expect(
      words(
        move({
          status: "UNDONE",
          bottlesDone: 0,
          bottlesUndone: 55,
          bottlesStayed: 2,
        }),
      ),
    ).toEqual({
      title: "55 back where they were",
      sub: "2 stayed, poured or moved since",
    });
  });

  test("undone: one is it, and a Put back is finished again (YB-9)", () => {
    const undone = { status: "UNDONE", bottlesDone: 0 } as const;
    expect(words(move({ ...undone, bottlesUndone: 1 })).title).toBe(
      "1 back where it was",
    );
    expect(
      words(move({ ...undone, action: "PUT_BACK", bottlesUndone: 1021 })).title,
    ).toBe("1,021 finished again");
  });

  test("Finished and Put back have their own word", () => {
    const finish = move({
      action: "FINISH",
      bottlesTotal: 6,
      bottlesDone: 4,
      bottlesFailed: 2,
    });
    expect(words(finish, { quiet: true }).title).toBe("Finished 4");
    expect(failedWords(finish)).toBe("2 didn’t finish");
    const back = move({ action: "PUT_BACK", bottlesTotal: 4, bottlesDone: 4 });
    expect(words(back).title).toBe("Put back 4");
    expect(progressWords({ ...back, status: "RUNNING", bottlesDone: 1 })).toBe(
      "Putting back 1 of 4",
    );
  });
});

describe("Undo and the day", () => {
  test("Undo needs something in, and its day", () => {
    expect(canUndoBatch(batchOf(), NOW)).toBe(true);
    expect(canUndoBatch(batchOf({ bottlesDone: 0 }), NOW)).toBe(false);
    expect(canUndoBatch(batchOf({ undoableUntil: null }), NOW)).toBe(false);
    expect(
      canUndoBatch(batchOf({ undoableUntil: NOW.toISOString() }), NOW),
    ).toBe(false);
  });

  test("an undone one has it again only where the server says so (R-332)", () => {
    const undone = batchOf({
      status: "UNDONE",
      bottlesDone: 0,
      bottlesUndone: 398,
      bottlesStayed: 4,
    });
    expect(canUndoBatch(undone, NOW)).toBe(true);
    expect(undoName(undone)).toBe("Undo, take the 4 back out");
    expect(undoName({ ...undone, action: "MOVE" })).toBe("Undo the other 4");
    expect(canUndoBatch({ ...undone, undoableUntil: null }, NOW)).toBe(false);
    expect(canUndoBatch({ ...undone, bottlesStayed: 0 }, NOW)).toBe(false);
  });

  test("today, yesterday, then nothing", () => {
    const after = (days: number) =>
      new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);
    expect(whenWords(STARTED, after(1))).toStartWith("Yesterday, ");
    expect(whenWords(STARTED, after(3))).toBeNull();
    expect(
      keepsGoingWords(batchOf({ status: "RUNNING" }), true, after(3)),
    ).toBe("It keeps going.");
  });

  test("a batch with words of its own elsewhere has none here", () => {
    expect(hasBatchWords(batchOf({ action: "SET_DRAFTS" }))).toBe(false);
    expect(hasBatchWords(batchOf({ action: "IMPORT" }))).toBe(true);
  });
});

describe("an undo that gave up (R-328)", () => {
  test("says the undo stopped, and goes on with the undo", () => {
    const batch = batchOf({
      status: "FAILED",
      bottlesDone: 100,
      bottlesUndone: 300,
      bottlesStayed: 2,
    });
    expect(panelTitle(batch)).toBe("300 of 402 taken out");
    expect(failedWords(batch)).toBe("The undo stopped part way");
    expect(resumeWords(batch)).toBe("Undo the other 100");
    expect(words({ ...batch, action: "MOVE" })).toEqual({
      title: "300 of 402 back where they were",
      sub: "The undo stopped part way",
    });
  });

  test("nothing taken back yet: only when it was seen to be an undo", () => {
    const batch = batchOf({ status: "FAILED", bottlesFailed: 0 });
    expect(failedWords(batch)).toBeNull();
    const seen = { ...batch, undoFailed: true };
    expect(failedWords(seen)).toBe("The undo stopped part way");
    expect(resumeWords(seen)).toBe("Undo the other 402");
  });
});

describe("drinks that hold no bottle (H-181)", () => {
  const drafts = batchOf({
    action: "IMPORT",
    status: "STOPPED",
    bottlesTotal: 0,
    bottlesDone: 0,
    drinksTotal: 30,
    drinksDone: 10,
    cellars: [],
  });

  test("a stopped import of drafts alone goes on", () => {
    expect(canResumeBatch(drafts)).toBe(true);
    expect(resumeWords(drafts)).toBe("Send the rest");
    expect(canResumeBatch({ ...drafts, stuck: true })).toBe(false);
    expect(canResumeBatch({ ...drafts, drinksDone: 30 })).toBe(false);
    expect(canResumeBatch({ ...drafts, status: "RUNNING" })).toBe(false);
  });

  test("so does one whose bottles are all in, and a confirm in no cellar", () => {
    const mixed = { ...drafts, bottlesTotal: 6, bottlesDone: 6 };
    expect(canResumeBatch(mixed)).toBe(true);
    expect(resumeWords(mixed)).toBe("Send the rest");
    expect(resumeWords({ ...mixed, bottlesDone: 4 })).toBe("Add the other 2");
    const confirm = { ...drafts, action: "CONFIRM_DRAFTS" } as const;
    expect(canResumeBatch(confirm)).toBe(true);
    expect(resumeWords(confirm)).toBe("Add the rest");
  });

  test("one that gave up, or whose undo did, says so", () => {
    const failed = { ...drafts, status: "FAILED" } as const;
    expect(canResumeBatch(failed)).toBe(true);
    expect(resumeWords(failed)).toBe("Try again");
    const undo = { ...failed, undoFailed: true };
    expect(canResumeBatch(undo)).toBe(true);
    expect(resumeWords(undo)).toBe("Undo the rest");
  });

  const later = new Date(2026, 11, 22, 16, 0);

  test("drafts alone are what it says, found again anywhere (R-335)", () => {
    const made = {
      ...drafts,
      status: "COMPLETED",
      drinksDone: 30,
      draftsMade: 30,
    } as const;
    expect(panelTitle(made)).toBe("30 in To finish");
    expect(words(made)).toEqual({
      title: "30 in To finish",
      sub: "Today, 3:12 PM",
    });
    expect(canUndoBatch(made, later)).toBe(true);
    expect(undoName(made)).toBe("Undo, take the 30 back out of To finish");
    expect(canUndoBatch({ ...made, undoableUntil: null }, later)).toBe(false);

    const running = { ...drafts, status: "RUNNING" } as const;
    expect(panelTitle(running)).toBe("Sending 30 to To finish");
    expect(batchProgress(running)).toEqual({
      done: 10,
      total: 30,
      percent: 33,
    });
    expect(panelTitle({ ...made, status: "UNDOING" })).toBe(
      "Taking them back out",
    );

    const stopped = { ...drafts, draftsMade: 10 };
    expect(panelTitle(stopped)).toBe("10 in To finish");
    expect(canUndoBatch(stopped, later)).toBe(true);
    expect(resumeRetries(stopped)).toBe(true);
    expect(failedWords({ ...stopped, status: "FAILED" })).toBe(
      "20 didn’t get there",
    );
    expect(panelTitle({ ...stopped, status: "FAILED", undoFailed: true })).toBe(
      "10 in To finish",
    );
  });

  test("an import stopped before a bottle went in can take its drafts back", () => {
    const batch = { ...drafts, bottlesTotal: 6, draftsMade: 10 };
    expect(panelTitle(batch)).toBe("0 of 6 added");
    expect(canUndoBatch(batch, later)).toBe(true);
    expect(undoName(batch)).toBe("Undo, take the 10 back out of To finish");
  });

  test("an Undo says how many drafts stayed (R-338)", () => {
    const undone = {
      ...drafts,
      status: "UNDONE",
      drinksDone: 0,
      draftsMade: 0,
      draftsStayed: 0,
    } as const;
    expect(words(undone)).toEqual({
      title: "Taken out of To finish",
      sub: null,
    });
    expect(words({ ...undone, draftsStayed: 2 })).toEqual({
      title: "Taken out of To finish",
      sub: "2 stayed, changed since",
    });
    expect(words({ ...undone, draftsStayed: 30 }).title).toBe(
      "Still in To finish",
    );
    expect(
      words({
        ...undone,
        bottlesTotal: 6,
        bottlesUndone: 5,
        bottlesStayed: 1,
        draftsStayed: 2,
      }),
    ).toEqual({
      title: "5 bottles taken out",
      sub: "1 stayed, poured or moved since · 2 stayed in To finish, changed since",
    });
  });

  test("an Undo says where the ones it left are (R-389)", () => {
    const undone = {
      ...drafts,
      status: "UNDONE",
      bottlesTotal: 105,
      bottlesUndone: 105,
      draftsMade: 0,
      draftsStayed: 2,
      draftsToFinish: 0,
      stayedDraftCellars: [{ cellar: HOME, bottles: 5 }],
    } as const;
    expect(words(undone)).toEqual({
      title: "105 bottles taken out",
      sub: "5 bottles stayed in Home Cellar",
    });
    expect(words({ ...undone, draftsStayed: 3, draftsToFinish: 1 }).sub).toBe(
      "5 bottles stayed in Home Cellar · 1 stayed in To finish, changed since",
    );
    expect(
      words({
        ...undone,
        stayedDraftCellars: [
          { cellar: HOME, bottles: 5 },
          { cellar: LAKE, bottles: 1 },
        ],
      }).sub,
    ).toBe("6 bottles stayed in 2 cellars");
    // Drunk since: there is nothing left to say where it is.
    expect(words({ ...undone, stayedDraftCellars: [] }).sub).toBeNull();
    expect(
      words({
        ...undone,
        bottlesTotal: 0,
        bottlesUndone: 0,
        draftsStayed: drafts.drinksTotal,
      }),
    ).toEqual({
      title: "Nothing taken out",
      sub: "5 bottles stayed in Home Cellar",
    });
  });

  test("an action that makes none counts its bottles alone", () => {
    const move = { ...drafts, action: "MOVE" } as const;
    expect(canResumeBatch(move)).toBe(false);
  });
});

describe("nothing to do, and nothing left that can succeed", () => {
  test("all skipped: they were there already (R-329)", () => {
    const batch = batchOf({
      action: "MOVE",
      bottlesTotal: 12,
      bottlesDone: 0,
      bottlesSkipped: 12,
      cellars: [],
    });
    expect(words(batch, { quiet: true })).toEqual({
      title: "12 already there",
      sub: null,
    });
    expect(words({ ...batch, action: "FINISH" }).title).toBe(
      "12 already finished",
    );
  });

  test("R-431: drafts that all went another way are not said to be in", () => {
    const batch = batchOf({
      action: "CONFIRM_DRAFTS",
      bottlesTotal: 6,
      bottlesDone: 0,
      bottlesSkipped: 6,
      cellars: [],
    });
    expect(words(batch).title).toBe("Nothing left to add");
    expect(panelTitle(batch)).toBe("Nothing left to add");
  });

  test("a retry that changed nothing says why, and isn't offered (R-330)", () => {
    const batch = batchOf({
      action: "MOVE",
      bottlesTotal: 3,
      bottlesDone: 2,
      bottlesFailed: 1,
    });
    expect(canResumeBatch(batch)).toBe(true);
    const stuck = { ...batch, stuck: true };
    expect(canResumeBatch(stuck)).toBe(false);
    expect(failedWords(stuck)).toBe("1 didn’t move, no longer there");
  });
});
