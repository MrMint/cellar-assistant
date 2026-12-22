/** VI-3: a failed read is asked once per connection, and by hand. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register();
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useAskAgain } = await import("./useAskAgain");

let asks = 0;
let result: ReturnType<typeof useAskAgain>;
function Reader({ failed }: { failed: boolean }) {
  result = useAskAgain(failed, async () => {
    asks += 1;
  });
  return null;
}
let root: ReturnType<typeof createRoot>;
const render = (failed: boolean) =>
  act(async () => root.render(<Reader failed={failed} />));
const goes = (online: boolean) =>
  act(async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => online,
    });
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });

beforeEach(async () => {
  asks = 0;
  root = createRoot(document.createElement("div"));
  await goes(true);
});
afterEach(async () => {
  await act(async () => root.unmount());
  await goes(true);
});

test("a read that worked is never asked again", async () => {
  await render(false);
  await goes(false);
  await goes(true);
  assert.equal(asks, 0);
});

test("offline it waits; each reconnect asks once, whatever comes of it", async () => {
  await goes(false);
  await render(true);
  assert.equal(asks, 0);
  await goes(true);
  assert.equal(asks, 1);
  await render(false);
  await render(true);
  assert.equal(asks, 1, "no loop");
  await goes(false);
  await goes(true);
  assert.equal(asks, 2);
});

test("askAgain asks by hand, and asking ends", async () => {
  await render(true);
  assert.equal(asks, 1);
  await act(async () => result.askAgain());
  assert.equal(asks, 2);
  assert.equal(result.asking, false);
});
