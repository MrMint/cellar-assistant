/**
 * F-77 (FI3-10) — a place whose hero photo won't load showed an empty
 * gradient with no pin. A broken photo falls back to the map and the pin
 * (here the ranked tag), as a place with no photo does.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/places/p1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

// No WebGL here: the map never builds, which leaves the well and the pin.
mock.module("maplibre-gl", () => ({
  default: {},
  setWorkerUrl: () => {},
  Map: class {
    constructor() {
      throw new Error("no WebGL");
    }
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { PlaceHero } = await import("./PlaceHero");

after(async () => {
  await GlobalRegistrator.unregister();
});

describe("PlaceHero, photo that won't load (F-77)", () => {
  test("falls back to the map with the ranked pin", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <PlaceHero
          name="Corner Roasters"
          category="coffee_shop"
          photoUrl="https://files.test/gone.jpg"
          location={{ lat: 47.6, lng: -122.3 }}
          rank={{ rank: 1, band: 5 }}
        />,
      );
    });
    const frame = () => host.querySelector('[data-slot="place-hero"]');
    assert.equal(frame()?.getAttribute("data-photo"), "true");
    assert.equal(host.querySelector('[data-slot="place-hero-pin"]'), null);

    const img = host.querySelector("img");
    assert.ok(img, "the photo is drawn first");
    await act(async () => {
      img.dispatchEvent(new Event("error"));
    });

    assert.equal(frame()?.getAttribute("data-photo"), "false");
    assert.ok(host.querySelector('[data-slot="place-hero-map"]'));
    assert.match(
      host.querySelector('[data-slot="place-hero-pin"]')?.textContent ?? "",
      /#1/,
    );
    await act(async () => root.unmount());
  });
});
