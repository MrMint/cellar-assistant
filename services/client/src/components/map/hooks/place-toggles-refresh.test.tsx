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
let undo: (() => void) | undefined;
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options?: { undo?: () => void }) => {
    said.push(message);
    undo = options?.undo;
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { announceWantToTry } = await import("@/components/want-to-try/changes");
const { usePlaceToggles } = await import("./usePlaceToggles");

type Toggles = ReturnType<typeof usePlaceToggles>;
let toggles: Toggles;
let refusal: string | null = null;
let sent: object[] = [];
let root: ReturnType<typeof createRoot>;

function Probe({ on, listed = !on }: { on: boolean; listed?: boolean }) {
  toggles = usePlaceToggles({
    placeId: "p1",
    loved: on,
    visited: on,
    wantToTry: listed,
    setInteraction: async (patch) => {
      sent.push(patch);
      return refusal;
    },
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
  sent = [];
  undo = undefined;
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

const wait = () => new Promise((resolve) => setTimeout(resolve, 20));

test("VL-5: Undo after Visited puts both marks back in one write", async () => {
  await tap("visit", false);
  assert.equal(toggles.visit.on, true);
  assert.ok(undo);
  await act(async () => {
    undo?.();
    await wait();
  });
  assert.deepEqual(sent, [
    { isVisited: true },
    { isVisited: false, wantToVisit: true },
  ]);
  assert.equal(toggles.visit.on, false);
});

test("VL-5: Undo after Visited was tapped off still brings Want to try back", async () => {
  await tap("visit", false);
  await act(async () => {
    toggles.visit.toggle();
    await wait();
  });
  await act(async () => {
    undo?.();
    await wait();
  });
  assert.deepEqual(sent.at(-1), { isVisited: false, wantToVisit: true });
  assert.equal(toggles.visit.on, false);
});

test("VL-5: a refused Undo keeps Visited on and says so", async () => {
  await tap("visit", false);
  refusal = "This place is gone";
  await act(async () => {
    undo?.();
    await wait();
  });
  assert.equal(toggles.visit.on, true);
  assert.match(said.at(-1) ?? "", /^Couldn't update Visited/);
});

test("VQ-9: put on Want to try a moment ago, Visited still says it came off", async () => {
  await act(async () => root.render(<Probe on={false} listed={false} />));
  // Its own button wrote it; this reader's copy has not been read again.
  announceWantToTry({ kind: "PLACE", placeId: "another" }, false);
  announceWantToTry({ kind: "PLACE", placeId: "p1" }, true);
  await act(async () => {
    toggles.visit.toggle();
    await wait();
  });
  assert.equal(said.length, 1);
  await act(async () => {
    undo?.();
    await wait();
  });
  assert.deepEqual(sent.at(-1), { isVisited: false, wantToVisit: true });
});

test("VQ-9: taken off a moment ago, Visited says nothing", async () => {
  await act(async () => root.render(<Probe on={false} listed />));
  announceWantToTry({ kind: "PLACE", placeId: "p1" }, false);
  await act(async () => {
    toggles.visit.toggle();
    await wait();
  });
  assert.deepEqual(said, []);
});
