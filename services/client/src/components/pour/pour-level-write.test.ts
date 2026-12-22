/**
 * VC-3: a pour takes its amount off the level the bottle is at when the write
 * lands. A bottle here refuses a write that names another level, as the
 * server does; two pours on it are two sessions or two co-owners.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ApiFailure } from "@/lib/api/result";
import {
  giveBack,
  giveBackProblem,
  type LevelDeps,
  levelProblem,
  type PourOutcome,
  pourFrom,
  startPour,
} from "./pour-level-write";

const failure = (
  code: ApiFailure["code"],
  reason: ApiFailure["reason"] = null,
): ApiFailure => ({
  __typename: "x",
  code,
  reason,
  retryAt: null,
  message: "",
});

const bottleAt = (level: number, openAt: string | null = "t0") => {
  const state = {
    level,
    openAt,
    emptyAt: null as string | null,
    writes: 0,
    /** Lose the next answer, after or before the write lands. */
    lose: null as "after" | "before" | null,
    /** Runs before each write: somebody else's. */
    before: () => {},
  };
  const now = () => ({
    percentageRemaining: state.level,
    openAt: state.openAt,
    emptyAt: state.emptyAt,
  });
  const deps: LevelDeps = {
    write: async (input) => {
      state.writes += 1;
      state.before();
      const lose = state.lose;
      state.lose = null;
      if (lose === "before") return { ok: false, error: failure("TRANSPORT") };
      if (state.emptyAt !== null) {
        return { ok: false, error: failure("CONFLICT", "BOTTLE_FINISHED") };
      }
      if (input.expectedPercentage !== state.level) {
        return { ok: false, error: failure("CONFLICT", "LEVEL_CHANGED") };
      }
      state.level = input.percentageRemaining;
      if (input.openAt === null) state.openAt = null;
      else state.openAt ??= input.openAt ?? null;
      if (lose === "after") return { ok: false, error: failure("TRANSPORT") };
      return { ok: true, data: now() };
    },
    read: async () => ({ ok: true, data: now() }),
  };
  return { state, deps };
};

const taken = (outcome: PourOutcome) => {
  assert.ok(outcome.ok);
  return outcome.taken;
};
const progressOf = (outcome: PourOutcome) => {
  assert.ok(!outcome.ok);
  return outcome.progress;
};
const glass = { amount: 20 };

describe("pourFrom", () => {
  test("two sessions from 100% leave 60%, though both wanted 80", async () => {
    const { state, deps } = bottleAt(100);
    await pourFrom(deps, glass, startPour(100));
    const second = await pourFrom(deps, glass, startPour(100));
    assert.equal(taken(second), 20);
    assert.equal(state.level, 60);
  });

  test("a retry after a lost answer that landed takes nothing more", async () => {
    const { state, deps } = bottleAt(100);
    state.lose = "after";
    const lost = await pourFrom(deps, glass, startPour(100));
    assert.equal(state.level, 80);
    const again = await pourFrom(deps, glass, progressOf(lost));
    assert.equal(taken(again), 20);
    assert.equal(state.level, 80);
  });

  test("a retry after a write that never landed takes it once", async () => {
    const { state, deps } = bottleAt(100);
    state.lose = "before";
    const lost = await pourFrom(deps, glass, startPour(100));
    await pourFrom(deps, glass, progressOf(lost));
    assert.equal(state.level, 80);
  });

  test("a bigger amount picked after a lost answer takes only the rest", async () => {
    const { state, deps } = bottleAt(100);
    state.lose = "after";
    const lost = await pourFrom(deps, glass, startPour(100));
    const again = await pourFrom(deps, { amount: 50 }, progressOf(lost));
    assert.equal(taken(again), 50);
    assert.equal(state.level, 50);
  });

  test("less in the bottle than the amount: it takes what there is", async () => {
    const { state, deps } = bottleAt(10);
    assert.equal(taken(await pourFrom(deps, glass, startPour(100))), 10);
    assert.equal(state.level, 0);
  });

  test("a second conflict stops, and says so", async () => {
    const { state, deps } = bottleAt(100);
    state.before = () => {
      state.level -= 1;
    };
    const outcome = await pourFrom(deps, glass, startPour(100));
    assert.ok(!outcome.ok);
    assert.equal(state.writes, 2, "one resend, no loop");
    assert.match(levelProblem(outcome.error).words, /The level didn’t save/);
  });

  test("finished since: nothing is written", async () => {
    const { state, deps } = bottleAt(0);
    state.emptyAt = "t9";
    const outcome = await pourFrom(deps, glass, startPour(100));
    assert.ok(!outcome.ok);
    assert.equal(levelProblem(outcome.error).final, true);
    assert.equal(state.level, 0);
  });
});

describe("giveBack", () => {
  test("nothing poured since: the exact earlier state, sealed again", async () => {
    const { state, deps } = bottleAt(80);
    await giveBack(deps, { taken: 20, left: 80, sealed: true });
    assert.deepEqual([state.level, state.openAt], [100, null]);
  });

  test("the other pour stays, and the bottle stays open", async () => {
    const { state, deps } = bottleAt(60);
    await giveBack(deps, { taken: 20, left: 80, sealed: true });
    assert.deepEqual([state.level, state.openAt], [80, "t0"]);
  });

  test("finished since, even at the level the pour left: refused, in words", async () => {
    const { state, deps } = bottleAt(0);
    state.emptyAt = "t9";
    const back = await giveBack(deps, { taken: 20, left: 0, sealed: false });
    assert.ok(!back.ok);
    assert.equal(state.level, 0);
    assert.match(giveBackProblem(back.error), /was finished since/);
    assert.match(giveBackProblem(failure("NOT_FOUND")), /isn’t in the cellar/);
  });
});
