/** To finish’s row while its drinks go in together. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");

const { ToFinishRow } = await import("./ToFinishRow");

let box: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = (node: import("react").ReactNode) =>
  act(async () => root.render(node));

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const link = () => box.querySelector("a");

describe("ToFinishRow's batch", () => {
  test("says how far it is in place of what else it had to say", async () => {
    await render(
      <ToFinishRow count={91} needYou={3} batch="Adding 311 of 402 bottles" />,
    );
    assert.match(link()?.textContent ?? "", /91.*Adding 311 of 402 bottles$/);
    assert.match(link()?.getAttribute("aria-label") ?? "", /Adding 311 of 402/);
  });
  test("stays while the last ones go in, then goes", async () => {
    await render(<ToFinishRow count={0} batch="Adding 1 of 1,402 bottles" />);
    assert.equal(link()?.textContent, "Adding 1 of 1,402 bottles");
    await render(<ToFinishRow count={0} />);
    assert.equal(link(), null);
  });
  test("without one, as before", async () => {
    await render(<ToFinishRow count={4} needYou={3} />);
    assert.doesNotMatch(link()?.textContent ?? "", /Adding/);
  });
});
