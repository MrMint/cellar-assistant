/**
 * The API reuses its connections to its sidecar. Why, and what was measured:
 * `SIDECAR_CALLS_AT_ONCE` in `sidecar-slots.ts`.
 *
 * A real server and the runtime's own `fetch`: the subject is what its
 * connection pool does.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  CellarActorDescriptor,
  ItemActorDescriptor,
  ItemOnboardingActorDescriptor,
} from "@cellar-assistant/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDECAR_CALLS_AT_ONCE } from "./sidecar-slots.ts";

const ctx = { viewerId: "u1", kind: "user", requestId: "r" } as never;

let server: Server | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  server?.closeAllConnections();
  await new Promise((resolve) => server?.close(resolve) ?? resolve(null));
  server = undefined;
});

/** A sidecar that answers after `ms`, and `invokeActor` pointed at it. */
const sidecar = async (ms: number | ((path: string) => number)) => {
  const seen = { connections: 0, open: 0, most: 0 };
  server = createServer((request, response) => {
    seen.open += 1;
    seen.most = Math.max(seen.most, seen.open);
    request.resume();
    setTimeout(
      () => {
        seen.open -= 1;
        response.end("null");
      },
      typeof ms === "number" ? ms : ms(request.url ?? ""),
    );
  });
  server.on("connection", () => {
    seen.connections += 1;
  });
  await new Promise<void>((resolve) =>
    server?.listen(0, "127.0.0.1", () => resolve()),
  );
  vi.resetModules();
  vi.stubEnv("DAPR_HTTP_PORT", String((server.address() as AddressInfo).port));
  const { invokeActor } = await import("./dapr.ts");
  return { seen, invokeActor };
};

describe("the API's connections to its sidecar", () => {
  it("are reused through a page of a thousand bottles", async () => {
    const { seen, invokeActor } = await sidecar(2);
    const page = () =>
      Promise.all(
        Array.from({ length: 1_000 }, (_, i) =>
          invokeActor(ItemActorDescriptor, `WINE:${i}`, "get", ctx),
        ),
      );
    await page();
    await page();
    expect(seen.most).toBeLessThanOrEqual(SIDECAR_CALLS_AT_ONCE);
    expect(seen.connections).toBeLessThanOrEqual(SIDECAR_CALLS_AT_ONCE);
  });

  it("leave a quick call free of the slow ones a person waits on", async () => {
    const { invokeActor } = await sidecar((path) =>
      path.includes("ItemOnboardingActor") ? 1_000 : 0,
    );
    let slowDone = false;
    const slow = Promise.all(
      Array.from({ length: SIDECAR_CALLS_AT_ONCE }, (_, i) =>
        invokeActor(
          ItemOnboardingActorDescriptor,
          `o${i}`,
          "start",
          ctx,
          {} as never,
        ),
      ),
    ).then(() => {
      slowDone = true;
    });
    await invokeActor(CellarActorDescriptor, "c1", "get", ctx);
    expect(slowDone).toBe(false);
    await slow;
  });
});
