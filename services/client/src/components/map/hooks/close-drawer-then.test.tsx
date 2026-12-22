/**
 * R-254: Add a place over an open place. The dialog's own Back entry goes on
 * after `?placeId=` is off the map's, so Cancel leaves no closed place in the
 * address. Real `layers.ts` and nuqs, over a stand-in browser history.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map?placeId=X" });

type Entry = { state: unknown; url: string };
let entries: Entry[] = [];
let at = 0;
const here = () => entries[at] ?? { state: null, url: "/map" };
const sync = () =>
  (
    window as unknown as { happyDOM: { setURL: (url: string) => void } }
  ).happyDOM.setURL(`http://localhost${here().url}`);
const pathOf = (url?: string | URL | null) => {
  if (url == null) return here().url;
  const next = new URL(String(url), "http://localhost");
  return next.pathname + next.search;
};
const start = (url: string) => {
  entries = [{ state: null, url }];
  at = 0;
  sync();
};
Object.defineProperty(window, "history", {
  configurable: true,
  value: {
    get state() {
      return here().state;
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown, _: string, url?: string) {
      const next = { state, url: pathOf(url) };
      entries.splice(at + 1);
      entries.push(next);
      at += 1;
      sync();
    },
    replaceState(state: unknown, _: string, url?: string) {
      entries[at] = { state, url: pathOf(url) };
      sync();
    },
    // A browser's lands a task later.
    back() {
      setTimeout(() => {
        at -= 1;
        sync();
        window.dispatchEvent(
          new PopStateEvent("popstate", { state: here().state }),
        );
      }, 5);
    },
  },
});

let drawer: (open: boolean) => void = () => {};
let isDrawerOpen = true;
const actions = {
  closeDrawer: () => drawer(false),
  selectPlace: () => drawer(true),
};
mock.module("./useMapMachine", () => ({
  useMapActions: () => actions,
  useMapUI: () => ({ isDrawerOpen }),
}));

const { useEffect, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { NuqsAdapter } = await import("nuqs/adapters/react");
const { resetLayers, useOverlayLayer } =
  await import("@/components/app/overlays/layers");
const { useMapPlaceSelection } = await import("./useMapPlaceSelection");

function Layer({ close }: { close: () => void }) {
  useOverlayLayer(true, close);
  return null;
}
const noDrawer = { current: null };
function MapPage() {
  const [pane, setPane] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [pin, setPin] = useState(false);
  drawer = setPane;
  isDrawerOpen = pane;
  const { closeDrawerThen } = useMapPlaceSelection({
    isDesktop: true,
    detailDrawerRef: noDrawer,
  });
  useEffect(() => setPin(placing), [placing]);
  return (
    <>
      {pane && <Layer close={() => setPane(false)} />}
      {placing && pin && <Layer close={() => setPlacing(false)} />}
      <output>{placing ? "placing" : pane ? "pane" : "map"}</output>
      <button
        type="button"
        id="add"
        onClick={() => closeDrawerThen(() => setPlacing(true))}
      />
      <button type="button" id="cancel" onClick={() => setPlacing(false)} />
    </>
  );
}
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const press = async (id: string) => {
  document.querySelector<HTMLElement>(`#${id}`)?.click();
  await wait(600);
};
const shown = () => document.querySelector("output")?.textContent;

// One adapter for the file, as the app's root layout has: it hears a pop
// before the layers do, and its reset would drop the clear they then queue.
const root = createRoot(
  document.body.appendChild(document.createElement("div")),
);
const draw = (page: React.ReactNode) =>
  root.render(<NuqsAdapter>{page}</NuqsAdapter>);
const open = async () => {
  start("/map?placeId=X");
  draw(null);
  await wait();
  draw(<MapPage />);
  await wait();
  assert.equal(shown(), "pane");
  await press("add");
  assert.equal(shown(), "placing");
};
afterEach(async () => {
  draw(null);
  await wait(500);
  resetLayers();
});

describe("R-254: the address after Add a place over an open place", () => {
  test("Cancel: it no longer names the place", async () => {
    await open();
    await press("cancel");
    assert.equal(shown(), "map");
    assert.equal(here().url, "/map");
  });

  test("Back closes the dialog, onto the map without the place", async () => {
    await open();
    window.history.back();
    await wait(600);
    assert.equal(shown(), "map");
    assert.equal(here().url, "/map");
    assert.equal(at, 0);
  });
});
