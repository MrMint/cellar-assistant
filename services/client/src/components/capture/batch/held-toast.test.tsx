/**
 * R-590: "Try again" on a closed Add's toast. The read can fail again before
 * the pressed toast has closed; the app's own Toaster still says the photo
 * isn't saved.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Toaster } = await import("@/components/app/Toaster");
const { useLeftRun } = await import("./left-run");
const { endCaptures, startCaptures } = await import("./registry");

/** In short turns: React draws what one turn did only as it ends. */
const wait = async (ms: number) => {
  for (let left = ms; left > 0; left -= 20) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
};
const button = () =>
  [...document.querySelectorAll<HTMLButtonElement>("[data-button]")].find(
    (one) => one.textContent === "Try again",
  );
const text = () =>
  document.querySelector("[data-sonner-toaster]")?.textContent ?? "";

let root: ReturnType<typeof createRoot>;
const open = async (Shown: () => null) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <>
        <Shown />
        <Toaster />
      </>,
    ),
  );
  await wait(20);
};
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

for (const ms of [5, 150]) {
  test(`the list fails again after ${ms} ms: still said, and can be tried again`, async () => {
    let tries = 0;
    await open(() => {
      const [failed, setFailed] = useState(true);
      useLeftRun(false, {
        count: 1,
        problem: failed ? "failed" : null,
        retry: () => {
          tries += 1;
          setFailed(false);
          setTimeout(() => setFailed(true), ms);
        },
        reopen() {},
      });
      return null;
    });
    for (const n of [1, 2]) {
      assert.match(text(), /The photo isn’t saved yet/);
      await act(async () => button()?.click());
      assert.equal(tries, n);
      await wait(600);
      assert.match(text(), /The photo isn’t saved yet/);
    }
  });
}

test("a stopped run that stops again at once is still said", async () => {
  const run = startCaptures(
    [new File(["x"], "a.jpg", { type: "image/jpeg" })],
    "c1",
    {
      capture: async () => ({
        kind: "stop",
        title: "The label reader isn't answering",
        detail: "The rest wait here.",
      }),
      undo: async () => {},
    },
  );
  await open(() => {
    useLeftRun(false, { count: 0, problem: null, retry() {}, reopen() {} });
    return null;
  });
  assert.match(text(), /1 photo wasn’t read/);
  await act(async () => button()?.click());
  await wait(600);
  assert.match(text(), /1 photo wasn’t read/);
  assert.ok(button());
  run.drop();
  endCaptures(run);
});
