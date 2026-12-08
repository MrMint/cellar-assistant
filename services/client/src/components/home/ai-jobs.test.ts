/**
 * The AI job tray, inbox and toasts (X10): one table of words, N07's typed
 * outcomes for failures, and toasts only for work seen running.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createAiJobStore } from "./ai-job-store";
import {
  type AiJob,
  aiJobHref,
  anyRunning,
  isWatchedAt,
  readyLine,
  runningLine,
  settledSince,
  snapshotOf,
  toastFor,
} from "./ai-jobs";

const job = (overrides: Partial<AiJob>): AiJob => ({
  __typename: "AiJob",
  id: "MENU_SCAN:s1",
  kind: "MENU_SCAN",
  status: "RUNNING",
  subjectId: "s1",
  itemType: null,
  placeId: null,
  placeName: null,
  count: null,
  tierListName: null,
  recipeId: null,
  recipeName: null,
  startedAt: "2026-10-09T12:00:00.000Z",
  finishedAt: null,
  failureCode: null,
  failureReason: null,
  retryAt: null,
  ...overrides,
});

describe("words", () => {
  test("each kind says what it is reading, and what is ready", () => {
    assert.equal(
      runningLine(job({ placeName: "Cork & Barrel" })),
      "Reading the menu at Cork & Barrel",
    );
    assert.equal(
      runningLine(job({ kind: "LABEL_READ", itemType: "WINE" })),
      "Reading your wine label",
    );
    assert.equal(
      readyLine(job({ kind: "LABEL_READ", itemType: "SAKE", status: "READY" })),
      "Your sake label is read",
    );
    assert.equal(
      readyLine(
        job({
          kind: "TIER_LIST_INSIGHTS",
          status: "READY",
          tierListName: "Reds, ranked",
        }),
      ),
      "New insights on Reds, ranked",
    );
  });

  test("each kind deep-links to where it is finished", () => {
    assert.equal(
      aiJobHref(job({ kind: "LABEL_READ", subjectId: "o1", itemType: "WINE" })),
      "/add?draft=o1&type=WINE",
    );
    assert.equal(aiJobHref(job({})), "/map/scans/s1");
    assert.equal(
      aiJobHref(job({ kind: "RECIPE_PHOTO", status: "READY", recipeId: "r1" })),
      "/recipes/r1/edit",
    );
    assert.equal(aiJobHref(job({ kind: "RECIPE_PHOTO" })), null);
    assert.equal(
      aiJobHref(job({ kind: "TIER_LIST_INSIGHTS", subjectId: "t1" })),
      "/tier-lists/t1",
    );
  });
});

describe("toastFor", () => {
  test("a read label says so in one line, with View (HOM-12, Landing ai-busy)", () => {
    const toast = toastFor(
      job({
        kind: "LABEL_READ",
        status: "READY",
        subjectId: "o1",
        itemType: "WINE",
      }),
    );
    assert.equal(toast?.message, "Your wine label is read");
    assert.equal(toast?.description, null);
    assert.equal(toast?.actionLabel, "View");
    assert.equal(toast?.href, "/add?draft=o1&type=WINE");
  });

  test("a read menu offers to open it", () => {
    const toast = toastFor(
      job({ status: "READY", placeName: "Cork & Barrel", count: 8 }),
    );
    assert.deepEqual(toast, {
      message: "The menu at Cork & Barrel is read",
      description: "8 lines read",
      href: "/map/scans/s1",
      actionLabel: "Open",
      tone: "success",
    });
  });

  test("a limit is worded by N07, calmly, with no retry", () => {
    const toast = toastFor(
      job({
        status: "FAILED",
        failureCode: "BUDGET_EXCEEDED",
        failureReason: "USER_CAP",
      }),
    );
    assert.equal(toast?.tone, undefined);
    assert.equal(toast?.actionLabel, "Open");
    assert.match(toast?.description ?? "", /try again/i);
  });

  test("an unclassified failure can be tried again", () => {
    const toast = toastFor(job({ status: "FAILED" }));
    assert.equal(toast?.tone, "error");
    assert.equal(toast?.actionLabel, "Try again");
  });

  test("nothing while running", () => {
    assert.equal(toastFor(job({})), null);
  });
});

describe("isWatchedAt", () => {
  test("no toast where the screen already says it", () => {
    const scan = job({ status: "READY", placeId: "p1" });
    assert.equal(isWatchedAt(scan, "/map/scans/s1"), true);
    assert.equal(isWatchedAt(scan, "/places/p1"), true);
    assert.equal(isWatchedAt(scan, "/"), false);
    const recipe = job({
      kind: "RECIPE_PHOTO",
      status: "READY",
      recipeId: "r1",
    });
    assert.equal(isWatchedAt(recipe, "/recipes/new"), true);
    assert.equal(isWatchedAt(recipe, "/cellars"), false);
    // HOM-12: a label read is the add flow's while you are in it, and To
    // finish lists it; on Home the toast says it is read.
    assert.equal(isWatchedAt(job({ kind: "LABEL_READ" }), "/add"), true);
    assert.equal(isWatchedAt(job({ kind: "LABEL_READ" }), "/to-finish"), true);
    assert.equal(isWatchedAt(job({ kind: "LABEL_READ" }), "/"), false);
  });
});

describe("settledSince", () => {
  test("only work seen running, now settled", () => {
    const before = snapshotOf([
      job({ id: "a", status: "RUNNING" }),
      job({ id: "b", status: "RUNNING" }),
      job({ id: "c", status: "READY" }),
    ]);
    const now = [
      job({ id: "a", status: "READY" }),
      job({ id: "b", status: "RUNNING" }),
      job({ id: "c", status: "READY" }),
      job({ id: "d", status: "FAILED" }),
    ];
    assert.deepEqual(
      settledSince(before, now).map((j) => j.id),
      ["a"],
    );
    assert.equal(anyRunning(now), true);
    assert.equal(anyRunning([job({ status: "READY" })]), false);
  });
});

describe("aiJobStore", () => {
  test("a kick before anyone listens is held for the first listener", () => {
    const store = createAiJobStore();
    store.kick();
    let kicks = 0;
    const stop = store.listen(() => {
      kicks += 1;
    });
    assert.equal(kicks, 1);
    store.kick();
    assert.equal(kicks, 2);
    stop();
    store.kick();
    assert.equal(kicks, 2);
  });

  test("a fresh kick (Home's own read) says so, so the first poll can wait", () => {
    const store = createAiJobStore();
    const seen: boolean[] = [];
    store.listen(({ fresh }) => {
      seen.push(fresh);
    });
    store.kick({ fresh: true });
    store.kick();
    assert.deepEqual(seen, [true, false]);
  });

  test("held kicks are fresh only if every one was", () => {
    const fresh = createAiJobStore();
    fresh.kick({ fresh: true });
    let first: boolean | null = null;
    fresh.listen((kick) => {
      first ??= kick.fresh;
    });
    assert.equal(first, true);

    const mixed = createAiJobStore();
    mixed.kick({ fresh: true });
    mixed.kick();
    let held: boolean | null = null;
    mixed.listen((kick) => {
      held ??= kick.fresh;
    });
    assert.equal(held, false);
  });

  test("publishing tells every subscriber", () => {
    const store = createAiJobStore();
    let told = 0;
    store.subscribe(() => {
      told += 1;
    });
    assert.equal(store.getSnapshot(), null);
    store.publish([job({})]);
    assert.equal(told, 1);
    assert.equal(store.getSnapshot()?.length, 1);
  });

  test("reset (sign-out) forgets the jobs and a held kick", () => {
    const store = createAiJobStore();
    store.publish([job({})]);
    store.kick();
    store.reset();
    assert.equal(store.getSnapshot(), null);
    let kicks = 0;
    store.listen(() => {
      kicks += 1;
    });
    assert.equal(kicks, 0);
  });
});
