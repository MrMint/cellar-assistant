/** The slots themselves. That connections are reused: `dapr-connections.test.ts`. */
import { describe, expect, it } from "vitest";
import { inSidecarSlot, SIDECAR_CALLS_AT_ONCE } from "./sidecar-slots.ts";

/** Takes every slot; the answer frees them. */
const fill = (): (() => Promise<unknown>) => {
  let free = (): void => {};
  const held = new Promise<void>((resolve) => {
    free = resolve;
  });
  const calls = Array.from({ length: SIDECAR_CALLS_AT_ONCE }, () =>
    inSidecarSlot(1_000, () => held),
  );
  return () => {
    free();
    return Promise.all(calls);
  };
};

describe("inSidecarSlot", () => {
  it("times a call out while it waits, and keeps no slot for it", async () => {
    const free = fill();
    let ran = false;
    await expect(
      inSidecarSlot(20, async () => {
        ran = true;
      }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
    await free();
    expect(ran).toBe(false);
    // Every slot is free again: all of them can be held at once.
    await fill()();
  });

  it("gives the call what is left of its time", async () => {
    const free = fill();
    const left = inSidecarSlot(1_000, async (timeoutMs) => timeoutMs);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await free();
    expect(await left).toBeLessThanOrEqual(950);
  });

  it("frees the slot of a call that failed", async () => {
    await Promise.allSettled(
      Array.from({ length: SIDECAR_CALLS_AT_ONCE * 2 }, () =>
        inSidecarSlot(1_000, () => Promise.reject(new Error("no"))),
      ),
    );
    expect(await inSidecarSlot(1_000, async () => "ran")).toBe("ran");
  });

  it("runs them first come, first served", async () => {
    const free = fill();
    const ran: number[] = [];
    const calls = [1, 2, 3].map((n) =>
      inSidecarSlot(1_000, async () => {
        ran.push(n);
      }),
    );
    await free();
    await Promise.all(calls);
    expect(ran).toEqual([1, 2, 3]);
  });
});
