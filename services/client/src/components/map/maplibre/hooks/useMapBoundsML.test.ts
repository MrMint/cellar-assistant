/** F-22 (W-P11): the chips read the settled box within 300 ms of the map. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MapBounds } from "../../types";
import { BOUNDS_SETTLE_MS, boundsSettler } from "./useMapBoundsML";

const box = (north: number): MapBounds => ({
  north,
  south: 0,
  east: 1,
  west: 0,
});

/** A clock the test moves by hand. */
function fakeTimers() {
  let now = 0;
  let next = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  return {
    set: (run: () => void, ms: number) => {
      next += 1;
      due.set(next, { at: now + ms, run });
      return next;
    },
    clear: (handle: unknown) => {
      due.delete(handle as number);
    },
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...due]) {
        if (t.at <= now) {
          due.delete(id);
          t.run();
        }
      }
    },
  };
}

describe("boundsSettler", () => {
  test("the box settles within 300 ms of the map coming to rest", () => {
    assert.ok(BOUNDS_SETTLE_MS <= 300);
    const timers = fakeTimers();
    const got: MapBounds[] = [];
    const settler = boundsSettler((b) => got.push(b), timers);
    settler.push(box(1));
    timers.advance(300);
    assert.deepEqual(got, [box(1)]);
  });

  test("one settled box per run of moves (one In view chain, FR-3)", () => {
    const timers = fakeTimers();
    const got: MapBounds[] = [];
    const settler = boundsSettler((b) => got.push(b), timers);
    settler.push(box(1));
    timers.advance(100);
    settler.push(box(2));
    timers.advance(100);
    settler.push(box(3));
    timers.advance(BOUNDS_SETTLE_MS);
    assert.deepEqual(got, [box(3)]);
  });

  test("cancel drops a box still waiting", () => {
    const timers = fakeTimers();
    const got: MapBounds[] = [];
    const settler = boundsSettler((b) => got.push(b), timers);
    settler.push(box(1));
    settler.cancel();
    timers.advance(1000);
    assert.deepEqual(got, []);
  });
});
