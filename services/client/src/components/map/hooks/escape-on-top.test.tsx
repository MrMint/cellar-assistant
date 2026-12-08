/**
 * F-211: with the list picker open over the map's quick card, one Escape
 * closes the picker and leaves the card. The browser's order is replayed:
 * vaul closes its sheet in the document's capture phase and React commits
 * that before the key bubbles to the app element (`closeTopOnEscape`), so by
 * then the card's layer is on top.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act, useState } = React;
const { createRoot } = await import("react-dom/client");
const { closeTopOnEscape, resetLayers, useOverlayLayer } = await import(
  "@/components/app/overlays/layers"
);
const { useEscapeOnTop } = await import("./useEscapeOnTop");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let closeSheet: () => void = () => {};
const closed: string[] = [];

/** A card that answers Escape itself, and a sheet (vaul's part) over it. */
function CardWithSheet({ guarded }: { guarded: boolean }) {
  const [card, setCard] = useState(true);
  const [sheet, setSheet] = useState(true);
  const close = () => {
    closed.push("card");
    setCard(false);
  };
  const onEscape = useEscapeOnTop(sheet, close);
  useOverlayLayer(card, guarded ? onEscape : close, { escape: true });
  closeSheet = () => {
    if (!sheet) return;
    closed.push("sheet");
    setSheet(false);
  };
  useOverlayLayer(sheet, closeSheet);
  return null;
}

/** vaul: the sheet closes in the document's capture phase, committed at once. */
const vaul = (event: KeyboardEvent) => {
  if (event.key === "Escape") act(() => closeSheet());
};
/** The app element's key handler, as the key bubbles. */
const appKeys = (event: KeyboardEvent) => {
  if (event.key === "Escape") act(() => void closeTopOnEscape());
};

const pressEscape = async () => {
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
};

beforeEach(() => {
  resetLayers();
  closed.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  document.addEventListener("keydown", vaul, true);
  document.addEventListener("keydown", appKeys);
});

afterEach(async () => {
  document.removeEventListener("keydown", vaul, true);
  document.removeEventListener("keydown", appKeys);
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("Escape over the quick card's list picker (F-211)", () => {
  test("the order replayed here closes both when the card is not guarded", async () => {
    await act(async () => root.render(<CardWithSheet guarded={false} />));
    await pressEscape();
    assert.deepEqual(closed, ["sheet", "card"]);
  });

  test("one Escape closes only the picker; the next closes the card", async () => {
    await act(async () => root.render(<CardWithSheet guarded />));
    await pressEscape();
    assert.deepEqual(closed, ["sheet"]);
    await pressEscape();
    assert.deepEqual(closed, ["sheet", "card"]);
  });
});
