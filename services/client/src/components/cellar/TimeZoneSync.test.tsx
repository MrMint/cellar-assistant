/**
 * The zone cookie the server cuts days by (R-352): written on every visit, and
 * a diary drawn in another zone is drawn again, once.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let refreshes = 0;
const router = {
  refresh: () => {
    refreshes += 1;
  },
};
mock.module("next/navigation", () => ({ useRouter: () => router }));
let zone = "America/Los_Angeles";
const real = await import("@/lib/time-zone/client");
mock.module("@/lib/time-zone/client", () => ({
  ...real,
  browserTimeZone: () => zone,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { TimeZoneSync } = await import("./TimeZoneSync");

let root: ReturnType<typeof createRoot>;
const visit = async (path: string) => {
  window.history.replaceState(null, "", path);
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<TimeZoneSync />));
};

beforeEach(() => {
  refreshes = 0;
  zone = "America/Los_Angeles";
  document.cookie = "ca-tz=; path=/; max-age=0";
});
afterEach(() => act(() => root.unmount()));

describe("TimeZoneSync", () => {
  test("the first visit writes the cookie; Home is not drawn again", async () => {
    await visit("/");
    assert.equal(real.timeZoneCookie(), "America/Los_Angeles");
    assert.equal(refreshes, 0);
  });

  test("a diary cut in another zone is drawn again; in the right one not", async () => {
    await visit("/cellars/all?status=finished");
    assert.equal(refreshes, 1);
    await act(async () => root.unmount());
    await visit("/cellars/c1/items?status=finished");
    assert.equal(refreshes, 1);
  });

  test("back in view after a flight, the new zone is told", async () => {
    await visit("/");
    zone = "Europe/Paris";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.equal(real.timeZoneCookie(), "Europe/Paris");
  });

  test("the signed-in layout mounts it", () => {
    assert.match(
      readFileSync(
        new URL("../../app/(authenticated)/layout.tsx", import.meta.url),
        "utf8",
      ),
      /<TimeZoneSync \/>/,
    );
  });
});
