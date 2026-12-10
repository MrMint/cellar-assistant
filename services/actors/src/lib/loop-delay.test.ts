/**
 * `host.loop_delay`: the actor host's event-loop delay, from
 * `perf_hooks.monitorEventLoopDelay`, which must exist and measure under the
 * runtime the host runs on (Bun), not only Node.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { startLoopDelayReport } from "./loop-delay.ts";

type LoopDelay = {
  "host.loop_p50_ms": number;
  "host.loop_p99_ms": number;
  "host.loop_max_ms": number;
};

const reports = (spy: { mock: { calls: unknown[][] } }): LoopDelay[] =>
  spy.mock.calls
    .map((c) => String(c[0]))
    .filter((line) => line.startsWith("[host.loop_delay]"))
    .map((line) => JSON.parse(line.slice(line.indexOf("{"))) as LoopDelay);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const block = (ms: number): void => {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Hold the loop.
  }
};

let stop: (() => void) | undefined;

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.restoreAllMocks();
});

describe("startLoopDelayReport", () => {
  it("reports a blocked loop's delay once per interval", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    stop = startLoopDelayReport(150);
    await sleep(40);
    block(60);
    await sleep(200);

    const [first] = reports(log);
    expect(first).toBeDefined();
    expect(first?.["host.loop_max_ms"]).toBeGreaterThanOrEqual(40);
    expect(first?.["host.loop_p99_ms"]).toBeLessThanOrEqual(
      first?.["host.loop_max_ms"] ?? 0,
    );
  });

  it("never reports a percentile above the max (bucket edges round up)", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    stop = startLoopDelayReport(60);
    for (let i = 0; i < 4; i += 1) {
      await sleep(5);
      block(23 + i * 7);
    }
    await sleep(120);
    const all = reports(log);
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) {
      expect(r["host.loop_p50_ms"]).toBeLessThanOrEqual(r["host.loop_p99_ms"]);
      expect(r["host.loop_p99_ms"]).toBeLessThanOrEqual(r["host.loop_max_ms"]);
    }
  });

  it("stops reporting once stopped", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    startLoopDelayReport(30)();
    await sleep(100);
    expect(reports(log)).toEqual([]);
  });
});
