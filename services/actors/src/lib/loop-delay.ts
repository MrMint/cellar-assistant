/**
 * Event-loop delay of the actor host, reported once a minute as the
 * `host.loop_delay` event. One Bun/Node process serves every actor turn
 * (reentrancy is off, but turns of *different* ids interleave on the one loop),
 * so a burst of N parallel calls queues behind the loop: this is the number
 * that says how long a ready turn waited for the CPU, which the actors-dapr
 * and api-dapr spans cannot see.
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import { emit } from "./telemetry.ts";

const NS_PER_MS = 1e6;

export const startLoopDelayReport = (intervalMs = 60_000): (() => void) => {
  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();
  const timer = setInterval(() => {
    // Skip an idle minute: the histogram is all resolution-floor noise then.
    if (histogram.count > 0) {
      // percentile() answers a bucket's upper edge, which can sit above the
      // exact max; a p99 above the max is not a real reading, so cap it.
      const max = histogram.max;
      const at = (p: number) => Math.min(histogram.percentile(p), max);
      emit({
        name: "host.loop_delay",
        severity: "INFO",
        message: "actor host event-loop delay over the last interval",
        attributes: {
          "host.loop_p50_ms": Math.round(at(50) / NS_PER_MS),
          "host.loop_p99_ms": Math.round(at(99) / NS_PER_MS),
          "host.loop_max_ms": Math.round(max / NS_PER_MS),
        },
      });
    }
    histogram.reset();
  }, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    histogram.disable();
  };
};
