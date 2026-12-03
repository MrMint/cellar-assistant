import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createStreamPool, type PoolableStream } from "./stream-pool.ts";

const fakeStream = () => {
  let readyState = "live";
  let stops = 0;
  const stream: PoolableStream = {
    getTracks: () => [
      {
        get readyState() {
          return readyState;
        },
        stop: () => {
          stops += 1;
          readyState = "ended";
        },
      },
    ],
  };
  return {
    stream,
    stops: () => stops,
    end: () => {
      readyState = "ended";
    },
  };
};

/** Timers run by hand. */
const manualTimers = () => {
  let pending: (() => void) | null = null;
  return {
    timers: {
      set: (run: () => void) => {
        pending = run;
        return 1;
      },
      clear: () => {
        pending = null;
      },
    },
    fire: () => {
      const run = pending;
      pending = null;
      run?.();
    },
    pending: () => pending !== null,
  };
};

describe("stream pool", () => {
  test("a parked stream is taken by the next camera, torch and all", () => {
    const clock = manualTimers();
    const pool = createStreamPool({ timers: clock.timers });
    const camera = fakeStream();
    pool.park({ stream: camera.stream, torch: true, key: "k" });
    const taken = pool.take("k");
    assert.equal(taken?.stream, camera.stream);
    assert.equal(taken?.torch, true);
    assert.equal(camera.stops(), 0);
    assert.equal(clock.pending(), false, "a taken stream has no stop timer");
    assert.equal(pool.take("k"), null, "taken once");
  });

  test("a parked stream nobody takes is stopped after the grace", () => {
    const clock = manualTimers();
    const pool = createStreamPool({ timers: clock.timers });
    const camera = fakeStream();
    pool.park({ stream: camera.stream, torch: false, key: "k" });
    clock.fire();
    assert.equal(camera.stops(), 1);
    assert.equal(pool.take("k"), null);
  });

  test("an ended stream is not handed out", () => {
    const pool = createStreamPool({ timers: manualTimers().timers });
    const camera = fakeStream();
    pool.park({ stream: camera.stream, torch: false, key: "k" });
    camera.end();
    assert.equal(pool.take("k"), null);
  });

  test("closing stops what is parked; parking into a closed pool stops it", () => {
    const pool = createStreamPool({ timers: manualTimers().timers });
    const first = fakeStream();
    pool.park({ stream: first.stream, torch: false, key: "k" });
    pool.close();
    assert.equal(first.stops(), 1);
    const late = fakeStream();
    pool.park({ stream: late.stream, torch: false, key: "k" });
    assert.equal(
      late.stops(),
      1,
      "leaving Add: the last camera's stream stops",
    );
    pool.open();
    const again = fakeStream();
    pool.park({ stream: again.stream, torch: false, key: "k" });
    assert.equal(pool.take("k")?.stream, again.stream);
  });

  test("a camera asking for something else (another lens) stops it", () => {
    const pool = createStreamPool({ timers: manualTimers().timers });
    const wide = fakeStream();
    pool.park({ stream: wide.stream, torch: false, key: "wide" });
    assert.equal(pool.take("tele"), null);
    assert.equal(wide.stops(), 1);
  });

  test("parking a second stream stops the first", () => {
    const pool = createStreamPool({ timers: manualTimers().timers });
    const first = fakeStream();
    const second = fakeStream();
    pool.park({ stream: first.stream, torch: false, key: "k" });
    pool.park({ stream: second.stream, torch: false, key: "k" });
    assert.equal(first.stops(), 1);
    assert.equal(pool.take("k")?.stream, second.stream);
  });
});
