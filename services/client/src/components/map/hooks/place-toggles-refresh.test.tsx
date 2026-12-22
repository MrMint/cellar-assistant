/**
 * R-51, for a place's own toggles: Favorites and Want to try stay mounted
 * behind the place. A heart or a visit the server confirmed re-reads the
 * pages; a refused one changes nothing.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/places/p1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));
let invalidations = 0;
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    invalidations += 1;
  },
}));
let said: string[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => said.push(message),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { usePlaceToggles } = await import("./usePlaceToggles");

type Toggles = ReturnType<typeof usePlaceToggles>;
let toggles: Toggles;
let refusal: string | null = null;
let root: ReturnType<typeof createRoot>;

function Probe({ on }: { on: boolean }) {
  toggles = usePlaceToggles({
    placeId: "p1",
    loved: on,
    visited: on,
    wantToTry: !on,
    setInteraction: async () => refusal,
  });
  return null;
}
const tap = async (which: keyof Toggles, on: boolean) => {
  await act(async () => root.render(<Probe on={on} />));
  await act(async () => {
    toggles[which].toggle();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

beforeEach(() => {
  invalidations = 0;
  said = [];
  refusal = null;
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(async () => root.unmount()));

for (const which of ["love", "visit"] as const) {
  for (const on of [false, true]) {
    test(`${which} ${on ? "off" : "on"}: confirmed, it re-reads the pages`, async () => {
      await tap(which, on);
      assert.equal(invalidations, 1);
    });
  }
  test(`${which}: refused, it re-reads nothing and says so`, async () => {
    refusal = "This place is gone";
    await tap(which, false);
    assert.equal(invalidations, 0);
    assert.equal(said.length, 1);
    assert.match(said[0] ?? "", /^Couldn't update/);
  });
}
