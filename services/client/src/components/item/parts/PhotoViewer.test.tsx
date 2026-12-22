/** H-52: the full-screen photo says what it shows. */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { PhotoViewer } = await import("./PhotoViewer");

let root: ReturnType<typeof createRoot>;
const altOf = async (label?: string) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <PhotoViewer url="/p.jpg" label={label} open onOpenChange={() => {}} />,
    ),
  );
  return document.querySelector("img")?.getAttribute("alt");
};
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("an item's photo keeps its words", async () => {
  assert.equal(await altOf(), "The item, full screen");
});

test("a place's photo names the place", async () => {
  assert.equal(await altOf("Larkspur"), "Larkspur, full screen");
});
