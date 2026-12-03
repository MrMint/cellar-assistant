/**
 * The perf events the actor host emits through `telemetry.ts`:
 * `actor.activated` from `ActorBase.onActivate` (one per activation, with the
 * actor type and its load cost). `host.loop_delay` is `loop-delay.test.ts`.
 */
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActorBase } from "./actor-base.ts";
import type { DbOrTx } from "./db.ts";

const LOAD_MS = 30;

class SlowLoadActor extends ActorBase {
  static readonly category = "entity" as const;
  loads = 0;
  protected override async load(): Promise<void> {
    this.loads += 1;
    await new Promise((r) => setTimeout(r, LOAD_MS));
  }
}

class FailingLoadActor extends ActorBase {
  static readonly category = "entity" as const;
  protected override async load(): Promise<void> {
    throw new Error("row vanished");
  }
}

const make = <T extends ActorBase>(
  Actor: new (client: DaprClient, id: ActorId, db: DbOrTx) => T,
): T =>
  new Actor(
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId("k1"),
    {} as DbOrTx,
  );

const linesFor = (spy: { mock: { calls: unknown[][] } }, name: string) =>
  spy.mock.calls
    .map((c) => String(c[0]))
    .filter((line) => line.startsWith(`[${name}]`))
    .map((line) => JSON.parse(line.slice(line.indexOf("{"))) as object);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("actor.activated", () => {
  it("emits one line per activation with the type and its load time", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const actor = make(SlowLoadActor);
    await actor.onActivate();

    expect(actor.loads).toBe(1);
    const lines = linesFor(log, "actor.activated");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ "actor.type": "SlowLoadActor" });
    expect(
      (lines[0] as { "actor.load_ms": number })["actor.load_ms"],
    ).toBeGreaterThanOrEqual(LOAD_MS - 2);
  });

  it("emits nothing for an activation whose load throws", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(make(FailingLoadActor).onActivate()).rejects.toThrow(
      "row vanished",
    );
    expect(linesFor(log, "actor.activated")).toEqual([]);
  });
});
