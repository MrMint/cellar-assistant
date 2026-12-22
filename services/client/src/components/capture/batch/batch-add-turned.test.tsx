/**
 * R-250 (VQ-1 through another door): a cellar's own add page opened on a phone
 * stays the camera page while it is on screen, so turning it keeps Type it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/home/items/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/home/items/add",
  useSearchParams: () => new URLSearchParams(),
}));

const { act, Activity, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { DesktopBatchAdd } = await import("./BatchAdd");
const { phoneAddHeld } = await import("../add/cold-add");

const width = (px: number) => {
  // happy-dom takes every query for unmatched until its first resize.
  window.dispatchEvent(new Event("resize"));
  (
    window as unknown as {
      happyDOM: { setViewport: (size: { width: number }) => void };
    }
  ).happyDOM.setViewport({ width: px });
};
const wait = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)));
const turn = async (px: number) => {
  await act(async () => width(px));
  await wait();
};
const fill = async (field: HTMLInputElement | null, text: string) => {
  assert.ok(field);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    )?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

/** The camera page's Type it form. */
function Camera() {
  const [name, setName] = useState("");
  return (
    <input value={name} onChange={(event) => setName(event.target.value)} />
  );
}
const field = () =>
  document.querySelector<HTMLInputElement>('input:not([type="file"])');
const dropZone = () => document.querySelector('[data-slot="batch-add"]');

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
});
let root: ReturnType<typeof createRoot>;
const page = async (visible = true) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Activity mode={visible ? "visible" : "hidden"}>
          <DesktopBatchAdd cellarId="home" cellarName="Home">
            <Camera />
          </DesktopBatchAdd>
        </Activity>
      </Provider>,
    ),
  );
  await wait();
};
beforeEach(() => {
  width(430);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("R-250: a cellar's own add page, turned", () => {
  test("opened as the camera, what is typed stays through 932 and back", async () => {
    await page();
    await fill(field(), "Muga Reserva");
    for (const px of [932, 430]) {
      await turn(px);
      assert.equal(field()?.value, "Muga Reserva", `${px}`);
      assert.equal(dropZone(), null);
    }
    // Only a cold /add is the shell's dialog: this page never holds that off.
    assert.equal(phoneAddHeld(), false);
  });

  test("opened at a desktop width it is the drop zone", async () => {
    width(1440);
    await page();
    assert.ok(dropZone());
    assert.equal(field(), null);
  });

  test("the next visit takes that visit's width", async () => {
    await page();
    await turn(932);
    await page(false);
    await page(true);
    assert.ok(dropZone());
  });
});
