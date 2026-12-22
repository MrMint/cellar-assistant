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

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { PhotoViewer } = await import("./PhotoViewer");

let root: ReturnType<typeof createRoot>;
const altOf = async (label: string) => {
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

test("the photo's alt text is the name of what it shows (VD-9)", async () => {
  assert.equal(await altOf("Larkspur"), "Larkspur");
});

test("Escape puts focus back on the button that opened it (VD-6)", async () => {
  function Page() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          View
        </button>
        <PhotoViewer
          url="/p.jpg"
          label="Barolo"
          open={open}
          onOpenChange={setOpen}
        />
      </>
    );
  }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Page />));
  const view = document.querySelector("button");
  await act(async () => {
    view?.focus();
    view?.click();
  });
  assert.notEqual(document.activeElement, view);
  await act(async () => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(document.activeElement, view);
});
