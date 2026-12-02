// Suite for shot-cache.ts (ported from node-red-config tools/review-harness/shot-cache.test.mjs):
// keys move with their inputs, the store round-trips and prunes, and the words say what was reused.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  ageWords,
  frameKey,
  openCache,
  pairKey,
  reuseDecision,
  routeKey,
  takenWords,
} from "./shot-cache.ts";

describe("keys", () => {
  const frame = { board: "b", step: "Full", theme: "light", render: "h" };
  it("a frame key moves with the board, step, theme, props and harness", () => {
    const k = frameKey(frame);
    assert.equal(frameKey({ ...frame }), k);
    for (const change of [
      { board: "b2" },
      { step: "Empty" },
      { theme: "dark" },
      { render: "h2" },
      { props: { tray: "open" } },
      { scale: 1 },
    ]) {
      assert.notEqual(
        frameKey({ ...frame, ...change }),
        k,
        JSON.stringify(change),
      );
    }
  });
  it("a route key moves with what reaches the page, and `writes` only when set", () => {
    const step = {
      route: "/",
      viewport: "phone",
      fixture: "a",
      setup: ["tap A"],
    };
    const inputs = { source: "s", harness: "h" };
    const k = routeKey({ step, theme: "light", inputs });
    assert.notEqual(
      routeKey({ step: { ...step, setup: [] }, theme: "light", inputs }),
      k,
    );
    assert.notEqual(
      routeKey({ step: { ...step, writes: true }, theme: "light", inputs }),
      k,
    );
    assert.notEqual(
      routeKey({ step, theme: "light", inputs: { ...inputs, source: "s2" } }),
      k,
    );
    assert.notEqual(
      pairKey({ rows: [{ left: "a", right: "b" }], width: 390 }),
      pairKey({ rows: [{ left: "a", right: "b" }], width: 1280 }),
    );
  });
  it("decides reuse", () => {
    assert.deepEqual(reuseDecision(null), { reuse: false, why: "new" });
    assert.deepEqual(reuseDecision(null, { seenBefore: true }), {
      reuse: false,
      why: "changed",
    });
    assert.deepEqual(reuseDecision({ status: "failed" }), {
      reuse: false,
      why: "failed last run",
    });
    assert.deepEqual(reuseDecision({ status: "shot", png: false }), {
      reuse: false,
      why: "missing",
    });
    assert.deepEqual(
      reuseDecision({ status: "shot", png: true }, { fresh: true }),
      { reuse: false, why: "--fresh" },
    );
    assert.deepEqual(
      reuseDecision(
        { status: "shot", png: true },
        { uncacheable: "no fixture" },
      ),
      { reuse: false, why: "no fixture" },
    );
    assert.deepEqual(reuseDecision({ status: "shot", png: true }), {
      reuse: true,
    });
  });
});

describe("store", () => {
  it("puts, gets, copies out, remembers and prunes", () => {
    const dir = mkdtempSync(join(tmpdir(), "shot-cache-"));
    const cache = openCache(dir);
    const png = join(dir, "in.png");
    writeFileSync(png, "picture");
    cache.put("frames", "k1", { status: "shot", outline: [] }, png);
    const got = cache.get("frames", "k1");
    assert.equal(got?.status, "shot");
    assert.equal(got?.png, true);
    const out = join(dir, "out", "x.png");
    cache.copyOut("frames", "k1", out);
    assert.equal(readFileSync(out, "utf8"), "picture");
    cache.put("routes", "k2", { status: "failed" });
    assert.equal(cache.get("routes", "k2")?.png, false);
    assert.equal(cache.get("pairs", "none"), null);
    cache.remember("step|light", "k1");
    assert.equal(openCache(dir).lastKey("step|light"), "k1");
    const old = new Date(Date.now() - 8 * 86_400_000);
    utimesSync(join(dir, "frames", "k1.png"), old, old);
    cache.prune();
    assert.equal(existsSync(join(dir, "frames", "k1.png")), false);
    assert.equal(existsSync(join(dir, "routes", "k2.json")), true);
  });
});

describe("words", () => {
  it("says how a step was taken", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    assert.equal(ageWords(now - 14 * 60_000, now), "14 min");
    assert.equal(ageWords(now - 3 * 3_600_000, now), "3 h");
    assert.equal(takenWords([], now), "not shot");
    assert.equal(takenWords([{ status: "shot", theme: "light" }], now), "shot");
    const at = new Date(now - 14 * 60_000).toISOString();
    assert.equal(
      takenWords(
        [{ status: "shot", theme: "light", reused: true, shotAt: at }],
        now,
      ),
      "reused, shot 14 min ago",
    );
    assert.equal(
      takenWords(
        [
          { status: "shot", theme: "light", reused: true, shotAt: at },
          { status: "shot", theme: "dark" },
        ],
        now,
      ),
      "light reused (14 min ago), dark shot",
    );
  });
});
